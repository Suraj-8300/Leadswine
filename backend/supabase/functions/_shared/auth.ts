import { createClient, SupabaseClient, User } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export interface AuthContext {
  user: User;
  profile: {
    id: string;
    email: string;
    full_name: string | null;
    role: 'customer' | 'admin' | 'superadmin';
    account_status: string;
  };
  adminClient: SupabaseClient;
}

export function getAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireUser(req: Request): Promise<AuthContext> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw { status: 401, code: 'UNAUTHORIZED', message: 'Missing bearer token' };
  }
  const token = authHeader.slice(7).trim();
  const adminClient = getAdminClient();

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    throw { status: 401, code: 'UNAUTHORIZED', message: 'Invalid or expired session' };
  }

  const { data: profile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, email, full_name, role, account_status')
    .eq('id', userData.user.id)
    .single();

  if (profErr || !profile) {
    throw { status: 404, code: 'PROFILE_NOT_FOUND', message: 'User profile not found' };
  }

  return { user: userData.user, profile, adminClient };
}

export async function requireAdmin(req: Request): Promise<AuthContext> {
  const ctx = await requireUser(req);
  if (ctx.profile.role !== 'admin' && ctx.profile.role !== 'superadmin') {
    throw { status: 403, code: 'FORBIDDEN', message: 'Admin access required' };
  }
  return ctx;
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  return toHex(await crypto.subtle.digest('SHA-256', data));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return toHex(sig);
}
