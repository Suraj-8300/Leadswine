import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { logAudit } from '../_shared/audit.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const { profile, adminClient } = await requireUser(req);
    const body = await req.json().catch(() => ({}));
    const note = body?.note ? String(body.note).trim().slice(0, 500) : null;

    // Fetch latest seller account if present
    const { data: seller } = await adminClient
      .from('seller_accounts')
      .select('id, seller_id, seller_name')
      .eq('customer_id', profile.id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    // Prevent duplicate pending requests
    const { data: existingPending } = await adminClient
      .from('approval_requests')
      .select('*')
      .eq('customer_id', profile.id)
      .eq('status', 'pending')
      .maybeSingle();

    if (existingPending) {
      return json({ ok: true, request: existingPending, alreadyPending: true });
    }

    const { data: request, error } = await adminClient
      .from('approval_requests')
      .insert({
        customer_id: profile.id,
        seller_account_id: seller?.id ?? null,
        status: 'pending',
        note,
      })
      .select()
      .single();

    if (error) return errorJson(error.message, 'DB_ERROR', 500);

    await adminClient
      .from('profiles')
      .update({ account_status: 'pending_approval' })
      .eq('id', profile.id)
      .neq('account_status', 'suspended');

    await adminClient.from('notifications').insert({
      recipient_id: null,
      is_admin: true,
      type: 'approval_requested',
      title: 'New Approval Request',
      body: `${profile.full_name ?? profile.email} requested access${seller ? ` (Seller ID: ${seller.seller_id})` : ''}.`,
    });

    await logAudit(adminClient, profile.id, profile.email, 'approval_requested', 'approval_request', request.id, {
      seller_id: seller?.seller_id ?? null,
    });

    return json({ ok: true, request });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
