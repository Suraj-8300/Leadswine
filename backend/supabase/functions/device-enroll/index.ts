import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const { profile, adminClient } = await requireUser(req);
    const { deviceIdHash, deviceLabel, extensionVersion } = await req.json();

    if (!deviceIdHash || typeof deviceIdHash !== 'string' || deviceIdHash.length < 32) {
      return errorJson('Valid deviceIdHash is required', 'INVALID_DEVICE', 400);
    }

    // Check existing entitlement & device limit before enrolling new device
    const preCheck = await checkEntitlement(adminClient, profile.id, deviceIdHash);
    if (!preCheck.allowed && preCheck.state === 'device_limit') {
      return errorJson(preCheck.reason ?? 'Device limit reached', 'DEVICE_LIMIT_REACHED', 403);
    }
    if (!preCheck.allowed && preCheck.state === 'device_revoked') {
      return errorJson(preCheck.reason ?? 'Device revoked', 'DEVICE_REVOKED', 403);
    }

    const { data: existing } = await adminClient
      .from('devices')
      .select('*')
      .eq('customer_id', profile.id)
      .eq('device_id_hash', deviceIdHash)
      .maybeSingle();

    let device = existing;
    if (existing) {
      const { data: updated } = await adminClient
        .from('devices')
        .update({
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
