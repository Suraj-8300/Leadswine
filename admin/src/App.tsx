import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Shield, Users, Activity, LayoutDashboard, ScrollText, LogOut, RefreshCw, Download, ChevronDown, ChevronRight } from 'lucide-react';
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

      setUsers((profRes.data ?? []).map((p) => ({
        ...p,
        seller_accounts: sellersByCustomer.get(p.id) ?? [],
        subscriptions: subsByCustomer.get(p.id) ?? [],
        devices: devsByCustomer.get(p.id) ?? [],
      })));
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
      <div className="min-h-screen flex items-center justify-center bg-[#fafafa] p-6">
        <div className="max-w-xs w-full space-y-6">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-md bg-zinc-950 text-white text-xs font-semibold flex items-center justify-center">lw</span>
            <span className="font-semibold text-sm tracking-tight">LeadsWine Admin</span>
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight">Sign in</h1>
            <p className="text-xs text-zinc-500">Restricted console for authorized admin accounts.</p>
          </div>
          <button
            onClick={() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })}
            className="w-full py-2.5 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white font-medium text-sm transition"
          >
            Continue with Google
          </button>
        </div>
      </div>
    );
  }

  if (isAdmin === false) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafafa] p-6">
        <div className="max-w-xs w-full space-y-4">
          <h1 className="text-lg font-semibold tracking-tight">Access denied</h1>
          <p className="text-xs text-zinc-500">{session.user.email} is not authorized to open this console.</p>
          <button onClick={() => supabase.auth.signOut()} className="px-3.5 py-1.5 rounded-md border border-zinc-300 text-xs font-medium">
            Sign out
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

  const navItems: { id: AdminTab; label: string; count?: number; icon: any }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Users', count: regularUsers.length, icon: Users },
    { id: 'admins', label: 'Admins', count: adminUsers.length, icon: Shield },
    { id: 'leads', label: 'Activity', icon: Activity },
    { id: 'audit', label: 'Audit log', icon: ScrollText },
  ];

  const titles: Record<AdminTab, string> = {
    overview: 'Overview',
    users: 'Users',
    admins: 'Admins',
    leads: 'Lead activity',
    audit: 'Audit log',
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-950 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="md:w-56 shrink-0 bg-white border-b md:border-b-0 md:border-r border-zinc-200 flex flex-col">
        <div className="px-4 h-14 flex items-center gap-2.5 border-b border-zinc-100">
          <span className="w-6 h-6 rounded bg-zinc-950 text-white text-[11px] font-semibold flex items-center justify-center">lw</span>
          <span className="font-semibold text-sm tracking-tight">Admin</span>
        </div>

        <nav className="p-2 flex md:flex-col gap-0.5 overflow-x-auto flex-1">
          {navItems.map(({ id, label, count, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 rounded-md text-[13px] font-medium flex items-center justify-between gap-2 transition whitespace-nowrap ${
                tab === id ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-500 hover:text-zinc-950 hover:bg-zinc-50'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </span>
              {count !== undefined && (
                <span className="text-[11px] tabular-nums text-zinc-400">{count}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="hidden md:block p-3 border-t border-zinc-100 space-y-2">
          <div className="text-[11px] text-zinc-500 truncate px-2" title={session.user.email}>{session.user.email}</div>
          <button
            onClick={() => supabase.auth.signOut()}
            className="w-full px-2 py-1.5 rounded-md text-xs text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 flex items-center gap-2 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign out
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 min-w-0">
        <header className="h-14 px-6 border-b border-zinc-200 bg-white flex items-center justify-between">
          <h1 className="text-sm font-semibold tracking-tight">{titles[tab]}</h1>
          <div className="flex items-center gap-1">
            <button onClick={loadData} className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button onClick={() => supabase.auth.signOut()} className="md:hidden p-1.5 rounded-md text-zinc-500 hover:text-zinc-950" title="Sign out">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
          {notice && <div className="text-xs text-zinc-800 bg-zinc-100 border border-zinc-200 px-3.5 py-2.5 rounded-md">{notice}</div>}
          {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-3.5 py-2.5 rounded-md">{error}</div>}

          {tab === 'overview' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 border-y border-zinc-200 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 bg-white">
              {[
                { label: 'Users', value: regularUsers.length },
                { label: 'Active devices', value: totalActiveDevices },
                { label: 'Paused users', value: pausedUsers },
                { label: 'Lead events', value: leads.length },
              ].map((k) => (
                <div key={k.label} className="px-5 py-5">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">{k.label}</div>
                  <div className="text-2xl font-semibold tracking-tight tabular-nums mt-1.5">{k.value}</div>
                </div>
              ))}
            </div>
          )}

          {tab === 'users' && (
            <div className="bg-white border-y border-zinc-200">
              <div className="grid grid-cols-12 px-3 py-2.5 border-b border-zinc-200 text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
                <div className="col-span-6 sm:col-span-5">User</div>
                <div className="col-span-2 hidden sm:block">Seller ID</div>
                <div className="col-span-3 sm:col-span-2">Status</div>
                <div className="col-span-2 text-center">Devices</div>
                <div className="col-span-1 text-right"></div>
              </div>

              {regularUsers.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">No users signed up yet.</div>
              ) : (
                <div className="divide-y divide-zinc-100">
                  {regularUsers.map((u) => {
                    const allDevs: any[] = u.devices || [];
                    const activeDevs = allDevs.filter((d) => d.status === 'active').length;
                    const latestSub = (u.subscriptions || [])[0];
                    const maxDevs = latestSub?.max_devices ?? 1;
                    const isExpanded = expandedUserId === u.id;
                    const isPaused = u.account_status === 'suspended';

                    return (
                      <div key={u.id}>
                        <button
                          onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                          className="w-full grid grid-cols-12 items-center px-3 py-3 text-sm text-left hover:bg-zinc-50 transition"
                        >
                          <div className="col-span-6 sm:col-span-5 min-w-0 pr-3">
                            <div className="font-medium text-zinc-950 truncate">{u.full_name || u.email}</div>
                            <div className="text-xs text-zinc-500 truncate">{u.email}</div>
                          </div>
                          <div className="col-span-2 hidden sm:block font-mono text-xs text-zinc-500">
                            {u.seller_accounts?.[0]?.seller_id || '—'}
                          </div>
                          <div className="col-span-3 sm:col-span-2">
                            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-700">
                              <span className={`w-1.5 h-1.5 rounded-full ${isPaused ? 'bg-zinc-400' : 'bg-emerald-500'}`} />
                              {isPaused ? 'Paused' : 'Active'}
                            </span>
                          </div>
                          <div className="col-span-2 text-center text-xs text-zinc-600 tabular-nums">
                            {activeDevs} / {maxDevs}
                          </div>
                          <div className="col-span-1 flex justify-end text-zinc-400">
                            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="bg-zinc-50/80 border-t border-zinc-100 px-5 py-4 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                              <span className="text-zinc-500">
                                Joined {new Date(u.created_at).toLocaleDateString()} · Seller{' '}
                                <span className="font-mono text-zinc-700">{u.seller_accounts?.[0]?.seller_id || 'unlinked'}</span>
                              </span>
                              <div className="flex flex-wrap items-center gap-4">
                                <button
                                  onClick={() => {
                                    const cap = Number(window.prompt('Max devices:', String(maxDevs)));
                                    if (cap > 0) void runAction({ action: 'subscription_action', customerId: u.id, subAction: 'update_max_devices', maxDevices: cap }, `Limit updated to ${cap}`);
                                  }}
                                  className="text-zinc-600 hover:text-zinc-950 transition"
                                >
                                  Limit ({maxDevs})
                                </button>
                                <button
                                  onClick={() => void runAction({ action: 'seller_reset', customerId: u.id }, 'Seller binding cleared')}
                                  className="text-zinc-600 hover:text-zinc-950 transition"
                                >
                                  Reset seller
                                </button>
                                <button
                                  onClick={() => void runAction(
                                    { action: 'subscription_action', customerId: u.id, subAction: isPaused ? 'reactivate' : 'suspend' },
                                    isPaused ? 'Access restored' : 'Access paused'
                                  )}
                                  className={isPaused ? 'text-emerald-700 hover:text-emerald-900 font-medium' : 'text-zinc-600 hover:text-red-700 transition'}
                                >
                                  {isPaused ? 'Restore access' : 'Pause access'}
                                </button>
                              </div>
                            </div>

                            <div className="space-y-1.5 pt-2 border-t border-zinc-200/70">
                              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-zinc-500">
                                <span>Linked browsers</span>
                                {activeDevs > 0 && (
                                  <button
                                    onClick={() => void runAction({ action: 'device_revoke', customerId: u.id, revokeAll: true }, 'Paused all devices')}
                                    className="normal-case tracking-normal text-zinc-500 hover:text-zinc-950 underline underline-offset-2"
                                  >
                                    Pause all
                                  </button>
                                )}
                              </div>
                              {allDevs.length === 0 ? (
                                <div className="text-xs text-zinc-500 py-1.5">No browsers connected yet.</div>
                              ) : (
                                <div className="divide-y divide-zinc-200/70">
                                  {allDevs.map((d) => {
                                    const devActive = d.status === 'active';
                                    return (
                                      <div key={d.id} className="flex items-center justify-between py-2 text-xs">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${devActive ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                                          <span className="text-zinc-900 truncate">{d.device_label || 'Chrome'}</span>
                                          {d.extension_version && <span className="font-mono text-zinc-400">v{d.extension_version}</span>}
                                          <span className="text-zinc-400 hidden sm:inline tabular-nums">{new Date(d.last_seen_at).toLocaleString()}</span>
                                        </div>
                                        <button
                                          onClick={() => void runAction(
                                            { action: devActive ? 'device_revoke' : 'device_restore', deviceId: d.id },
                                            devActive ? 'Device paused' : 'Device restored'
                                          )}
                                          className="text-zinc-600 hover:text-zinc-950 font-medium shrink-0 ml-3"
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
            </div>
          )}

          {tab === 'admins' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-2 pb-5 border-b border-zinc-200">
                <input
                  id="new-admin-email"
                  name="new-admin-email"
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="user@gmail.com"
                  className="px-3 py-1.5 rounded-md bg-white border border-zinc-300 text-sm text-zinc-950 min-w-[240px]"
                />
                <button
                  onClick={async () => {
                    const email = newAdminEmail.trim().toLowerCase();
                    if (!email) return;
                    await runAction({ action: 'admin_promote', email }, `Added ${email} as admin`);
                    setNewAdminEmail('');
                  }}
                  className="px-3.5 py-1.5 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium"
                >
                  Add admin
                </button>
                <span className="text-xs text-zinc-500 ml-1">Must have signed in once with Google.</span>
              </div>

              <div className="bg-white border-y border-zinc-200 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-zinc-200 text-[11px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="py-2.5 pr-4 pl-2 font-medium">Admin</th>
                      <th className="py-2.5 px-4 font-medium">Role</th>
                      <th className="py-2.5 px-4 font-medium">Added</th>
                      <th className="py-2.5 pl-4 pr-2 font-medium text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {adminUsers.map((a) => {
                      const isSuper = a.role === 'superadmin' || a.email?.toLowerCase() === 'surajdhere0000@gmail.com';
                      return (
                        <tr key={a.id}>
                          <td className="py-3 pr-4 pl-2">
                            <div className="font-medium text-zinc-950">{a.full_name || a.email}</div>
                            <div className="text-xs text-zinc-500">{a.email}</div>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`text-xs font-medium ${isSuper ? 'text-amber-700' : 'text-zinc-600'}`}>
                              {isSuper ? 'Superadmin' : 'Admin'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs text-zinc-500 tabular-nums">{new Date(a.created_at).toLocaleDateString()}</td>
                          <td className="py-3 pl-4 pr-2 text-right text-xs">
                            {isSuper ? (
                              <span className="text-zinc-400">Permanent</span>
                            ) : (
                              <button
                                onClick={() => {
                                  if (window.confirm(`Remove admin access for ${a.email}?`)) {
                                    void runAction({ action: 'admin_demote', targetId: a.id }, `Removed admin access for ${a.email}`);
                                  }
                                }}
                                className="text-zinc-500 hover:text-red-700 transition font-medium"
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
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-500">Latest {leads.length} events across all users</p>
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
                  className="px-3 py-1.5 rounded-md border border-zinc-300 hover:border-zinc-400 disabled:opacity-40 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>
              <div className="bg-white border-y border-zinc-200 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-zinc-200 text-[11px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="py-2.5 pr-4 pl-2 font-medium">Time</th>
                      <th className="py-2.5 px-4 font-medium">User</th>
                      <th className="py-2.5 px-4 font-medium">Product</th>
                      <th className="py-2.5 px-4 font-medium">Event</th>
                      <th className="py-2.5 pl-4 pr-2 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {leads.length === 0 ? (
                      <tr><td colSpan={5} className="py-10 text-center text-xs text-zinc-500">No lead events synced yet.</td></tr>
                    ) : leads.map((l) => (
                      <tr key={l.id} className="hover:bg-zinc-50/70">
                        <td className="py-2.5 pr-4 pl-2 text-xs text-zinc-500 whitespace-nowrap tabular-nums">{new Date(l.occurred_at).toLocaleString()}</td>
                        <td className="py-2.5 px-4 text-xs text-zinc-600">{l.profiles?.email}</td>
                        <td className="py-2.5 px-4 text-zinc-900">{l.product || l.lead_ref}</td>
                        <td className="py-2.5 px-4"><span className="text-xs font-mono text-zinc-700">{l.event_type}</span></td>
                        <td className="py-2.5 pl-4 pr-2 text-xs text-zinc-500">{l.result_reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="bg-white border-y border-zinc-200 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-zinc-200 text-[11px] uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="py-2.5 pr-4 pl-2 font-medium">Time</th>
                    <th className="py-2.5 px-4 font-medium">Actor</th>
                    <th className="py-2.5 px-4 font-medium">Action</th>
                    <th className="py-2.5 pl-4 pr-2 font-medium">Target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {audits.length === 0 ? (
                    <tr><td colSpan={4} className="py-10 text-center text-xs text-zinc-500">No audit entries yet.</td></tr>
                  ) : audits.map((a) => (
                    <tr key={a.id} className="hover:bg-zinc-50/70">
                      <td className="py-2.5 pr-4 pl-2 text-xs text-zinc-500 whitespace-nowrap tabular-nums">{new Date(a.created_at).toLocaleString()}</td>
                      <td className="py-2.5 px-4 text-xs text-zinc-600">{a.actor_email}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-zinc-900">{a.action}</td>
                      <td className="py-2.5 pl-4 pr-2 text-xs font-mono text-zinc-500">{a.target_type}:{a.target_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
