import { handleCors, json, errorJson } from '../_shared/cors.ts';
import { requireAdmin } from '../_shared/auth.ts';
import { logAudit } from '../_shared/audit.ts';

Deno.serve(async (req) => {
  const pre = handleCors(req);
  if (pre) return pre;

  try {
    const { profile: admin, adminClient } = await requireAdmin(req);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const action = body?.action ?? new URL(req.url).searchParams.get('action') ?? '';

    switch (action) {
      case 'overview': {
        const nowIso = new Date().toISOString();
        const in7DaysIso = new Date(Date.now() + 7 * 86400000).toISOString();
        const [
          customersRes,
          activeSubsRes,
          pendingApprovalsRes,
          pendingPaymentsRes,
          expiringRes,
          verifiedOrdersRes,
        ] = await Promise.all([
          adminClient.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'customer'),
          adminClient.from('subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'active').gt('expires_at', nowIso),
          adminClient.from('approval_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          adminClient.from('payment_orders').select('id', { count: 'exact', head: true }).eq('status', 'submitted'),
          adminClient.from('subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'active').gt('expires_at', nowIso).lt('expires_at', in7DaysIso),
          adminClient.from('payment_orders').select('amount_inr').eq('status', 'verified'),
        ]);

        const totalRevenue = (verifiedOrdersRes.data ?? []).reduce((s, r) => s + Number(r.amount_inr || 0), 0);

        return json({
          ok: true,
          metrics: {
            totalCustomers: customersRes.count ?? 0,
            activeSubscriptions: activeSubsRes.count ?? 0,
            pendingApprovals: pendingApprovalsRes.count ?? 0,
            pendingPayments: pendingPaymentsRes.count ?? 0,
            expiringIn7Days: expiringRes.count ?? 0,
            totalRevenueInr: totalRevenue,
          },
        });
      }

      case 'approval_action': {
        const { requestId, decision, rejectionReason, activateDays, maxDevices } = body;
        if (!requestId || !['approve', 'reject'].includes(decision)) {
          return errorJson('requestId and decision (approve|reject) required', 'INVALID_INPUT', 400);
        }

        const { data: reqRow } = await adminClient
          .from('approval_requests')
          .select('*')
          .eq('id', requestId)
          .single();
        if (!reqRow) return errorJson('Request not found', 'NOT_FOUND', 404);

        await adminClient
          .from('approval_requests')
          .update({
            status: decision === 'approve' ? 'approved' : 'rejected',
            rejection_reason: decision === 'reject' ? String(rejectionReason ?? 'Rejected by admin').slice(0, 400) : null,
            reviewed_by: admin.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq('id', requestId);

        if (decision === 'approve') {
          if (reqRow.seller_account_id) {
            await adminClient
              .from('seller_accounts')
              .update({ verification_status: 'verified', verified_at: new Date().toISOString() })
              .eq('id', reqRow.seller_account_id);
          }

          await adminClient
            .from('profiles')
            .update({ account_status: 'active' })
            .eq('id', reqRow.customer_id);

          if (activateDays && Number(activateDays) > 0) {
            const days = Math.min(365, Math.max(1, Math.floor(Number(activateDays))));
            const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
            await adminClient.from('subscriptions').insert({
              customer_id: reqRow.customer_id,
              plan_id: 'starter_1d',
              status: 'active',
              max_devices: Math.max(1, Number(maxDevices ?? 1)),
              price_paid_inr: 0,
              starts_at: new Date().toISOString(),
              expires_at: expiresAt,
              created_by: admin.id,
            });
          }

          await adminClient.from('notifications').insert({
            recipient_id: reqRow.customer_id,
            is_admin: false,
            type: 'approval_approved',
            title: 'Account Approved',
            body: 'Your LeadsWine request has been approved by admin.',
          });
        } else {
          await adminClient
            .from('profiles')
            .update({ account_status: 'rejected' })
            .eq('id', reqRow.customer_id);

          await adminClient.from('notifications').insert({
            recipient_id: reqRow.customer_id,
            is_admin: false,
            type: 'approval_rejected',
            title: 'Approval Request Rejected',
            body: rejectionReason ? String(rejectionReason).slice(0, 400) : 'Contact admin for details.',
          });
        }

        await logAudit(adminClient, admin.id, admin.email, `approval_${decision}`, 'approval_request', requestId, {
          customer_id: reqRow.customer_id,
          rejectionReason: rejectionReason ?? null,
          activateDays: activateDays ?? null,
        });

        return json({ ok: true });
      }

      case 'subscription_action': {
        const { customerId, subAction, days, maxDevices, reason } = body;
        if (!customerId || !subAction) {
          return errorJson('customerId and subAction required', 'INVALID_INPUT', 400);
        }

        const now = new Date();
        if (subAction === 'activate' || subAction === 'renew') {
          const duration = Math.min(730, Math.max(1, Math.floor(Number(days ?? 30))));
          const { data: existing } = await adminClient
            .from('subscriptions')
            .select('*')
            .eq('customer_id', customerId)
            .eq('status', 'active')
            .gt('expires_at', now.toISOString())
            .order('expires_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          const expiresAt = existing && subAction === 'renew'
            ? new Date(Date.parse(existing.expires_at) + duration * 86400000).toISOString()
            : new Date(now.getTime() + duration * 86400000).toISOString();

          await adminClient.from('subscriptions').insert({
            customer_id: customerId,
            plan_id: existing?.plan_id ?? 'starter_1d',
            status: 'active',
            max_devices: Math.max(1, Number(maxDevices ?? existing?.max_devices ?? 1)),
            price_paid_inr: 0,
            starts_at: now.toISOString(),
            expires_at: expiresAt,
            renewed_from: existing?.id ?? null,
            created_by: admin.id,
          });

          await adminClient.from('profiles').update({ account_status: 'active' }).eq('id', customerId);
        } else if (subAction === 'suspend') {
          const { data: targetProf } = await adminClient.from('profiles').select('role, email').eq('id', customerId).maybeSingle();
          if (targetProf?.role === 'superadmin' || targetProf?.email?.toLowerCase() === 'surajdhere0000@gmail.com') {
            return errorJson('Forbidden: permanent superadmin cannot be suspended.', 'SUPERADMIN_PROTECTED', 403);
          }
          await adminClient.from('profiles').update({ account_status: 'suspended' }).eq('id', customerId);
          await adminClient
            .from('subscriptions')
            .update({ status: 'suspended', suspend_reason: reason ? String(reason).slice(0, 300) : 'Suspended by admin' })
            .eq('customer_id', customerId)
            .eq('status', 'active');
        } else if (subAction === 'reactivate') {
          await adminClient.from('profiles').update({ account_status: 'active' }).eq('id', customerId);
          await adminClient
            .from('subscriptions')
            .update({ status: 'active', suspend_reason: null })
            .eq('customer_id', customerId)
            .eq('status', 'suspended')
            .gt('expires_at', now.toISOString());
        } else if (subAction === 'expire') {
          await adminClient
            .from('subscriptions')
            .update({ status: 'expired', expires_at: now.toISOString() })
            .eq('customer_id', customerId)
            .eq('status', 'active');
        } else if (subAction === 'update_max_devices') {
          const cap = Math.max(1, Math.min(50, Math.floor(Number(maxDevices ?? 1))));
          const { data: existingSub } = await adminClient
            .from('subscriptions')
            .select('id')
            .eq('customer_id', customerId)
            .eq('status', 'active')
            .order('expires_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (existingSub) {
            await adminClient
              .from('subscriptions')
              .update({ max_devices: cap })
              .eq('id', existingSub.id);
          } else {
            // Free-access user without a subscription row yet — create one to store their admin device cap
            await adminClient.from('subscriptions').insert({
              customer_id: customerId,
              plan_id: 'starter_1d',
              status: 'active',
              max_devices: cap,
              price_paid_inr: 0,
              starts_at: now.toISOString(),
              expires_at: new Date(now.getTime() + 3650 * 86400000).toISOString(),
              created_by: admin.id,
            });
          }
        } else {
          return errorJson('Unknown subAction', 'INVALID_ACTION', 400);
        }

        await logAudit(adminClient, admin.id, admin.email, `subscription_${subAction}`, 'customer', customerId, {
          days,
          maxDevices,
          reason,
        });

        return json({ ok: true });
      }

      case 'payment_action': {
        const { orderId, decision, rejectionReason } = body;
        if (!orderId || !['verify', 'reject'].includes(decision)) {
          return errorJson('orderId and decision (verify|reject) required', 'INVALID_INPUT', 400);
        }

        if (decision === 'verify') {
          const { data, error } = await adminClient.rpc('activate_subscription_from_order', {
            p_order_id: orderId,
            p_actor_id: admin.id,
            p_actor_email: admin.email,
          });
          if (error) return errorJson(error.message, 'RPC_ERROR', 500);
          return json({ ok: true, result: data });
        }

        const { data: order, error } = await adminClient
          .from('payment_orders')
          .update({
            status: 'rejected',
            verified_by: admin.id,
            verified_at: new Date().toISOString(),
            rejection_reason: String(rejectionReason ?? 'Payment could not be verified').slice(0, 300),
          })
          .eq('id', orderId)
          .select()
          .single();

        if (error) return errorJson(error.message, 'DB_ERROR', 500);

        await adminClient.from('notifications').insert({
          recipient_id: order.customer_id,
          is_admin: false,
          type: 'payment_rejected',
          title: `Payment Rejected (${order.order_code})`,
          body: order.rejection_reason,
        });

        await logAudit(adminClient, admin.id, admin.email, 'payment_rejected', 'payment_order', orderId, {
          rejectionReason: order.rejection_reason,
        });

        return json({ ok: true, order });
      }

      case 'device_revoke': {
        const { deviceId, customerId, revokeAll } = body;
        if (revokeAll && customerId) {
          await adminClient.from('devices').update({ status: 'revoked' }).eq('customer_id', customerId);
          await logAudit(adminClient, admin.id, admin.email, 'devices_revoked_all', 'customer', customerId, {});
          return json({ ok: true });
        }
        if (!deviceId) return errorJson('deviceId required', 'INVALID_INPUT', 400);
        await adminClient.from('devices').update({ status: 'revoked' }).eq('id', deviceId);
        await logAudit(adminClient, admin.id, admin.email, 'device_revoked', 'device', deviceId, {});
        return json({ ok: true });
      }

      case 'device_restore': {
        const { deviceId } = body;
        if (!deviceId) return errorJson('deviceId required', 'INVALID_INPUT', 400);
        await adminClient.from('devices').update({ status: 'active' }).eq('id', deviceId);
        await logAudit(adminClient, admin.id, admin.email, 'device_restored', 'device', deviceId, {});
        return json({ ok: true });
      }

      case 'admin_promote': {
        const email = String(body?.email ?? '').trim().toLowerCase();
        if (!email || !email.includes('@')) {
          return errorJson('Valid email address required', 'INVALID_EMAIL', 400);
        }
        const { data: target } = await adminClient
          .from('profiles')
          .select('id, email, role')
          .eq('email', email)
          .maybeSingle();

        if (!target) {
          return errorJson('No account found for that email. Ask them to sign in once with Google first.', 'USER_NOT_FOUND', 404);
        }
        if (target.role === 'superadmin') {
          return errorJson('That account is already the permanent superadmin.', 'ALREADY_SUPERADMIN', 400);
        }
        if (target.role === 'admin') {
          return json({ ok: true, alreadyAdmin: true, profile: target });
        }

        const { data: updated, error } = await adminClient
          .from('profiles')
          .update({ role: 'admin', account_status: 'active' })
          .eq('id', target.id)
          .select('id, email, role, account_status')
          .single();

        if (error) return errorJson(error.message, 'DB_ERROR', 500);

        await logAudit(adminClient, admin.id, admin.email, 'admin_promoted', 'profile', target.id, { email: target.email });
        return json({ ok: true, profile: updated });
      }

      case 'admin_demote': {
        const targetId = String(body?.targetId ?? '');
        if (!targetId) return errorJson('targetId required', 'INVALID_INPUT', 400);

        const { data: target } = await adminClient
          .from('profiles')
          .select('id, email, role')
          .eq('id', targetId)
          .maybeSingle();

        if (!target) return errorJson('Admin account not found', 'NOT_FOUND', 404);
        if (target.role === 'superadmin' || target.email.toLowerCase() === 'surajdhere0000@gmail.com') {
          return errorJson('Forbidden: permanent superadmin cannot be removed or demoted.', 'SUPERADMIN_PROTECTED', 403);
        }

        const { data: updated, error } = await adminClient
          .from('profiles')
          .update({ role: 'customer' })
          .eq('id', target.id)
          .select('id, email, role')
          .single();

        if (error) return errorJson(error.message, 'DB_ERROR', 500);

        await logAudit(adminClient, admin.id, admin.email, 'admin_demoted', 'profile', target.id, { email: target.email });
        return json({ ok: true, profile: updated });
      }

      case 'seller_reset': {
        const { customerId } = body;
        if (!customerId) return errorJson('customerId required', 'INVALID_INPUT', 400);
        await adminClient.from('seller_accounts').delete().eq('customer_id', customerId);
        await logAudit(adminClient, admin.id, admin.email, 'seller_reset', 'customer', customerId, {});
        return json({ ok: true });
      }

      default:
        return errorJson('Unknown admin action', 'INVALID_ACTION', 400);
    }
  } catch (err: any) {
    return errorJson(err?.message ?? 'Internal error', err?.code ?? 'ERROR', err?.status ?? 500);
  }
});
