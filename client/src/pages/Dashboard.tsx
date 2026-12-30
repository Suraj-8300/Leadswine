import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LogOut, Download, RefreshCw, KeyRound } from 'lucide-react';
import { supabase, callFn } from '../lib/supabase';

export default function Dashboard({ session }: { session: Session }) {
  const [bootstrap, setBootstrap] = useState<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [pairingCode, setPairingCode] = useState<{ code: string; expiresAt: string } | null>(null);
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
    try {
      const data = await callFn('pairing-code', { body: { action: 'create' } });
      setPairingCode({ code: data.code, expiresAt: data.expiresAt });
    } catch (e: any) {
      setError(e.message);
    }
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
    <div className="min-h-screen bg-[#fcfcfb] text-zinc-950">
      <header className="border-b border-zinc-200/80">
        <div className="max-w-3xl mx-auto px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded bg-zinc-950 text-white text-[11px] font-semibold flex items-center justify-center">lw</span>
            <span className="font-semibold text-sm tracking-tight">LeadsWine</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-500 hidden sm:inline">{session.user.email}</span>
            <button onClick={loadAll} className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="px-2.5 py-1.5 rounded-md text-xs text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-12 space-y-10">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium">
            <span className={`w-1.5 h-1.5 rounded-full ${ent?.allowed ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
            <span className={ent?.allowed ? 'text-emerald-800' : 'text-zinc-500'}>
              {ent?.allowed ? 'Account ready · 1 active browser at a time' : ent?.reason || 'Access paused'}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Download &amp; manage your browser</h1>
          <p className="text-sm text-zinc-500">
            All filters, rules, and lead history live inside Chrome. Sign in directly with Google inside the extension — or use a 6-digit code when signing in on another device.
          </p>
        </div>

        {notice && <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-3.5 py-2.5 rounded-md">{notice}</div>}
        {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-3.5 py-2.5 rounded-md">{error}</div>}

        <div className="divide-y divide-zinc-200 border-y border-zinc-200">
          <div className="py-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-medium">LeadsWine for Chrome (v1.5.0)</div>
              <div className="text-xs text-zinc-500">
                Unzip it, open <code className="text-zinc-700">chrome://extensions</code>, enable Developer mode, and select Load unpacked.
              </div>
            </div>
            <button
              onClick={handleDownload}
              className="px-4 py-2 rounded-md bg-emerald-900 hover:bg-emerald-800 text-white text-xs font-medium inline-flex items-center gap-1.5 transition shrink-0"
            >
              <Download className="w-3.5 h-3.5" /> Download v1.5.0
            </button>
          </div>

          <div className="py-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-medium">Sign in on another device</div>
                <div className="text-xs text-zinc-500">
                  Optional 6-character one-time code (valid for 10 minutes) if you prefer not to sign in with Google on that browser.
                </div>
              </div>
              <button
                onClick={handleCreatePairingCode}
                className="px-3.5 py-2 rounded-md border border-zinc-300 hover:border-zinc-400 text-zinc-800 text-xs font-medium inline-flex items-center gap-1.5 transition shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" /> Generate code
              </button>
            </div>

            {pairingCode && (
              <div className="pt-2 flex flex-wrap items-baseline justify-between gap-3">
                <span className="text-3xl font-mono font-semibold tracking-[0.25em] text-zinc-950">
                  {pairingCode.code}
                </span>
                <span className="text-xs text-zinc-500">
                  Expires at {new Date(pairingCode.expiresAt).toLocaleTimeString()}
                </span>
              </div>
            )}
          </div>
        </div>

        <section className="space-y-3">
          <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Linked browsers {ent ? `(${ent.deviceCount} / ${ent.maxDevices})` : ''}
          </h2>

          <div className="border-y border-zinc-200 divide-y divide-zinc-100">
            {devices.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">No browsers linked yet.</div>
            ) : (
              devices.map((d) => {
                const isActive = d.status === 'active';
                return (
                  <div key={d.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                      <span className="text-zinc-900 truncate">{d.device_label || 'Chrome'}</span>
                      {d.extension_version && (
                        <span className="text-xs font-mono text-zinc-400">v{d.extension_version}</span>
                      )}
                      <span className="text-xs text-zinc-400 hidden sm:inline tabular-nums">
                        · {new Date(d.last_seen_at).toLocaleString()}
                      </span>
                    </div>
                    {isActive ? (
                      <button
                        onClick={() => handleDisconnect(d.id)}
                        className="text-xs text-zinc-500 hover:text-zinc-950 font-medium shrink-0 transition"
                      >
                        Disconnect
                      </button>
                    ) : (
                      <span className="text-xs text-zinc-400 shrink-0">Disconnected</span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
