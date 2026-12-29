import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

const ALLOWED_TYPES = new Set([
  'captured',
  'matched',
  'rejected',
  'contact_requested',
  'contact_success',
  'contact_failed',
]);

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const { profile, adminClient } = await requireUser(req);
    const { events, deviceIdHash, sellerId } = await req.json();

    const ent = await checkEntitlement(adminClient, profile.id, deviceIdHash ?? null);
    if (!ent.allowed) {
      return errorJson(ent.reason ?? 'Active subscription required', ent.state.toUpperCase(), 403);
    }

    if (!Array.isArray(events) || events.length === 0) {
      return json({ ok: true, accepted: 0 });
    }
    if (events.length > 100) {
      return errorJson('Maximum 100 events per batch', 'BATCH_TOO_LARGE', 400);
    }

    let deviceUuid: string | null = null;
    if (deviceIdHash) {
      const { data: dev } = await adminClient
        .from('devices')
        .select('id')
        .eq('customer_id', profile.id)
        .eq('device_id_hash', deviceIdHash)
        .maybeSingle();
      deviceUuid = dev?.id ?? null;
    }

    const rows = events
      .filter((e: any) => e && ALLOWED_TYPES.has(e.eventType) && e.idempotencyKey && e.leadRef)
      .map((e: any) => ({
        customer_id: profile.id,
        seller_id: sellerId ? String(sellerId).replace(/\D/g, '').slice(0, 40) : ent.seller?.seller_id ?? null,
        device_id: deviceUuid,
        idempotency_key: String(e.idempotencyKey).slice(0, 180),
        lead_ref: String(e.leadRef).slice(0, 120),
        product: e.product ? String(e.product).slice(0, 300) : null,
        country: e.country ? String(e.country).slice(0, 100) : null,
        quantity: Number.isFinite(Number(e.quantity)) ? Number(e.quantity) : null,
        event_type: e.eventType,
        result_reason: e.resultReason ? String(e.resultReason).slice(0, 300) : null,
        occurred_at: e.occurredAt && !Number.isNaN(Date.parse(e.occurredAt))
          ? new Date(e.occurredAt).toISOString()
          : new Date().toISOString(),
        metadata: e.metadata && typeof e.metadata === 'object' ? e.metadata : {},
      }));

    if (rows.length === 0) return json({ ok: true, accepted: 0 });

    const { error } = await adminClient
      .from('lead_events')
      .upsert(rows, { onConflict: 'customer_id,idempotency_key', ignoreDuplicates: true });

    if (error) return errorJson(error.message, 'DB_ERROR', 500);
    return json({ ok: true, accepted: rows.length });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
