import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;

  try {
    const { profile, adminClient } = await requireUser(req);
    const isAdmin = profile.role === 'admin' || profile.role === 'superadmin';

    if (!isAdmin) {
      const ent = await checkEntitlement(adminClient, profile.id);
      if (!ent.allowed && ent.state !== 'pending_approval') {
        return errorJson(ent.reason ?? 'Subscription required to sync settings', ent.state.toUpperCase(), 403);
      }
    }

    if (req.method === 'GET') {
      const { data, error } = await adminClient
        .from('extension_settings')
        .select('settings, version, updated_by, updated_at')
        .eq('customer_id', profile.id)
        .maybeSingle();

      if (error) return errorJson(error.message, 'DB_ERROR', 500);
      return json({
        ok: true,
        settings: data?.settings ?? {},
        version: Number(data?.version ?? 1),
        updatedBy: data?.updated_by ?? 'system',
        updatedAt: data?.updated_at ?? null,
      });
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      const body = await req.json();
      const settings = body?.settings;
      const baseVersion = body?.baseVersion != null ? Number(body.baseVersion) : null;
      const source = body?.source === 'extension' ? 'extension' : isAdmin ? 'admin' : 'client_web';

      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        return errorJson('Valid settings object required', 'INVALID_SETTINGS', 400);
      }

      const { data: current } = await adminClient
        .from('extension_settings')
        .select('version')
        .eq('customer_id', profile.id)
        .maybeSingle();

      const currentVersion = Number(current?.version ?? 0);
      if (baseVersion !== null && currentVersion > 0 && baseVersion < currentVersion) {
        return errorJson('Settings were updated elsewhere. Refresh and retry.', 'VERSION_CONFLICT', 409);
      }

      const nextVersion = currentVersion + 1;
      const { data: updated, error } = await adminClient
        .from('extension_settings')
        .upsert(
          {
            customer_id: profile.id,
            settings,
            version: nextVersion,
            updated_by: source,
          },
          { onConflict: 'customer_id' }
        )
        .select('settings, version, updated_by, updated_at')
        .single();

      if (error) return errorJson(error.message, 'DB_ERROR', 500);
      return json({
        ok: true,
        settings: updated.settings,
        version: Number(updated.version),
        updatedBy: updated.updated_by,
        updatedAt: updated.updated_at,
      });
    }

    return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
