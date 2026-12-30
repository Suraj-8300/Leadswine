import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const { profile, adminClient } = await requireUser(req);
    const body = await req.json();

    // Allow customer to disconnect one of their own browsers from the website
    if (body?.action === 'self_revoke' && body?.deviceId) {
      const { error } = await adminClient
        .from('devices')
        .update({ status: 'revoked' })
        .eq('id', String(body.deviceId))
        .eq('customer_id', profile.id);
      if (error) return errorJson(error.message, 'DB_ERROR', 500);
      const entitlement = await checkEntitlement(adminClient, profile.id, null);
      return json({ ok: true, entitlement });
    }

    const { deviceIdHash, deviceLabel, extensionVersion, switchDevice } = body;

    if (!deviceIdHash || typeof deviceIdHash !== 'string' || deviceIdHash.length < 32) {
      return errorJson('Valid deviceIdHash is required', 'INVALID_DEVICE', 400);
    }

    // If user explicitly chooses "Switch to this device", pause their other active browsers first
    if (switchDevice === true) {
      await adminClient
        .from('devices')
        .update({ status: 'revoked' })
        .eq('customer_id', profile.id)
        .neq('device_id_hash', deviceIdHash);
    }

    // Check existing entitlement & device limit before enrolling/re-enrolling device
    const preCheck = await checkEntitlement(adminClient, profile.id, deviceIdHash);
    if (!preCheck.allowed && preCheck.state === 'device_limit') {
      return errorJson(preCheck.reason ?? 'Device limit reached', 'DEVICE_LIMIT_REACHED', 403);
    }

    const { data: existing } = await adminClient
      .from('devices')
      .select('*')
      .eq('customer_id', profile.id)
      .eq('device_id_hash', deviceIdHash)
      .maybeSingle();

    let device = existing;
    if (existing) {
      // Allow re-enrolling a previously revoked device if the customer has an active subscription & free slot
      const canReEnroll =
        existing.status === 'revoked' &&
        Boolean(preCheck.subscription) &&
        preCheck.deviceCount < preCheck.maxDevices;

      if (existing.status === 'revoked' && !canReEnroll) {
        return errorJson(
          preCheck.subscription
            ? `Device limit reached (${preCheck.deviceCount}/${preCheck.maxDevices}). Free a slot to re-enroll.`
            : 'Active subscription required to re-enroll this device.',
          preCheck.subscription ? 'DEVICE_LIMIT_REACHED' : 'SUBSCRIPTION_REQUIRED',
          403
        );
      }

      const { data: updated } = await adminClient
        .from('devices')
        .update({
          ...(canReEnroll ? { status: 'active', enrolled_at: new Date().toISOString() } : {}),
          last_seen_at: new Date().toISOString(),
          device_label: deviceLabel ? String(deviceLabel).slice(0, 120) : existing.device_label,
          extension_version: extensionVersion ? String(extensionVersion).slice(0, 32) : existing.extension_version,
        })
        .eq('id', existing.id)
        .select()
        .single();
      device = updated;
    } else {
      const { data: created, error } = await adminClient
        .from('devices')
        .insert({
          customer_id: profile.id,
          device_id_hash: deviceIdHash,
          device_label: deviceLabel ? String(deviceLabel).slice(0, 120) : 'Chrome Extension',
          extension_version: extensionVersion ? String(extensionVersion).slice(0, 32) : null,
          status: 'active',
        })
        .select()
        .single();
      if (error) return errorJson(error.message, 'DB_ERROR', 500);
      device = created;
    }

    const entitlement = await checkEntitlement(adminClient, profile.id, deviceIdHash);
    return json({ ok: true, device, entitlement });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
