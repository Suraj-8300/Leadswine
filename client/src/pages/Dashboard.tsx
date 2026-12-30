import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LogOut, Download, RefreshCw, KeyRound, Copy, Check } from 'lucide-react';
import { supabase, callFn } from '../lib/supabase';

export default function Dashboard({ session }: { session: Session }) {
  const [bootstrap, setBootstrap] = useState<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [pairingCode, setPairingCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [boot, dRes] = await Promise.all([
        callFn('auth-bootstrap', { body: {} }),
        supabase.from('devices').select('*').order('enrolled_at', { ascending: false }),
      ]);
      setBootstrap(boot);
      setDevices(dRes.data ?? []);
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
    setCopied(false);
    try {
      const data = await callFn('pairing-code', { body: { action: 'create' } });
      setPairingCode({ code: data.code, expiresAt: data.expiresAt });
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleCopyCode = async () => {
    if (!pairingCode) return;
    await navigator.clipboard.writeText(pairingCode.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDisconnect = async (deviceId: string) => {
    setError('');
    setNotice('');
    try {
      await callFn('device-enroll', { body: { action: 'self_revoke', deviceId } });
      setNotice('Browser disconnected. You can now use LeadsWine on another device.');
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="min-h-screen bg-[#fcfcfb] text-zinc-950 flex flex-col">
      {/* Top bar — exact same container width & height as Landing */}
      <header className="border-b border-zinc-200/80 bg-[#fcfcfb]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="w-7 h-7 rounded-md bg-zinc-950 text-white text-xs font-semibold flex items-center justify-center tracking-tight">
              lw
            </span>
            <span className="font-semibold text-[15px] tracking-tight">LeadsWine</span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="text-xs text-zinc-500 truncate max-w-[200px] hidden sm:inline">
              {session.user.email}
            </span>
            <button
              onClick={loadAll}
              className="p-2 rounded-md text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition shrink-0"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="px-3 py-1.5 rounded-md border border-zinc-300 hover:border-zinc-400 text-xs font-medium text-zinc-800 inline-flex items-center gap-1.5 transition shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-14">
        {/* Hero heading */}
        <section className="max-w-2xl space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em]">
            <span className={`w-1.5 h-1.5 rounded-full ${ent?.allowed ? 'bg-emerald-600' : 'bg-zinc-400'}`} />
            <span className={ent?.allowed ? 'text-emerald-800' : 'text-zinc-500'}>
              {ent?.allowed
                ? `Free access · ${ent.deviceCount}/${ent.maxDevices} browser active`
                : ent?.reason || 'Access paused'}
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.03em] leading-[1.1] text-zinc-950">
            Your LeadsWine account
          </h1>
          <p className="text-[15px] leading-relaxed text-zinc-600">
            All filters, rules, and lead history live inside Chrome. Download the extension below and click <strong>Continue with Google</strong> inside the popup to get started.
          </p>
        </section>

        {(notice || error) && (
          <div className="space-y-2">
            {notice && (
              <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200/80 px-4 py-3 rounded-md">
                {notice}
              </div>
            )}
            {error && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-4 py-3 rounded-md">
                {error}
              </div>
            )}
          </div>
        )}

        {/* Section 1: Download — matches Landing 12-col editorial rhythm */}
        <section className="pt-10 border-t border-zinc-200 grid md:grid-cols-12 gap-6 md:gap-10 items-start">
          <div className="md:col-span-4 space-y-1">
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">Extension download</h2>
            <p className="text-xs text-zinc-500 leading-relaxed">
              Current release <span className="font-mono text-zinc-700">v1.5.0</span> for Chrome 120+.
            </p>
          </div>
          <div className="md:col-span-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <p className="text-sm text-zinc-600 leading-relaxed max-w-md">
              Unzip the package, open <code className="text-xs bg-zinc-100 px-1.5 py-0.5 rounded text-zinc-800">chrome://extensions</code>, enable Developer mode, and click <strong>Load unpacked</strong>.
            </p>
            <button
              onClick={handleDownload}
              className="px-4 py-2.5 rounded-md bg-emerald-900 hover:bg-emerald-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition shrink-0 whitespace-nowrap"
            >
              <Download className="w-4 h-4" /> Download v1.5.0
            </button>
          </div>
        </section>

        {/* Section 2: Pairing code */}
        <section className="pt-10 border-t border-zinc-200 grid md:grid-cols-12 gap-6 md:gap-10 items-start">
          <div className="md:col-span-4 space-y-1">
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">Sign in on another device</h2>
            <p className="text-xs text-zinc-500 leading-relaxed">
              Optional 6-character code valid for 10 minutes.
            </p>
          </div>
          <div className="md:col-span-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <p className="text-sm text-zinc-600 leading-relaxed max-w-md">
                Use a one-time code if you want to link another browser without signing into Google on it.
              </p>
              <button
                onClick={handleCreatePairingCode}
                className="px-4 py-2 rounded-md border border-zinc-300 hover:border-zinc-400 text-zinc-900 text-sm font-medium inline-flex items-center justify-center gap-2 transition shrink-0 whitespace-nowrap"
              >
                <KeyRound className="w-4 h-4 text-zinc-500" /> Generate code
              </button>
            </div>

            {pairingCode && (
              <div className="pt-4 border-t border-zinc-200/80 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="text-2xl sm:text-3xl font-mono font-semibold tracking-[0.22em] text-zinc-950">
                    {pairingCode.code}
                  </span>
                  <button
                    onClick={handleCopyCode}
                    className="p-2 rounded-md border border-zinc-200 hover:bg-zinc-100 text-zinc-600 transition"
                    title="Copy code"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <span className="text-xs text-zinc-500 tabular-nums">
                  Expires at {new Date(pairingCode.expiresAt).toLocaleTimeString()}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Section 3: Linked browsers */}
        <section className="pt-10 border-t border-zinc-200 grid md:grid-cols-12 gap-6 md:gap-10 items-start">
          <div className="md:col-span-4 space-y-1">
            <h2 className="text-base font-semibold tracking-tight text-zinc-950">Linked browsers</h2>
            <p className="text-xs text-zinc-500 leading-relaxed">
              {ent ? `${ent.deviceCount} of ${ent.maxDevices} active slot(s) in use.` : 'Manage where LeadsWine is active.'}
            </p>
          </div>
          <div className="md:col-span-8">
            {devices.length === 0 ? (
              <p className="text-sm text-zinc-500">No browsers linked yet. Sign in inside the extension to connect this computer.</p>
            ) : (
              <div className="divide-y divide-zinc-200 border-t border-zinc-200 md:border-t-0">
                {devices.map((d) => {
                  const isActive = d.status === 'active';
                  return (
                    <div
                      key={d.id}
                      className="py-4 first:pt-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium text-zinc-950">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                          <span className="truncate">{d.device_label || 'Chrome'}</span>
                          {d.extension_version && (
                            <span className="text-xs font-mono font-normal text-zinc-400">v{d.extension_version}</span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5 pl-3.5 tabular-nums">
                          Last active {new Date(d.last_seen_at).toLocaleString()}
                        </div>
                      </div>
                      <div className="pl-3.5 sm:pl-0 shrink-0">
                        {isActive ? (
                          <button
                            onClick={() => handleDisconnect(d.id)}
                            className="text-xs text-zinc-600 hover:text-zinc-950 font-medium underline underline-offset-4 decoration-zinc-300 hover:decoration-zinc-950 transition"
                          >
                            Disconnect
                          </button>
                        ) : (
                          <span className="text-xs text-zinc-400">Disconnected</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 py-8 mt-auto">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <span>LeadsWine</span>
          <span>© {new Date().getFullYear()}</span>
        </div>
      </footer>
    </div>
  );
}
