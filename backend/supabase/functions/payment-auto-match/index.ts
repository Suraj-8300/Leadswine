import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { getAdminClient } from '../_shared/auth.ts';

// Optional zero-fee automation endpoint:
// Called by Google Apps Script when a UPI credit alert email arrives in Gmail.
Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;
  if (req.method !== 'POST') return errorJson('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const expectedSecret = Deno.env.get('PAYMENT_WEBHOOK_SECRET');
  const providedSecret = req.headers.get('x-webhook-secret');
  if (!expectedSecret || providedSecret !== expectedSecret) {
    return errorJson('Unauthorized webhook call', 'UNAUTHORIZED', 401);
  }

  try {
    const { orderCode, utrNumber, amountInr } = await req.json();
    const adminClient = getAdminClient();

    let orderQuery = adminClient
      .from('payment_orders')
      .select('id, order_code, amount_inr, status')
      .in('status', ['created', 'submitted']);

    if (orderCode) {
      orderQuery = orderQuery.eq('order_code', String(orderCode).trim().toUpperCase());
    } else if (utrNumber) {
      orderQuery = orderQuery.eq('utr_number', String(utrNumber).trim());
    } else {
      return errorJson('orderCode or utrNumber required', 'INVALID_PAYLOAD', 400);
    }

    const { data: order } = await orderQuery.maybeSingle();
    if (!order) {
      return json({ ok: true, matched: false, reason: 'No matching pending order' });
    }

    if (amountInr != null && Number(amountInr) < Number(order.amount_inr)) {
      return json({ ok: true, matched: false, reason: 'Amount less than expected' });
    }

    if (utrNumber) {
      await adminClient
        .from('payment_orders')
        .update({ utr_number: String(utrNumber).trim(), provider: 'upi_auto_email' })
        .eq('id', order.id);
    }

    const { data: result, error } = await adminClient.rpc('activate_subscription_from_order', {
      p_order_id: order.id,
      p_actor_id: null,
      p_actor_email: 'upi-auto-matcher',
    });

    if (error) return errorJson(error.message, 'RPC_ERROR', 500);
    return json({ ok: true, matched: true, result });
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
