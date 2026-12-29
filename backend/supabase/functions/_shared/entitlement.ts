import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { hmacSha256Hex } from './auth.ts';

export interface EntitlementResult {
  allowed: boolean;
  state:
    | 'active'
    | 'seller_confirm'
    | 'pending_approval'
    | 'rejected'
    | 'suspended'
    | 'expired'
    | 'device_limit'
    | 'device_revoked';
  reason: string | null;
  subscription: {
    id: string;
    plan_id: string;
    max_devices: number;
    starts_at: string;
    expires_at: string;
    remaining_days: number;
  } | null;
  seller: {
    seller_id: string;
    seller_name: string | null;
    verification_status: string;
  } | null;
  deviceCount: number;
  maxDevices: number;
  settingsVersion: number;
  lease: {
    payload: Record<string, unknown>;
    sig: string;
  } | null;
  serverTime: string;
}

const LEASE_TTL_SECONDS = 60 * 60; // 1 hour short-lived lease

export async function checkEntitlement(
  adminClient: SupabaseClient,
  customerId: string,
  deviceIdHash?: string | null
): Promise<EntitlementResult> {
  const now = new Date();
  const serverTime = now.toISOString();

  const [profileRes, sellerRes, approvalRes, subRes, devicesRes, settingsRes] =
    await Promise.all([
      adminClient
        .from('profiles')
        .select('id, email, account_status')
        .eq('id', customerId)
        .single(),
      adminClient
        .from('seller_accounts')
        .select('seller_id, seller_name, verification_status')
        .eq('customer_id', customerId)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminClient
        .from('approval_requests')
        .select('status, rejection_reason')
        .eq('customer_id', customerId)
        .order('requested_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminClient
        .from('subscriptions')
        .select('id, plan_id, status, max_devices, starts_at, expires_at')
        .eq('customer_id', customerId)
        .eq('status', 'active')
        .gt('expires_at', serverTime)
        .order('expires_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminClient
        .from('devices')
        .select('id, device_id_hash, status')
        .eq('customer_id', customerId),
      adminClient
        .from('extension_settings')
        .select('version')
        .eq('customer_id', customerId)
        .maybeSingle(),
    ]);

  const profile = profileRes.data;
  const seller = sellerRes.data ?? null;
  const latestApproval = approvalRes.data ?? null;
  const activeSub = subRes.data ?? null;
  const allDevices = devicesRes.data ?? [];
  const activeDevices = allDevices.filter((d) => d.status === 'active');
  const maxDevices = activeSub?.max_devices ?? 1;
  const settingsVersion = Number(settingsRes.data?.version ?? 1);

  const base: Omit<EntitlementResult, 'allowed' | 'state' | 'reason' | 'lease'> = {
    subscription: activeSub
      ? {
          id: activeSub.id,
          plan_id: activeSub.plan_id,
          max_devices: activeSub.max_devices,
          starts_at: activeSub.starts_at,
          expires_at: activeSub.expires_at,
          remaining_days: Math.max(
            0,
            Math.ceil((Date.parse(activeSub.expires_at) - now.getTime()) / 86400000)
          ),
        }
      : null,
    seller,
    deviceCount: activeDevices.length,
    maxDevices,
    settingsVersion,
    serverTime,
  };

  if (!profile) {
    return { ...base, allowed: false, state: 'rejected', reason: 'Profile missing', lease: null };
  }

  if (profile.account_status === 'suspended') {
    return { ...base, allowed: false, state: 'suspended', reason: 'Account suspended by admin', lease: null };
  }

  if (profile.account_status === 'rejected') {
    return {
      ...base,
      allowed: false,
      state: 'rejected',
      reason: latestApproval?.rejection_reason ?? 'Approval request rejected by admin',
      lease: null,
    };
  }

  if (profile.account_status === 'pending_approval') {
    return {
      ...base,
      allowed: false,
      state: 'pending_approval',
      reason: 'Waiting for admin approval',
      lease: null,
    };
  }

  if (!activeSub) {
    return {
      ...base,
      allowed: false,
      state: 'expired',
      reason: 'No active subscription. Please subscribe or renew to unlock.',
      lease: null,
    };
  }

  if (deviceIdHash) {
    const matched = allDevices.find((d) => d.device_id_hash === deviceIdHash);
    if (matched?.status === 'revoked') {
      return {
        ...base,
        allowed: false,
        state: 'device_revoked',
        reason: 'This device has been revoked. Please contact admin or re-enroll.',
        lease: null,
      };
    }
    if (!matched && activeDevices.length >= maxDevices) {
      return {
        ...base,
        allowed: false,
        state: 'device_limit',
        reason: `Device limit reached (${activeDevices.length}/${maxDevices}). Revoke an old device or upgrade plan.`,
        lease: null,
      };
    }
  }

  // Sign short-lived lease token
  const signingSecret = Deno.env.get('ENTITLEMENT_SIGNING_SECRET') ?? 'dev-insecure-change-me';
  const payload = {
    sub: customerId,
    dev: deviceIdHash ?? null,
    sel: seller?.seller_id ?? null,
    status: 'active',
    maxDev: maxDevices,
    iat: Math.floor(now.getTime() / 1000),
    exp: Math.floor(now.getTime() / 1000) + LEASE_TTL_SECONDS,
    subExp: Math.floor(Date.parse(activeSub.expires_at) / 1000),
  };
  const sig = await hmacSha256Hex(signingSecret, JSON.stringify(payload));

  return {
    ...base,
    allowed: true,
    state: 'active',
    reason: null,
    lease: { payload, sig },
  };
}
