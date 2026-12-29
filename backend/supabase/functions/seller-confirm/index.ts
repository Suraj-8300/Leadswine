import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const { profile, adminClient } = await requireUser(req);
    const { sellerId, sellerName } = await req.json();

    const cleanSellerId = String(sellerId ?? '').replace(/\D/g, '');
    if (!cleanSellerId) {
      return errorJson('Valid numeric IndiaMART Seller ID is required', 'INVALID_SELLER_ID', 400);
    }

    // Ensure another customer hasn't already verified this seller_id
    const { data: existingVerified } = await adminClient
      .from('seller_accounts')
      .select('customer_id')
      .eq('seller_id', cleanSellerId)
      .eq('verification_status', 'verified')
      .maybeSingle();

    if (existingVerified && existingVerified.customer_id !== profile.id) {
      return errorJson(
        'This IndiaMART Seller ID is already bound to another LeadsWine account.',
        'SELLER_ALREADY_BOUND',
        409
      );
    }

    const { data, error } = await adminClient
      .from('seller_accounts')
      .upsert(
        {
          customer_id: profile.id,
          seller_id: cleanSellerId,
          seller_name: sellerName ? String(sellerName).trim().slice(0, 200) : null,
          verification_method: 'extension_observed_confirm',
          verification_status: existingVerified?.customer_id === profile.id ? 'verified' : 'pending',
        },
        { onConflict: 'customer_id,seller_id' }
      )
      .select()
      .single();

    if (error) return errorJson(error.message, 'DB_ERROR', 500);
    return json({ ok: true, sellerAccount: data });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
