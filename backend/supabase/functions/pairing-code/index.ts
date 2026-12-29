import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { getAdminClient, requireUser, sha256Hex } from '../_shared/auth.ts';
import { checkEntitlement } from '../_shared/entitlement.ts';

function generateCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action ?? 'create';

    // Action: create (authenticated user on Client Website)
    if (action === 'create') {
      const { profile, adminClient } = await requireUser(req);
      const code = generateCode();
      const codeHash = await sha256Hex(code);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 min TTL

      const { error } = await adminClient.from('pairing_codes').insert({
        customer_id: profile.id,
        code_hash: codeHash,
        expires_at: expiresAt,
      });

      if (error) return errorJson(error.message, 'DB_ERROR', 500);
      return json({ ok: true, code, expiresAt });
    }

    // Action: redeem (extension exchanges 6-char code for a magic-link OTP token to establish a real Supabase session)
    if (action === 'redeem') {
      const code = String(body?.code ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) {
        return errorJson('Invalid pairing code format', 'INVALID_CODE', 400);
      }

      const adminClient = getAdminClient();
      const codeHash = await sha256Hex(code);

      const { data: row } = await adminClient
        .from('pairing_codes')
        .select('*')
        .eq('code_hash', codeHash)
        .is('used_at', null)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();

      if (!row) {
        return errorJson('Pairing code is invalid or expired', 'CODE_EXPIRED', 400);
      }

      const { data: profile } = await adminClient
        .from('profiles')
        .select('id, email')
        .eq('id', row.customer_id)
        .single();

      if (!profile) return errorJson('User not found', 'NOT_FOUND', 404);

      await adminClient
        .from('pairing_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('id', row.id);

      // Generate a one-time magiclink token the extension can verify to get a normal Supabase session
      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email: profile.email,
      });
      if (linkErr || !linkData?.properties?.hashed_token) {
        return errorJson('Failed to create session token', 'AUTH_ERROR', 500);
      }

      const entitlement = await checkEntitlement(adminClient, profile.id, body?.deviceIdHash ?? null);
      return json({
        ok: true,
        email: profile.email,
        tokenHash: linkData.properties.hashed_token,
        entitlement,
      });
    }

    return errorJson('Unknown action', 'INVALID_ACTION', 400);
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
