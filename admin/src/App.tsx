import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Shield, Users, CheckCircle2, CreditCard, Activity, ScrollText, LogOut, RefreshCw, Download, Tag } from 'lucide-react';
import { supabase, adminAction } from './lib/supabase';

type AdminTab = 'overview' | 'approvals' | 'payments' | 'customers' | 'admins' | 'leads' | 'plans' | 'audit';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [metrics, setMetrics] = useState<any>({});
  const [approvals, setApprovals] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [audits, setAudits] = useState<any[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadData = useCallback(async () => {
    if (!session) return;
    setError('');
    try {
      const { data: prof } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .single();

      if (prof?.role !== 'admin' && prof?.role !== 'superadmin') {
        setIsAdmin(false);
        return;
      }
      setIsAdmin(true);

      const [ov, appRes, payRes, profRes, sellerRes, subRes, devRes, leadRes, planRes, audRes] = await Promise.all([
        adminAction({ action: 'overview' }),
        supabase.from('approval_requests').select('*').order('requested_at', { ascending: false }).limit(50),
        supabase.from('payment_orders').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('seller_accounts').select('*'),
        supabase.from('subscriptions').select('*').order('expires_at', { ascending: false }),
        supabase.from('devices').select('*'),
        supabase.from('lead_events').select('*').order('occurred_at', { ascending: false }).limit(100),
        supabase.from('plans').select('*').order('price_inr', { ascending: true }),
        supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100),
      ]);

      const firstErr = [appRes, payRes, profRes, sellerRes, subRes, devRes, leadRes, planRes, audRes].find((r) => r.error)?.error;
      if (firstErr) setError(firstErr.message);

      const profilesById = new Map<string, any>();
      for (const p of profRes.data ?? []) profilesById.set(p.id, p);

      const sellersById = new Map<string, any>();
      const sellersByCustomer = new Map<string, any[]>();
      for (const s of sellerRes.data ?? []) {
        sellersById.set(s.id, s);
        const list = sellersByCustomer.get(s.customer_id) ?? [];
        list.push(s);
        sellersByCustomer.set(s.customer_id, list);
      }

      const subsByCustomer = new Map<string, any[]>();
      for (const s of subRes.data ?? []) {
        const list = subsByCustomer.get(s.customer_id) ?? [];
        list.push(s);
        subsByCustomer.set(s.customer_id, list);
      }

      const devsByCustomer = new Map<string, any[]>();
      for (const d of devRes.data ?? []) {
        const list = devsByCustomer.get(d.customer_id) ?? [];
        list.push(d);
        devsByCustomer.set(d.customer_id, list);
      }

      const hydratedCustomers = (profRes.data ?? []).map((p) => ({
        ...p,
        seller_accounts: sellersByCustomer.get(p.id) ?? [],
        subscriptions: subsByCustomer.get(p.id) ?? [],
        devices: devsByCustomer.get(p.id) ?? [],
      }));

      setMetrics(ov.metrics || {});
      setApprovals((appRes.data ?? []).map((a) => ({
        ...a,
        profiles: profilesById.get(a.customer_id) ?? null,
        seller_accounts: a.seller_account_id ? sellersById.get(a.seller_account_id) ?? null : null,
      })));
      setPayments((payRes.data ?? []).map((o) => ({
        ...o,
        profiles: profilesById.get(o.customer_id) ?? null,
      })));
      setCustomers(hydratedCustomers);
      setLeads((leadRes.data ?? []).map((l) => ({
        ...l,
        profiles: profilesById.get(l.customer_id) ?? null,
      })));
      setPlans(planRes.data ?? []);
      setAudits(audRes.data ?? []);
    } catch (e: any) {
      setError(e.message);
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    void loadData();
    const channel = supabase
      .channel('admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_orders' }, () => void loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'approval_requests' }, () => void loadData())
      .subscribe();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') void loadData();
    }, 15000);
    return () => {
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [session, loadData]);

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6">
        <div className="max-w-sm w-full p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
            <Shield className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold">LeadsWine Admin Console</h1>
          <p className="text-xs text-slate-400">Restricted access. Authorized admin Google accounts only.</p>
          <button
            onClick={() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })}
            className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm"
          >
            Sign in with Admin Google Account
          </button>
        </div>
      </div>
    );
  }

  if (isAdmin === false) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6">
        <div className="max-w-sm w-full p-8 rounded-2xl bg-red-950/30 border border-red-800/60 text-center space-y-4">
          <h1 className="text-lg font-bold text-red-300">Access Denied</h1>
          <p className="text-xs text-slate-300">{session.user.email} does not have admin privileges.</p>
          <button onClick={() => supabase.auth.signOut()} className="px-4 py-2 rounded-lg bg-slate-800 text-xs font-semibold">
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const runAction = async (payload: Record<string, unknown>, okMsg: string) => {
    setError('');
    setNotice('');
    try {
      await adminAction(payload);
      setNotice(okMsg);
      await loadData();
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-extrabold text-sm">LW</div>
            <div>
              <div className="font-bold leading-none">LeadsWine Admin Panel</div>
              <div className="text-xs text-slate-400">{session.user.email}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={loadData} className="p-2 rounded-lg border border-slate-700 hover:bg-slate-800"><RefreshCw className="w-4 h-4" /></button>
            <button onClick={() => supabase.auth.signOut()} className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs flex items-center gap-1.5">
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        <nav className="flex flex-wrap gap-2">
          {[
            { id: 'overview', label: 'Overview', icon: Activity },
            { id: 'approvals', label: `Approvals (${metrics.pendingApprovals || 0})`, icon: CheckCircle2 },
            { id: 'payments', label: `Payments (${metrics.pendingPayments || 0})`, icon: CreditCard },
            { id: 'customers', label: `Customers (${customers.filter((c) => c.role === 'customer').length})`, icon: Users },
            { id: 'admins', label: `Admins (${customers.filter((c) => c.role === 'admin' || c.role === 'superadmin').length})`, icon: Shield },
            { id: 'leads', label: 'Lead Activity', icon: Activity },
            { id: 'plans', label: 'Plans', icon: Tag },
            { id: 'audit', label: 'Audit Logs', icon: ScrollText },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id as AdminTab)}
              className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 border ${
                tab === id ? 'bg-amber-500 border-amber-400 text-slate-950' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </nav>

        {notice && <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">{notice}</div>}
        {error && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">{error}</div>}

        {tab === 'overview' && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              { label: 'Customers', value: metrics.totalCustomers ?? 0 },
              { label: 'Active Subs', value: metrics.activeSubscriptions ?? 0 },
              { label: 'Pending Approvals', value: metrics.pendingApprovals ?? 0 },
              { label: 'Pending UPI', value: metrics.pendingPayments ?? 0 },
              { label: 'Expiring ≤7d', value: metrics.expiringIn7Days ?? 0 },
              { label: 'Verified Rev.', value: `₹${metrics.totalRevenueInr ?? 0}` },
            ].map((k) => (
              <div key={k.label} className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-2xl font-bold">{k.value}</div>
                <div className="text-xs text-slate-400 mt-1">{k.label}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'approvals' && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-800/60 text-xs uppercase text-slate-400">
                <tr>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Seller ID</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {approvals.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3">{r.profiles?.full_name || r.profiles?.email}<div className="text-xs text-slate-400">{r.profiles?.email}</div></td>
                    <td className="p-3 font-mono text-xs">{r.seller_accounts?.seller_id || '—'}</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-800 text-xs uppercase">{r.status}</span></td>
                    <td className="p-3 space-x-2 whitespace-nowrap">
                      {r.status === 'pending' && (
                        <>
                          <button onClick={() => runAction({ action: 'approval_action', requestId: r.id, decision: 'approve', activateDays: 30, maxDevices: 1 }, 'Approved & activated 30 days')} className="px-2.5 py-1 rounded bg-emerald-600 text-xs font-semibold">Approve +30d</button>
                          <button onClick={() => {
                            const reason = window.prompt('Rejection reason:') || 'Not eligible';
                            void runAction({ action: 'approval_action', requestId: r.id, decision: 'reject', rejectionReason: reason }, 'Request rejected');
                          }} className="px-2.5 py-1 rounded bg-red-600 text-xs font-semibold">Reject</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'payments' && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-800/60 text-xs uppercase text-slate-400">
                <tr>
                  <th className="p-3">Order</th>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">UTR</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {payments.map((o) => (
                  <tr key={o.id}>
                    <td className="p-3 font-mono text-xs">{o.order_code}</td>
                    <td className="p-3 text-xs">{o.profiles?.email}</td>
                    <td className="p-3 font-semibold">₹{o.amount_inr} <span className="text-xs text-slate-400">({o.duration_days}d)</span></td>
                    <td className="p-3 font-mono text-xs">{o.utr_number || '—'}</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-800 text-xs uppercase">{o.status}</span></td>
                    <td className="p-3 space-x-2 whitespace-nowrap">
                      {['created', 'submitted'].includes(o.status) && (
                        <>
                          <button onClick={() => runAction({ action: 'payment_action', orderId: o.id, decision: 'verify' }, `Payment ${o.order_code} verified & activated!`)} className="px-2.5 py-1 rounded bg-emerald-600 text-xs font-semibold">Verify &amp; Activate</button>
                          <button onClick={() => {
                            const reason = window.prompt('Rejection reason:') || 'UTR not matched';
                            void runAction({ action: 'payment_action', orderId: o.id, decision: 'reject', rejectionReason: reason }, 'Payment rejected');
                          }} className="px-2.5 py-1 rounded bg-red-600 text-xs font-semibold">Reject</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'customers' && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-800/60 text-xs uppercase text-slate-400">
                <tr>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Seller ID</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Devices</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {customers.filter((c) => c.role === 'customer').map((c) => {
                  const activeDev = (c.devices || []).filter((d: any) => d.status === 'active').length;
                  const latestSub = (c.subscriptions || [])[0];
                  return (
                    <tr key={c.id}>
                      <td className="p-3">{c.full_name || c.email}<div className="text-xs text-slate-400">{c.email}</div></td>
                      <td className="p-3 font-mono text-xs">{c.seller_accounts?.[0]?.seller_id || '—'}</td>
                      <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-800 text-xs uppercase">{c.account_status}</span></td>
                      <td className="p-3 text-xs">{activeDev} / {latestSub?.max_devices ?? 1}</td>
                      <td className="p-3 space-x-1.5 whitespace-nowrap">
                        <button onClick={() => runAction({ action: 'subscription_action', customerId: c.id, subAction: 'renew', days: 30 }, 'Extended +30 days')} className="px-2 py-1 rounded bg-emerald-600/80 text-xs">+30d</button>
                        <button onClick={() => {
                          const cap = Number(window.prompt('New max devices:', String(latestSub?.max_devices ?? 1)));
                          if (cap > 0) void runAction({ action: 'subscription_action', customerId: c.id, subAction: 'update_max_devices', maxDevices: cap }, `Device limit updated to ${cap}`);
                        }} className="px-2 py-1 rounded bg-blue-600/80 text-xs">Devices</button>
                        <button onClick={() => runAction({ action: 'subscription_action', customerId: c.id, subAction: c.account_status === 'suspended' ? 'reactivate' : 'suspend' }, 'Status updated')} className="px-2 py-1 rounded bg-amber-600/80 text-xs">{c.account_status === 'suspended' ? 'Reactivate' : 'Suspend'}</button>
                        <button onClick={() => runAction({ action: 'subscription_action', customerId: c.id, subAction: 'expire' }, 'Subscription expired now')} className="px-2 py-1 rounded bg-slate-700 text-xs">Expire</button>
                        <button onClick={() => runAction({ action: 'seller_reset', customerId: c.id }, 'Seller binding reset')} className="px-2 py-1 rounded bg-slate-700 text-xs">Reset Seller</button>
                        <button onClick={() => runAction({ action: 'device_revoke', customerId: c.id, revokeAll: true }, 'All devices revoked')} className="px-2 py-1 rounded bg-red-600/80 text-xs">Revoke Devs</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'admins' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[220px]">
                <div className="font-semibold text-sm">Add New Admin</div>
                <div className="text-xs text-slate-400">Any admin can add or remove regular admins. Permanent superadmin cannot be removed.</div>
              </div>
              <input
                type="email"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="email@gmail.com"
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 min-w-[220px]"
              />
              <button
                onClick={async () => {
                  const email = newAdminEmail.trim().toLowerCase();
                  if (!email) return;
                  await runAction({ action: 'admin_promote', email }, `Promoted ${email} to Admin`);
                  setNewAdminEmail('');
                }}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold"
              >
                Make Admin
              </button>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/60 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="p-3">Admin</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Added</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {customers
                    .filter((c) => c.role === 'admin' || c.role === 'superadmin')
                    .sort((a, b) => (a.role === 'superadmin' ? -1 : b.role === 'superadmin' ? 1 : 0))
                    .map((a) => {
                      const isSuper = a.role === 'superadmin' || a.email?.toLowerCase() === 'surajdhere0000@gmail.com';
                      return (
                        <tr key={a.id}>
                          <td className="p-3">
                            {a.full_name || a.email}
                            <div className="text-xs text-slate-400">{a.email}</div>
                          </td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded text-xs font-semibold uppercase ${
                              isSuper
                                ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                                : 'bg-blue-500/20 text-blue-300'
                            }`}>
                              {isSuper ? 'Superadmin' : 'Admin'}
                            </span>
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-xs uppercase">{a.account_status}</span>
                          </td>
                          <td className="p-3 text-xs text-slate-400">{new Date(a.created_at).toLocaleDateString()}</td>
                          <td className="p-3">
                            {isSuper ? (
                              <span className="text-xs text-amber-300/80 font-medium">🔒 Permanent</span>
                            ) : (
                              <button
                                onClick={() => {
                                  if (window.confirm(`Remove admin access for ${a.email}?`)) {
                                    void runAction({ action: 'admin_demote', targetId: a.id }, `Removed admin access for ${a.email}`);
                                  }
                                }}
                                className="px-2.5 py-1 rounded bg-red-600/80 hover:bg-red-600 text-xs font-semibold"
                              >
                                Remove Admin
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'leads' && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <button
                onClick={() => {
                  const header = ['occurred_at', 'email', 'lead_ref', 'product', 'country', 'event_type', 'result_reason'];
                  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                  const rows = leads.map((l) => [l.occurred_at, l.profiles?.email, l.lead_ref, l.product, l.country, l.event_type, l.result_reason].map(esc).join(','));
                  const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `leadswine-admin-leads-${new Date().toISOString().slice(0, 10)}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                disabled={leads.length === 0}
                className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/60 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="p-3">Time</th>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Product</th>
                    <th className="p-3">Event</th>
                    <th className="p-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {leads.map((l) => (
                    <tr key={l.id}>
                      <td className="p-3 text-xs text-slate-400 whitespace-nowrap">{new Date(l.occurred_at).toLocaleString()}</td>
                      <td className="p-3 text-xs">{l.profiles?.email}</td>
                      <td className="p-3">{l.product || l.lead_ref}</td>
                      <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-800 text-xs">{l.event_type}</span></td>
                      <td className="p-3 text-xs text-slate-400">{l.result_reason || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'plans' && (
          <div className="grid md:grid-cols-2 gap-4">
            {plans.map((p) => (
              <div key={p.id} className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-bold text-lg">{p.name}</h3>
                    <div className="text-xs text-slate-400 font-mono">{p.id}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-xs ${p.is_active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                    {p.is_active ? 'Active' : 'Hidden'}
                  </span>
                </div>
                <div className="text-2xl font-bold">₹{p.price_inr} <span className="text-xs font-normal text-slate-400">/ {p.duration_days} days</span></div>
                <div className="text-xs text-slate-400">Included devices: {p.max_devices} · Extra device: +₹{p.extra_device_price_inr}</div>
                <button
                  onClick={async () => {
                    const price = Number(window.prompt(`New price (INR) for ${p.name}:`, String(p.price_inr)));
                    const extra = Number(window.prompt(`Extra device price (INR) for ${p.name}:`, String(p.extra_device_price_inr)));
                    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(extra) || extra < 0) return;
                    const { error: upErr } = await supabase.from('plans').update({ price_inr: price, extra_device_price_inr: extra }).eq('id', p.id);
                    if (upErr) setError(upErr.message);
                    else { setNotice(`Updated ${p.name} pricing.`); void loadData(); }
                  }}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-semibold"
                >
                  Edit Pricing
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === 'audit' && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-800/60 text-xs uppercase text-slate-400">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Actor</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {audits.map((a) => (
                  <tr key={a.id}>
                    <td className="p-3 text-xs text-slate-400 whitespace-nowrap">{new Date(a.created_at).toLocaleString()}</td>
                    <td className="p-3 text-xs">{a.actor_email}</td>
                    <td className="p-3 font-mono text-xs">{a.action}</td>
                    <td className="p-3 text-xs text-slate-400">{a.target_type}:{a.target_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
