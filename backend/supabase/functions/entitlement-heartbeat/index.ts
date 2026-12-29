import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const { profile, adminClient } = await requireUser(req);
    const body = await req.json().catch(() => ({}));
    const deviceIdHash = typeof body?.deviceIdHash === 'string' ? body.deviceIdHash : null;
    const extensionVersion = typeof body?.extensionVersion === 'string' ? body.extensionVersion.slice(0, 32) : null;
    const balance = body?.balance && typeof body.balance === 'object' ? body.balance : null;

    if (deviceIdHash) {
      await adminClient
        .from('devices')
        .update({
          last_seen_at: new Date().toISOString(),
          ...(extensionVersion ? { extension_version: extensionVersion } : {}),
        })
        .eq('customer_id', profile.id)
        .eq('device_id_hash', deviceIdHash);
    }

    if (balance) {
      const istDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      await adminClient
        .from('daily_metrics')
        .upsert(
          { customer_id: profile.id, metric_date: istDate, last_balance: balance, updated_at: new Date().toISOString() },
          { onConflict: 'customer_id,metric_date' }
        );
    }

    const entitlement = await checkEntitlement(adminClient, profile.id, deviceIdHash);
    return json({ ok: true, entitlement });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
