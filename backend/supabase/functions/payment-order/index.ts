import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { logAudit } from '../_shared/audit.ts';

function makeOrderCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return 'LW-' + [...bytes].map((b) => chars[b % chars.length]).join('');
}

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  try {
    const { profile, adminClient } = await requireUser(req);
    const body = await req.json();
    const action = body?.action ?? 'create';

    if (action === 'create') {
      const planId = String(body?.planId ?? 'starter_1d');
      const extraDevices = Math.max(0, Math.min(20, Math.floor(Number(body?.extraDevices ?? 0))));
      const months = Math.max(1, Math.min(12, Math.floor(Number(body?.months ?? 1))));

      const { data: plan, error: planErr } = await adminClient
        .from('plans')
        .select('*')
        .eq('id', planId)
        .eq('is_active', true)
        .single();

      if (planErr || !plan) return errorJson('Plan not found', 'PLAN_NOT_FOUND', 404);

      const durationDays = plan.duration_days * months;
      const amountInr = (plan.price_inr + extraDevices * plan.extra_device_price_inr) * months;
      const orderCode = makeOrderCode();

      const { data: order, error } = await adminClient
        .from('payment_orders')
        .insert({
          order_code: orderCode,
          customer_id: profile.id,
          plan_id: plan.id,
          duration_days: durationDays,
          extra_devices: extraDevices,
          amount_inr: amountInr,
          provider: 'upi_manual',
          status: 'created',
        })
        .select()
        .single();

      if (error) return errorJson(error.message, 'DB_ERROR', 500);
      return json({ ok: true, order });
    }

    if (action === 'submit_utr') {
      const orderId = String(body?.orderId ?? '');
      const utr = String(body?.utrNumber ?? '').trim().replace(/\s+/g, '');

      if (!orderId || !/^[0-9A-Za-z]{10,22}$/.test(utr)) {
        return errorJson('Please enter a valid 12-digit UPI UTR / Reference number.', 'INVALID_UTR', 400);
      }

      const { data: existingOrder } = await adminClient
        .from('payment_orders')
        .select('*')
        .eq('id', orderId)
        .eq('customer_id', profile.id)
        .single();

      if (!existingOrder) return errorJson('Order not found', 'NOT_FOUND', 404);
      if (existingOrder.status === 'verified') {
        return errorJson('Order is already verified', 'ALREADY_VERIFIED', 409);
      }

      const { data: order, error } = await adminClient
        .from('payment_orders')
        .update({
          utr_number: utr,
          status: 'submitted',
        })
        .eq('id', orderId)
        .select()
        .single();

      if (error) {
        if (error.code === '23505') {
          return errorJson('This UTR number has already been submitted for another order.', 'DUPLICATE_UTR', 409);
        }
        return errorJson(error.message, 'DB_ERROR', 500);
      }

      await adminClient.from('notifications').insert({
        recipient_id: null,
        is_admin: true,
        type: 'payment_submitted',
        title: `UPI Payment Submitted (${order.order_code})`,
        body: `${profile.email} submitted ₹${order.amount_inr} with UTR ${utr}.`,
      });

      await logAudit(adminClient, profile.id, profile.email, 'payment_utr_submitted', 'payment_order', order.id, {
        order_code: order.order_code,
        utr_number: utr,
        amount_inr: order.amount_inr,
      });

      return json({ ok: true, order });
    }

    return errorJson('Unknown action', 'INVALID_ACTION', 400);
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
