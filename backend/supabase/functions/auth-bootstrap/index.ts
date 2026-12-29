import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;

  try {
    const { profile, adminClient } = await requireUser(req);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const deviceIdHash = typeof body?.deviceIdHash === 'string' ? body.deviceIdHash : null;

    const entitlement = await checkEntitlement(adminClient, profile.id, deviceIdHash);

    return json({
      ok: true,
      profile,
      entitlement,
    });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
