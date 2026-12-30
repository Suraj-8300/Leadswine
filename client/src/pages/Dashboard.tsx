import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LogOut, Download, RefreshCw, KeyRound, Sliders, BarChart3, Laptop, ListFilter } from 'lucide-react';
import { supabase, callFn } from '../lib/supabase';

type Tab = 'overview' | 'filters' | 'leads' | 'devices';

export default function Dashboard({ session }: { session: Session }) {
  const [tab, setTab] = useState<Tab>('overview');
  const [bootstrap, setBootstrap] = useState<any>(null);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [settingsText, setSettingsText] = useState('');
  const [settingsObj, setSettingsObj] = useState<any>({});
  const [showRawJson, setShowRawJson] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(1);
  const [pairingCode, setPairingCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const boot = await callFn('auth-bootstrap', { body: {} });
      setBootstrap(boot);

      const [mRes, lRes, dRes] = await Promise.all([
        supabase.from('daily_metrics').select('*').order('metric_date', { ascending: false }).limit(30),
        supabase.from('lead_events').select('*').order('occurred_at', { ascending: false }).limit(100),
        supabase.from('devices').select('*').order('enrolled_at', { ascending: false }),
      ]);
      setMetrics(mRes.data ?? []);
      setLeads(lRes.data ?? []);
      setDevices(dRes.data ?? []);

      if (boot.entitlement?.allowed) {
        const sData = await callFn('settings-sync', { method: 'GET' }).catch(() => null);
        if (sData?.settings) {
          setSettingsObj(sData.settings);
          setSettingsText(JSON.stringify(sData.settings, null, 2));
          setSettingsVersion(sData.version ?? 1);
        }
      }
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const channel = supabase
      .channel(`client-live-${session.user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'devices', filter: `customer_id=eq.${session.user.id}` }, () => void loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${session.user.id}` }, () => void loadAll())
      .subscribe();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') void loadAll();
    }, 15000);
    return () => {
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [loadAll, session.user.id]);

  const totals = metrics.reduce(
    (acc, r) => ({
      captured: acc.captured + (r.captured_count || 0),
      matched: acc.matched + (r.matched_count || 0),
      rejected: acc.rejected + (r.rejected_count || 0),
      success: acc.success + (r.contact_success_count || 0),
      failed: acc.failed + (r.contact_failed_count || 0),
    }),
    { captured: 0, matched: 0, rejected: 0, success: 0, failed: 0 }
  );

  const ent = bootstrap?.entitlement;

  const handleDownload = async () => {
    setError('');
    try {
      const data = await callFn('download-extension');
      window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      setNotice(`Downloading LeadsWine v${data.version} (link valid for 5 min).`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleCreatePairingCode = async () => {
    setError('');
    try {
      const data = await callFn('pairing-code', { body: { action: 'create' } });
      setPairingCode({ code: data.code, expiresAt: data.expiresAt });
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleSaveSettings = async (overrideObj?: any) => {
    setError('');
    setNotice('');
    try {
      const parsed = overrideObj ?? (showRawJson ? JSON.parse(settingsText) : settingsObj);
      const res = await callFn('settings-sync', {
        method: 'PUT',
        body: { settings: parsed, baseVersion: settingsVersion, source: 'client_web' },
      });
      setSettingsObj(res.settings);
      setSettingsText(JSON.stringify(res.settings, null, 2));
      setSettingsVersion(res.version);
      setNotice(`Filters saved (v${res.version}). Chrome will sync automatically.`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const updateSetting = (patch: Record<string, unknown>) => {
    const next = { ...settingsObj, ...patch };
    setSettingsObj(next);
    setSettingsText(JSON.stringify(next, null, 2));
  };

  const handleExportLeadsCsv = () => {
    const header = ['occurred_at', 'lead_ref', 'product', 'country', 'quantity', 'event_type', 'result_reason'];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = leads.map((l) => header.map((k) => escape(l[k])).join(','));
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leadswine-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const navItems: { id: Tab; label: string; icon: any }[] = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'filters', label: 'Filters', icon: Sliders },
    { id: 'leads', label: 'Lead activity', icon: ListFilter },
    { id: 'devices', label: 'Devices', icon: Laptop },
  ];

  const pageTitle: Record<Tab, string> = {
    overview: 'Overview',
    filters: 'Extension filters',
    leads: 'Lead activity',
    devices: 'Devices & pairing',
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-950 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="md:w-56 shrink-0 bg-white border-b md:border-b-0 md:border-r border-zinc-200 flex flex-col">
        <div className="px-4 h-14 flex items-center gap-2.5 border-b border-zinc-100">
          <span className="w-6 h-6 rounded bg-zinc-950 text-white text-[11px] font-semibold flex items-center justify-center">lw</span>
          <span className="font-semibold text-sm tracking-tight">LeadsWine</span>
        </div>

        <nav className="p-2 flex md:flex-col gap-0.5 overflow-x-auto flex-1">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 rounded-md text-[13px] font-medium flex items-center gap-2.5 transition whitespace-nowrap ${
                tab === id
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'text-zinc-500 hover:text-zinc-950 hover:bg-zinc-50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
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
        <header className="h-14 px-6 border-b border-zinc-200 bg-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-semibold tracking-tight">{pageTitle[tab]}</h1>
            {ent && (
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${ent.allowed ? 'text-emerald-700' : 'text-zinc-500'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${ent.allowed ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                {ent.allowed ? 'Ready' : 'Paused'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={loadAll} className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={handleDownload}
              className="px-3 py-1.5 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium inline-flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" /> Extension zip
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="md:hidden p-1.5 rounded-md text-zinc-500 hover:text-zinc-950"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="max-w-4xl mx-auto px-6 py-8 space-y-8">
          {notice && <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-3.5 py-2.5 rounded-md">{notice}</div>}
          {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-3.5 py-2.5 rounded-md">{error}</div>}

          {tab === 'overview' && (
            <div className="space-y-10">
              {/* Clean metric row separated by subtle hairlines */}
              <div className="grid grid-cols-2 sm:grid-cols-5 border-y border-zinc-200 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 bg-white">
                {[
                  { label: 'Captured', value: totals.captured },
                  { label: 'Matched', value: totals.matched },
                  { label: 'Rejected', value: totals.rejected },
                  { label: 'Contacted', value: totals.success },
                  { label: 'Failed', value: totals.failed },
                ].map((m) => (
                  <div key={m.label} className="px-5 py-5">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">{m.label}</div>
                    <div className="text-2xl font-semibold tracking-tight tabular-nums mt-1.5">{m.value}</div>
                  </div>
                ))}
              </div>

              <div className="divide-y divide-zinc-200 border-t border-zinc-200">
                <div className="py-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium">Chrome extension</div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      {ent?.allowed
                        ? `${ent.deviceCount} of ${ent.maxDevices} browser slot(s) connected.`
                        : ent?.reason || 'Access is currently paused.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTab('devices')}
                      className="px-3 py-1.5 rounded-md border border-zinc-300 hover:border-zinc-400 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <KeyRound className="w-3.5 h-3.5" /> Pair browser
                    </button>
                    <button
                      onClick={handleDownload}
                      className="px-3 py-1.5 rounded-md bg-emerald-900 hover:bg-emerald-800 text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Download v1.5.0
                    </button>
                  </div>
                </div>

                <div className="py-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium">Remote filters</div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      Version <span className="font-mono">v{settingsVersion}</span> · {(Array.isArray(settingsObj.keywords) ? settingsObj.keywords : []).length} product keyword(s) configured.
                    </div>
                  </div>
                  <button
                    onClick={() => setTab('filters')}
                    className="px-3 py-1.5 rounded-md border border-zinc-300 hover:border-zinc-400 text-xs font-medium"
                  >
                    Edit filters
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'filters' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200">
                <p className="text-xs text-zinc-500">
                  Changes sync automatically to your connected Chrome extension (<span className="font-mono">v{settingsVersion}</span>).
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowRawJson((v) => !v)}
                    className="px-3 py-1.5 rounded-md border border-zinc-300 hover:border-zinc-400 text-xs font-medium"
                  >
                    {showRawJson ? 'Form view' : 'Raw JSON'}
                  </button>
                  <button
                    onClick={() => handleSaveSettings()}
                    className="px-3.5 py-1.5 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium"
                  >
                    Save changes
                  </button>
                </div>
              </div>

              {showRawJson ? (
                <textarea
                  value={settingsText}
                  onChange={(e) => setSettingsText(e.target.value)}
                  rows={18}
                  className="w-full p-4 rounded-lg bg-white border border-zinc-300 font-mono text-xs text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-950/10"
                />
              ) : (
                <div className="divide-y divide-zinc-200">
                  <div className="pb-6 grid sm:grid-cols-12 gap-4">
                    <div className="sm:col-span-4">
                      <div className="text-sm font-medium">Monitoring</div>
                      <div className="text-xs text-zinc-500 mt-0.5">Control lead capture and polling cadence.</div>
                    </div>
                    <div className="sm:col-span-8 space-y-3 text-sm">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input type="checkbox" className="accent-zinc-950" checked={settingsObj.enabled !== false} onChange={(e) => updateSetting({ enabled: e.target.checked })} />
                        Enable extension monitoring
                      </label>
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input type="checkbox" className="accent-zinc-950" checked={settingsObj.polling?.enabled !== false} onChange={(e) => updateSetting({ polling: { ...(settingsObj.polling || {}), enabled: e.target.checked } })} />
                        Enable direct lead polling
                      </label>
                      <div className="max-w-[200px] pt-1">
                        <label className="block text-xs text-zinc-500 mb-1">Polling interval (seconds)</label>
                        <input
                          type="number"
                          min={6}
                          max={300}
                          value={settingsObj.polling?.intervalSeconds ?? 8}
                          onChange={(e) => updateSetting({ polling: { ...(settingsObj.polling || {}), intervalSeconds: Number(e.target.value) } })}
                          className="w-full px-3 py-1.5 rounded-md bg-white border border-zinc-300 text-sm tabular-nums"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="py-6 grid sm:grid-cols-12 gap-4">
                    <div className="sm:col-span-4">
                      <div className="text-sm font-medium">Auto-contact</div>
                      <div className="text-xs text-zinc-500 mt-0.5">Method, caps, and delay between attempts.</div>
                    </div>
                    <div className="sm:col-span-8 space-y-4 text-sm">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input type="checkbox" className="accent-zinc-950" checked={settingsObj.autoContact?.enabled === true} onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), enabled: e.target.checked } })} />
                        Automatically contact matching leads
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <label className="text-zinc-500">
                          Method
                          <select
                            value={settingsObj.autoContact?.method || 'api'}
                            onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), method: e.target.value } })}
                            className="mt-1 w-full px-2.5 py-1.5 rounded-md bg-white border border-zinc-300 text-zinc-900"
                          >
                            <option value="api">Seller API</option>
                            <option value="button">Button</option>
                          </select>
                        </label>
                        <label className="text-zinc-500">
                          Daily cap
                          <input type="number" min={1} max={10000} value={settingsObj.autoContact?.dailyLimit ?? 10} onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), dailyLimit: Number(e.target.value) } })} className="mt-1 w-full px-2.5 py-1.5 rounded-md bg-white border border-zinc-300 text-zinc-900 tabular-nums" />
                        </label>
                        <label className="text-zinc-500">
                          Weekly cap
                          <input type="number" min={1} max={50000} value={settingsObj.autoContact?.weeklyLimit ?? 50} onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), weeklyLimit: Number(e.target.value) } })} className="mt-1 w-full px-2.5 py-1.5 rounded-md bg-white border border-zinc-300 text-zinc-900 tabular-nums" />
                        </label>
                        <label className="text-zinc-500">
                          Delay (s)
                          <input type="number" min={0} max={3600} value={settingsObj.autoContact?.delaySeconds ?? 0} onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), delaySeconds: Number(e.target.value) } })} className="mt-1 w-full px-2.5 py-1.5 rounded-md bg-white border border-zinc-300 text-zinc-900 tabular-nums" />
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="py-6 grid sm:grid-cols-12 gap-4">
                    <div className="sm:col-span-4">
                      <div className="text-sm font-medium">Product keywords</div>
                      <div className="text-xs text-zinc-500 mt-0.5">One keyword per line, up to 1,000 rules.</div>
                    </div>
                    <div className="sm:col-span-8">
                      <textarea
                        rows={6}
                        value={(Array.isArray(settingsObj.keywords) ? settingsObj.keywords : [])
                          .map((k: any) => (typeof k === 'string' ? k : k?.keyword || ''))
                          .filter(Boolean)
                          .join('\n')}
                        onChange={(e) => {
                          const list = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 1000).map((keyword) => ({ keyword }));
                          updateSetting({ keywords: list });
                        }}
                        placeholder={'Hydraulic Pump\nSolar Inverter\nCNC Machine'}
                        className="w-full p-3 rounded-md bg-white border border-zinc-300 text-xs font-mono text-zinc-900"
                      />
                    </div>
                  </div>

                  <div className="py-6 grid sm:grid-cols-12 gap-4">
                    <div className="sm:col-span-4">
                      <div className="text-sm font-medium">Countries &amp; exclusions</div>
                      <div className="text-xs text-zinc-500 mt-0.5">Comma-separated lists.</div>
                    </div>
                    <div className="sm:col-span-8 grid sm:grid-cols-2 gap-3 text-xs">
                      <label className="text-zinc-500">
                        Allowed countries
                        <input
                          value={(Array.isArray(settingsObj.allowedCountries) ? settingsObj.allowedCountries : []).join(', ')}
                          onChange={(e) => updateSetting({ allowedCountries: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                          placeholder="India, UAE, USA, UK"
                          className="mt-1 w-full px-3 py-1.5 rounded-md bg-white border border-zinc-300 text-zinc-900"
                        />
                      </label>
                      <label className="text-zinc-500">
                        Excluded keywords
                        <input
                          value={(Array.isArray(settingsObj.excludedKeywords) ? settingsObj.excludedKeywords : []).join(', ')}
                          onChange={(e) => updateSetting({ excludedKeywords: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                          placeholder="sample, job, internship"
                          className="mt-1 w-full px-3 py-1.5 rounded-md bg-white border border-zinc-300 text-zinc-900"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'leads' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-500">Latest {leads.length} synced events</p>
                <button
                  onClick={handleExportLeadsCsv}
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
                      <th className="py-2.5 px-4 font-medium">Product</th>
                      <th className="py-2.5 px-4 font-medium">Country</th>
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
                        <td className="py-2.5 px-4 text-zinc-900">{l.product || l.lead_ref}</td>
                        <td className="py-2.5 px-4 text-zinc-500 text-xs">{l.country || '—'}</td>
                        <td className="py-2.5 px-4"><span className="text-xs font-mono text-zinc-700">{l.event_type}</span></td>
                        <td className="py-2.5 pl-4 pr-2 text-xs text-zinc-500">{l.result_reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'devices' && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-zinc-200">
                <div>
                  <h2 className="text-sm font-medium">Link a Chrome browser</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">Generate a one-time 6-character code (expires in 10 minutes) and paste it into the extension popup.</p>
                </div>
                <button
                  onClick={handleCreatePairingCode}
                  className="px-3.5 py-2 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Generate code
                </button>
              </div>

              {pairingCode && (
                <div className="py-6 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-zinc-500">One-time pairing code</div>
                    <div className="text-4xl font-mono font-semibold tracking-[0.22em] text-zinc-950 mt-1">{pairingCode.code}</div>
                  </div>
                  <div className="text-xs text-zinc-500">
                    Expires at {new Date(pairingCode.expiresAt).toLocaleTimeString()}
                  </div>
                </div>
              )}

              <div className="bg-white border-y border-zinc-200 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-zinc-200 text-[11px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="py-2.5 pr-4 pl-2 font-medium">Browser</th>
                      <th className="py-2.5 px-4 font-medium">Version</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 pl-4 pr-2 font-medium">Last seen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {devices.length === 0 ? (
                      <tr><td colSpan={4} className="py-10 text-center text-xs text-zinc-500">No browsers linked yet.</td></tr>
                    ) : devices.map((d) => (
                      <tr key={d.id}>
                        <td className="py-3 pr-4 pl-2 text-zinc-900">{d.device_label || 'Chrome'}</td>
                        <td className="py-3 px-4 text-xs font-mono text-zinc-500">{d.extension_version ? `v${d.extension_version}` : '—'}</td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center gap-1.5 text-xs text-zinc-700">
                            <span className={`w-1.5 h-1.5 rounded-full ${d.status === 'active' ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                            {d.status === 'active' ? 'Active' : 'Paused'}
                          </span>
                        </td>
                        <td className="py-3 pl-4 pr-2 text-xs text-zinc-500 tabular-nums">{new Date(d.last_seen_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
