import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Shield, Users, Activity, ScrollText, LogOut, RefreshCw, Download, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase, adminAction } from './lib/supabase';

type AdminTab = 'overview' | 'users' | 'admins' | 'leads' | 'audit';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [tab, setTab] = useState<AdminTab>('users');
  const [users, setUsers] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [audits, setAudits] = useState<any[]>([]);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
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

      const [profRes, sellerRes, subRes, devRes, leadRes, audRes] = await Promise.all([
        supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('seller_accounts').select('*'),
        supabase.from('subscriptions').select('*').order('expires_at', { ascending: false }),
        supabase.from('devices').select('*').order('last_seen_at', { ascending: false }),
        supabase.from('lead_events').select('*').order('occurred_at', { ascending: false }).limit(100),
        supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100),
      ]);

      const firstErr = [profRes, sellerRes, subRes, devRes, leadRes, audRes].find((r) => r.error)?.error;
      if (firstErr) setError(firstErr.message);

      const profilesById = new Map<string, any>();
      for (const p of profRes.data ?? []) profilesById.set(p.id, p);

      const sellersByCustomer = new Map<string, any[]>();
      for (const s of sellerRes.data ?? []) {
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

      const hydratedUsers = (profRes.data ?? []).map((p) => ({
        ...p,
        seller_accounts: sellersByCustomer.get(p.id) ?? [],
        subscriptions: subsByCustomer.get(p.id) ?? [],
        devices: devsByCustomer.get(p.id) ?? [],
      }));

      setUsers(hydratedUsers);
      setLeads((leadRes.data ?? []).map((l) => ({
        ...l,
        profiles: profilesById.get(l.customer_id) ?? null,
      })));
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'devices' }, () => void loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => void loadData())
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

  const regularUsers = users.filter((u) => u.role === 'customer');
  const adminUsers = users
    .filter((u) => u.role === 'admin' || u.role === 'superadmin')
    .sort((a, b) => (a.role === 'superadmin' ? -1 : b.role === 'superadmin' ? 1 : 0));
  const totalActiveDevices = users.reduce(
    (sum, u) => sum + (u.devices || []).filter((d: any) => d.status === 'active').length,
    0
  );
  const pausedUsers = regularUsers.filter((u) => u.account_status === 'suspended').length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-extrabold text-sm">LW</div>
            <div>
              <div className="font-bold leading-none">LeadsWine Admin</div>
              <div className="text-xs text-slate-400">{session.user.email}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={loadData} className="p-2 rounded-lg border border-slate-700 hover:bg-slate-800" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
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
            { id: 'users', label: `Users (${regularUsers.length})`, icon: Users },
            { id: 'admins', label: `Admins (${adminUsers.length})`, icon: Shield },
            { id: 'leads', label: 'Lead Activity', icon: Activity },
            { id: 'audit', label: 'Audit Logs', icon: ScrollText },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id as AdminTab)}
              className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 border transition ${
                tab === id ? 'bg-slate-100 border-slate-100 text-slate-950' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </nav>

        {notice && <div className="p-3 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200 text-sm">{notice}</div>}
        {error && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">{error}</div>}

        {tab === 'overview' && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'Total Users', value: regularUsers.length },
              { label: 'Active Devices', value: totalActiveDevices },
              { label: 'Paused Users', value: pausedUsers },
              { label: 'Synced Lead Events', value: leads.length },
            ].map((k) => (
              <div key={k.label} className="p-5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-2xl font-bold">{k.value}</div>
                <div className="text-xs text-slate-400 mt-1">{k.label}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'users' && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden divide-y divide-slate-800">
            <div className="grid grid-cols-12 px-4 py-3 bg-slate-800/50 text-xs uppercase text-slate-400 font-medium">
              <div className="col-span-5">User</div>
              <div className="col-span-2 hidden sm:block">Seller ID</div>
              <div className="col-span-2">Status</div>
              <div className="col-span-1 text-center">Devices</div>
              <div className="col-span-2 text-right">Details</div>
            </div>

            {regularUsers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No users signed up yet.</div>
            ) : regularUsers.map((u) => {
              const allDevs: any[] = u.devices || [];
              const activeDevs = allDevs.filter((d) => d.status === 'active').length;
              const latestSub = (u.subscriptions || [])[0];
              const maxDevs = latestSub?.max_devices ?? 3;
              const isExpanded = expandedUserId === u.id;
              const isPaused = u.account_status === 'suspended';

              return (
                <div key={u.id} className="divide-y divide-slate-800/60">
                  <div className="grid grid-cols-12 items-center px-4 py-3.5 text-sm hover:bg-slate-800/30 transition">
                    <div className="col-span-5 min-w-0 pr-2">
                      <div className="font-medium truncate">{u.full_name || u.email}</div>
                      <div className="text-xs text-slate-400 truncate">{u.email}</div>
                    </div>
                    <div className="col-span-2 hidden sm:block font-mono text-xs text-slate-400">
                      {u.seller_accounts?.[0]?.seller_id || '—'}
                    </div>
                    <div className="col-span-2">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        isPaused
                          ? 'bg-slate-800 text-slate-400 border border-slate-700'
                          : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                      }`}>
                        {isPaused ? 'Paused' : 'Active'}
                      </span>
                    </div>
                    <div className="col-span-1 text-center text-xs text-slate-300">
                      {activeDevs}/{maxDevs}
                    </div>
                    <div className="col-span-2 flex justify-end">
                      <button
                        onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                        className="px-2.5 py-1 rounded-md border border-slate-700/80 hover:bg-slate-800 text-xs text-slate-300 inline-flex items-center gap-1"
                      >
                        Manage {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="bg-slate-950/70 px-5 py-4 space-y-4">
                      {/* Subtle account actions */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-slate-400">
                          Joined {new Date(u.created_at).toLocaleDateString()} · Seller ID:{' '}
                          <span className="font-mono text-slate-300">{u.seller_accounts?.[0]?.seller_id || 'not linked'}</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            onClick={() => {
                              const cap = Number(window.prompt('Max devices for this user:', String(maxDevs)));
                              if (cap > 0) void runAction({ action: 'subscription_action', customerId: u.id, subAction: 'update_max_devices', maxDevices: cap }, `Updated device limit to ${cap}`);
                            }}
                            className="px-2.5 py-1 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-300"
                          >
                            Set limit ({maxDevs})
                          </button>
                          <button
                            onClick={() => void runAction({ action: 'seller_reset', customerId: u.id }, 'Seller binding cleared')}
                            className="px-2.5 py-1 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-300"
                          >
                            Reset seller
                          </button>
                          <button
                            onClick={() => void runAction(
                              { action: 'subscription_action', customerId: u.id, subAction: isPaused ? 'reactivate' : 'suspend' },
                              isPaused ? 'Account access restored' : 'Account access paused'
                            )}
                            className={`px-2.5 py-1 rounded-md border text-xs ${
                              isPaused
                                ? 'border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10'
                                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {isPaused ? 'Restore access' : 'Pause access'}
                          </button>
                        </div>
                      </div>

                      {/* Subtle per-device controls */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
                            Devices ({allDevs.length})
                          </span>
                          {activeDevs > 0 && (
                            <button
                              onClick={() => void runAction({ action: 'device_revoke', customerId: u.id, revokeAll: true }, 'Paused all devices for user')}
                              className="text-[11px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
                            >
                              Pause all
                            </button>
                          )}
                        </div>

                        {allDevs.length === 0 ? (
                          <div className="text-xs text-slate-500 py-2">No browsers linked yet.</div>
                        ) : (
                          <div className="space-y-1.5">
                            {allDevs.map((d) => {
                              const devActive = d.status === 'active';
                              return (
                                <div
                                  key={d.id}
                                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-slate-800/80 text-xs"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${devActive ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                                    <span className="text-slate-200 truncate">{d.device_label || 'Chrome'}</span>
                                    {d.extension_version && <span className="text-slate-500">v{d.extension_version}</span>}
                                    <span className="text-slate-500 hidden sm:inline">
                                      · seen {new Date(d.last_seen_at).toLocaleString()}
                                    </span>
                                  </div>
                                  <button
                                    onClick={() => void runAction(
                                      { action: devActive ? 'device_revoke' : 'device_restore', deviceId: d.id },
                                      devActive ? 'Device paused' : 'Device restored'
                                    )}
                                    className="px-2.5 py-0.5 rounded border border-slate-700 hover:bg-slate-800 text-slate-300 shrink-0 ml-2"
                                  >
                                    {devActive ? 'Pause' : 'Restore'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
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
                  {adminUsers.map((a) => {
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
                            <span className="text-xs text-amber-300/80 font-medium">Permanent</span>
                          ) : (
                            <button
                              onClick={() => {
                                if (window.confirm(`Remove admin access for ${a.email}?`)) {
                                  void runAction({ action: 'admin_demote', targetId: a.id }, `Removed admin access for ${a.email}`);
                                }
                              }}
                              className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 text-xs text-slate-300"
                            >
                              Remove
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
                    <th className="p-3">User</th>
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
