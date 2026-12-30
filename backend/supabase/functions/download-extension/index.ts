import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;

  try {
    const { profile, adminClient } = await requireUser(req);

    // Allow admins or active subscribers to download the obfuscated extension zip
    if (profile.role !== 'admin' && profile.role !== 'superadmin') {
      const ent = await checkEntitlement(adminClient, profile.id);
      if (!ent.allowed) {
        return errorJson(
          'An active LeadsWine subscription is required to download the extension.',
          'SUBSCRIPTION_REQUIRED',
          403
        );
      }
    }

    const { data: release } = await adminClient
      .from('app_releases')
      .select('version, storage_path, changelog')
      .eq('is_latest', true)
      .maybeSingle();

    if (!release) {
      return errorJson('No extension release published yet.', 'RELEASE_NOT_FOUND', 404);
    }

    const { data: signed, error } = await adminClient.storage
      .from('extension-releases')
      .createSignedUrl(release.storage_path, 300); // 5-minute signed URL

    if (error || !signed?.signedUrl) {
      return errorJson('Could not generate download link', 'STORAGE_ERROR', 500);
    }

    return json({
      ok: true,
      version: release.version,
      changelog: release.changelog,
      downloadUrl: signed.signedUrl,
      expiresInSeconds: 300,
    });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
