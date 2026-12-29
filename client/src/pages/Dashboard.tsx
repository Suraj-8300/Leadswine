import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { QRCodeSVG } from 'qrcode.react';
import { LogOut, Download, RefreshCw, KeyRound, CreditCard, Sliders, BarChart3, Laptop, CheckCircle2 } from 'lucide-react';
import { supabase, callFn, UPI_VPA, UPI_PAYEE_NAME, BASE_PRICE_INR } from '../lib/supabase';

type Tab = 'overview' | 'filters' | 'leads' | 'devices' | 'billing';

export default function Dashboard({ session }: { session: Session }) {
  const [tab, setTab] = useState<Tab>('overview');
  const [bootstrap, setBootstrap] = useState<any>(null);
  const [metrics, setMetrics] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [starterPlan, setStarterPlan] = useState<{ price_inr: number; extra_device_price_inr: number; duration_days: number }>({
    price_inr: BASE_PRICE_INR,
    extra_device_price_inr: 500,
    duration_days: 30,
  });
  const [settingsText, setSettingsText] = useState('');
  const [settingsObj, setSettingsObj] = useState<any>({});
  const [showRawJson, setShowRawJson] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(1);
  const [pairingCode, setPairingCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [activeOrder, setActiveOrder] = useState<any>(null);
  const [extraDevices, setExtraDevices] = useState(0);
  const [utrInput, setUtrInput] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const boot = await callFn('auth-bootstrap', { body: {} });
      setBootstrap(boot);

      const [mRes, lRes, dRes, oRes, pRes] = await Promise.all([
        supabase.from('daily_metrics').select('*').order('metric_date', { ascending: false }).limit(30),
        supabase.from('lead_events').select('*').order('occurred_at', { ascending: false }).limit(100),
        supabase.from('devices').select('*').order('enrolled_at', { ascending: false }),
        supabase.from('payment_orders').select('*').order('created_at', { ascending: false }).limit(20),
        supabase.from('plans').select('price_inr, extra_device_price_inr, duration_days').eq('id', 'starter_1d').maybeSingle(),
      ]);
      setMetrics(mRes.data ?? []);
      setLeads(lRes.data ?? []);
      setDevices(dRes.data ?? []);
      setOrders(oRes.data ?? []);
      if (pRes.data) setStarterPlan(pRes.data);

      if (boot.entitlement?.allowed || boot.entitlement?.state === 'pending_approval') {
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_orders', filter: `customer_id=eq.${session.user.id}` }, () => void loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions', filter: `customer_id=eq.${session.user.id}` }, () => void loadAll())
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
  const sub = ent?.subscription;

  const handleDownload = async () => {
    setError('');
    try {
      const data = await callFn('download-extension');
      window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      setNotice(`Downloading LeadsWine v${data.version} (link expires in 5 min)`);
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
      setNotice(`Filters saved (v${res.version}). Your extension will sync automatically.`);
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
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leadswine-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateOrder = async () => {
    setError('');
    setNotice('');
    try {
      const res = await callFn('payment-order', {
        body: { action: 'create', planId: 'starter_1d', extraDevices, months: 1 },
      });
      setActiveOrder(res.order);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleSubmitUtr = async () => {
    if (!activeOrder) return;
    setError('');
    setNotice('');
    try {
      await callFn('payment-order', {
        body: { action: 'submit_utr', orderId: activeOrder.id, utrNumber: utrInput },
      });
      setNotice('UTR submitted! Admin will verify and activate your subscription shortly.');
      setUtrInput('');
      setActiveOrder(null);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const upiUri = activeOrder
    ? `upi://pay?pa=${encodeURIComponent(UPI_VPA)}&pn=${encodeURIComponent(UPI_PAYEE_NAME)}&am=${Number(activeOrder.amount_inr).toFixed(2)}&cu=INR&tn=${encodeURIComponent(activeOrder.order_code)}`
    : '';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/50">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-sm">lw</div>
            <div>
              <div className="font-bold leading-none">LeadsWine Client</div>
              <div className="text-xs text-slate-400">{session.user.email}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={loadAll} className="p-2 rounded-lg border border-slate-700 hover:bg-slate-800" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-6 space-y-6">
        <nav className="flex flex-wrap gap-2">
          {[
            { id: 'overview', label: 'Overview', icon: BarChart3 },
            { id: 'filters', label: 'Extension Filters', icon: Sliders },
            { id: 'leads', label: 'Lead Activity', icon: CheckCircle2 },
            { id: 'devices', label: 'Devices & Pairing', icon: Laptop },
            { id: 'billing', label: 'Subscription & UPI Pay', icon: CreditCard },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id as Tab)}
              className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 border transition ${
                tab === id
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </nav>

        {notice && <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">{notice}</div>}
        {error && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">{error}</div>}

        {tab === 'overview' && (
          <div className="space-y-6">
            <div className={`p-5 rounded-2xl border flex flex-wrap items-center justify-between gap-4 ${
              ent?.allowed ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-amber-500/10 border-amber-500/30'
            }`}>
              <div>
                <div className="text-xs uppercase tracking-wider font-semibold opacity-80">
                  {ent?.allowed ? 'Subscription Active' : (ent?.state || 'loading').replace(/_/g, ' ')}
                </div>
                <div className="text-xl font-bold mt-1">
                  {ent?.allowed
                    ? `${sub?.remaining_days ?? 0} days remaining · ${ent.deviceCount}/${ent.maxDevices} device(s)`
                    : ent?.reason || 'Subscribe via UPI to unlock your extension.'}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleDownload}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold flex items-center gap-2"
                >
                  <Download className="w-4 h-4" /> Download Extension
                </button>
                {!ent?.allowed && (
                  <button
                    onClick={() => setTab('billing')}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold"
                  >
                    Pay ₹{starterPlan.price_inr} via UPI
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              {[
                { label: 'Captured (30d)', value: totals.captured },
                { label: 'Matched', value: totals.matched },
                { label: 'Rejected', value: totals.rejected },
                { label: 'Contacted ✓', value: totals.success },
                { label: 'Failed', value: totals.failed },
              ].map((card) => (
                <div key={card.label} className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-2xl font-bold">{card.value}</div>
                  <div className="text-xs text-slate-400 mt-1">{card.label}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'filters' && (
          <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-lg">Remote Extension Filters</h2>
                <p className="text-xs text-slate-400">Synced with your Chrome extension · Version v{settingsVersion}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowRawJson((v) => !v)}
                  className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium"
                >
                  {showRawJson ? 'Visual Editor' : 'Advanced JSON'}
                </button>
                <button
                  onClick={() => handleSaveSettings()}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold"
                >
                  Save &amp; Sync
                </button>
              </div>
            </div>

            {showRawJson ? (
              <textarea
                value={settingsText}
                onChange={(e) => setSettingsText(e.target.value)}
                rows={18}
                className="w-full p-4 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs text-slate-200"
                placeholder='{"enabled": true, "keywords": [], "allowedCountries": []}'
              />
            ) : (
              <div className="grid md:grid-cols-2 gap-4 text-sm">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="font-semibold text-blue-300">Monitoring &amp; Polling</div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsObj.enabled !== false}
                      onChange={(e) => updateSetting({ enabled: e.target.checked })}
                    />
                    Extension Monitoring Enabled
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsObj.polling?.enabled !== false}
                      onChange={(e) => updateSetting({ polling: { ...(settingsObj.polling || {}), enabled: e.target.checked } })}
                    />
                    Direct Lead Polling Enabled
                  </label>
                  <label className="block text-xs text-slate-400">
                    Polling Interval (seconds, 6–300):
                    <input
                      type="number"
                      min={6}
                      max={300}
                      value={settingsObj.polling?.intervalSeconds ?? 8}
                      onChange={(e) => updateSetting({ polling: { ...(settingsObj.polling || {}), intervalSeconds: Number(e.target.value) } })}
                      className="mt-1 w-full px-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                    />
                  </label>
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="font-semibold text-blue-300">Auto-Contact Rules</div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsObj.autoContact?.enabled === true}
                      onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), enabled: e.target.checked } })}
                    />
                    Auto-Contact Matching Leads
                  </label>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-400">
                    <label>
                      Method:
                      <select
                        value={settingsObj.autoContact?.method || 'api'}
                        onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), method: e.target.value } })}
                        className="mt-1 w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                      >
                        <option value="api">Seller API</option>
                        <option value="button">Contact Button</option>
                      </select>
                    </label>
                    <label>
                      Daily Limit:
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={settingsObj.autoContact?.dailyLimit ?? 10}
                        onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), dailyLimit: Number(e.target.value) } })}
                        className="mt-1 w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                      />
                    </label>
                    <label>
                      Weekly Limit:
                      <input
                        type="number"
                        min={1}
                        max={50000}
                        value={settingsObj.autoContact?.weeklyLimit ?? 50}
                        onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), weeklyLimit: Number(e.target.value) } })}
                        className="mt-1 w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                      />
                    </label>
                    <label>
                      Delay (sec):
                      <input
                        type="number"
                        min={0}
                        max={3600}
                        value={settingsObj.autoContact?.delaySeconds ?? 0}
                        onChange={(e) => updateSetting({ autoContact: { ...(settingsObj.autoContact || {}), delaySeconds: Number(e.target.value) } })}
                        className="mt-1 w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 md:col-span-2">
                  <div className="font-semibold text-blue-300">Product Keywords (one per line, up to 1,000)</div>
                  <textarea
                    rows={5}
                    value={(Array.isArray(settingsObj.keywords) ? settingsObj.keywords : [])
                      .map((k: any) => (typeof k === 'string' ? k : k?.keyword || ''))
                      .filter(Boolean)
                      .join('\n')}
                    onChange={(e) => {
                      const list = e.target.value
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 1000)
                        .map((keyword) => ({ keyword }));
                      updateSetting({ keywords: list });
                    }}
                    placeholder="e.g.&#10;Hydraulic Pump&#10;Solar Inverter&#10;CNC Machine"
                    className="w-full p-3 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  />
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="font-semibold text-blue-300">Allowed Countries (comma-separated)</div>
                  <input
                    value={(Array.isArray(settingsObj.allowedCountries) ? settingsObj.allowedCountries : []).join(', ')}
                    onChange={(e) => updateSetting({ allowedCountries: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                    placeholder="India, UAE, USA, UK"
                    className="w-full px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  />
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="font-semibold text-blue-300">Excluded Keywords (comma-separated)</div>
                  <input
                    value={(Array.isArray(settingsObj.excludedKeywords) ? settingsObj.excludedKeywords : []).join(', ')}
                    onChange={(e) => updateSetting({ excludedKeywords: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                    placeholder="sample, job, internship"
                    className="w-full px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'leads' && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <button
                onClick={handleExportLeadsCsv}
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
                    <th className="p-3">Product</th>
                    <th className="p-3">Country</th>
                    <th className="p-3">Event</th>
                    <th className="p-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {leads.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-500">No lead events synced yet.</td></tr>
                  ) : leads.map((l) => (
                    <tr key={l.id}>
                      <td className="p-3 text-xs text-slate-400 whitespace-nowrap">{new Date(l.occurred_at).toLocaleString()}</td>
                      <td className="p-3">{l.product || l.lead_ref}</td>
                      <td className="p-3 text-slate-400">{l.country || '-'}</td>
                      <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-800 text-xs">{l.event_type}</span></td>
                      <td className="p-3 text-xs text-slate-400">{l.result_reason || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'devices' && (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-bold">Connect Chrome Extension</h2>
                <p className="text-xs text-slate-400">Generate a 10-minute one-time pairing code (no static license keys!).</p>
              </div>
              <button
                onClick={handleCreatePairingCode}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold flex items-center gap-2"
              >
                <KeyRound className="w-4 h-4" /> Generate Pairing Code
              </button>
            </div>

            {pairingCode && (
              <div className="p-5 rounded-2xl bg-blue-500/10 border border-blue-500/30 text-center space-y-2">
                <div className="text-xs text-blue-300">Enter this code inside your LeadsWine Chrome extension popup</div>
                <div className="text-4xl font-mono font-extrabold tracking-[0.25em]">{pairingCode.code}</div>
                <div className="text-xs text-slate-400">Expires at {new Date(pairingCode.expiresAt).toLocaleTimeString()}</div>
              </div>
            )}

            <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/60 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="p-3">Device</th>
                    <th className="p-3">Version</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Last Seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {devices.length === 0 ? (
                    <tr><td colSpan={4} className="p-6 text-center text-slate-500">No devices enrolled yet.</td></tr>
                  ) : devices.map((d) => (
                    <tr key={d.id}>
                      <td className="p-3">{d.device_label || 'Chrome'}</td>
                      <td className="p-3 text-slate-400">{d.extension_version || '-'}</td>
                      <td className="p-3"><span className={`px-2 py-0.5 rounded text-xs ${d.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'}`}>{d.status}</span></td>
                      <td className="p-3 text-xs text-slate-400">{new Date(d.last_seen_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'billing' && (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
              <h2 className="font-bold text-lg">Zero-Fee UPI Subscription</h2>
              <p className="text-sm text-slate-400">Base plan: ₹{starterPlan.price_inr}/{starterPlan.duration_days} days (1 device). Add extra devices at +₹{starterPlan.extra_device_price_inr} each.</p>
              <label className="block text-sm">
                Extra Devices:
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={extraDevices}
                  onChange={(e) => setExtraDevices(Math.max(0, Number(e.target.value)))}
                  className="ml-3 w-20 px-2 py-1 rounded bg-slate-950 border border-slate-700"
                />
              </label>
              <div className="text-2xl font-bold">Total: ₹{starterPlan.price_inr + extraDevices * starterPlan.extra_device_price_inr} / {starterPlan.duration_days} days</div>
              <button
                onClick={handleCreateOrder}
                className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold"
              >
                Generate UPI Payment QR
              </button>

              {activeOrder && (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3 text-center">
                  <div className="inline-block p-3 rounded-xl bg-white">
                    <QRCodeSVG value={upiUri} size={180} />
                  </div>
                  <div className="text-sm font-mono">{UPI_VPA}</div>
                  <div className="text-xs text-slate-400">Order Note: <strong>{activeOrder.order_code}</strong> · Amount: <strong>₹{activeOrder.amount_inr}</strong></div>
                  <a href={upiUri} className="block py-2 rounded-lg bg-blue-600/20 text-blue-300 text-xs font-semibold">Open UPI App on Mobile</a>
                  <input
                    value={utrInput}
                    onChange={(e) => setUtrInput(e.target.value)}
                    placeholder="Enter 12-digit UTR / Ref Number"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm"
                  />
                  <button
                    onClick={handleSubmitUtr}
                    className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold"
                  >
                    Submit UTR for Verification
                  </button>
                </div>
              )}
            </div>

            <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              <h2 className="font-bold text-lg">Payment History</h2>
              {orders.length === 0 ? (
                <p className="text-sm text-slate-500">No payment orders yet.</p>
              ) : orders.map((o) => (
                <div key={o.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-mono font-semibold">{o.order_code} · ₹{o.amount_inr}</div>
                    <div className="text-slate-400">UTR: {o.utr_number || 'pending'}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-800 uppercase">{o.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
