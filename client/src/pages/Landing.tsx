import { useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { ArrowRight, ArrowUpRight, Check } from 'lucide-react';
import { supabase } from '../lib/supabase';

export default function Landing({ session }: { session: Session | null }) {
  const navigate = useNavigate();

  const handleGoogleLogin = async () => {
    if (session) {
      navigate('/app');
      return;
    }
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/app` },
    });
  };

  return (
    <div className="min-h-screen bg-[#fcfcfb] text-zinc-950">
      {/* Top bar */}
      <header className="border-b border-zinc-200/80">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-md bg-zinc-950 text-white text-xs font-semibold flex items-center justify-center tracking-tight">
              lw
            </span>
            <span className="font-semibold text-[15px] tracking-tight">LeadsWine</span>
          </div>
          <nav className="flex items-center gap-6 text-sm">
            <a href="#workflow" className="text-zinc-500 hover:text-zinc-950 transition hidden sm:inline">
              How it works
            </a>
            <a href="#install" className="text-zinc-500 hover:text-zinc-950 transition hidden sm:inline">
              Install
            </a>
            <button
              onClick={handleGoogleLogin}
              className="px-3.5 py-1.5 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-medium transition inline-flex items-center gap-1.5"
            >
              {session ? 'Open workspace' : 'Sign in'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-5xl mx-auto px-6 pt-20 pb-16">
        <div className="max-w-2xl space-y-6">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-emerald-800">
            Chrome Extension · Free Access
          </p>
          <h1 className="text-4xl sm:text-[54px] font-semibold tracking-[-0.035em] leading-[1.05] text-zinc-950">
            Catch the right IndiaMART leads before anyone else does.
          </h1>
          <p className="text-[17px] leading-relaxed text-zinc-600 max-w-xl">
            LeadsWine runs completely inside Chrome — monitor your seller feed locally, match up to 1,000 product rules, and contact qualifying buyers automatically from the extension&apos;s own workspace.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              onClick={handleGoogleLogin}
              className="px-5 py-2.5 rounded-md bg-emerald-900 hover:bg-emerald-800 text-white text-sm font-medium transition inline-flex items-center gap-2"
            >
              {session ? 'Go to dashboard' : 'Continue with Google'}
              <ArrowRight className="w-4 h-4" />
            </button>
            <a
              href="#install"
              className="px-5 py-2.5 rounded-md border border-zinc-300 hover:border-zinc-400 text-zinc-800 text-sm font-medium transition inline-flex items-center gap-1.5"
            >
              Install guide
              <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500" />
            </a>
          </div>
        </div>

        {/* Hairline summary strip — no boxes */}
        <div className="mt-16 pt-8 border-t border-zinc-200 grid grid-cols-2 sm:grid-cols-4 gap-8">
          {[
            { value: '0 ms', label: 'Local capture latency' },
            { value: '1,000', label: 'Product keyword rules' },
            { value: '2 modes', label: 'Seller API & button click' },
            { value: 'Free', label: 'No subscription required' },
          ].map((item) => (
            <div key={item.label}>
              <div className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950">{item.value}</div>
              <div className="text-xs text-zinc-500 mt-1">{item.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Hairline-divided capability rows */}
      <section id="workflow" className="max-w-5xl mx-auto px-6 py-16 border-t border-zinc-200">
        <div className="grid md:grid-cols-12 gap-10">
          <div className="md:col-span-4">
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-950">Built for speed, not bloat.</h2>
            <p className="text-sm text-zinc-500 mt-2 leading-relaxed">
              Capture and matching stay inside Chrome so your lead response never waits on a remote server.
            </p>
          </div>
          <div className="md:col-span-8 divide-y divide-zinc-200 border-t border-zinc-200 md:border-t-0">
            {[
              {
                title: 'Rule-based filtering',
                desc: 'Filter by product keywords, minimum quantities, countries, exclusions, and buyer history — directly inside the extension.',
              },
              {
                title: 'Automated outreach with guardrails',
                desc: 'Contact matching leads via Seller API or Contact Now buttons with daily caps, weekly caps, and custom delays.',
              },
              {
                title: 'Live activity ledger',
                desc: 'Every captured, matched, rejected, and confirmed contact event syncs quietly in the background with one-click CSV export.',
              },
              {
                title: 'No license keys to juggle',
                desc: 'Sign in with Google and link your browser using a short-lived 6-character pairing code from your account page.',
              },
            ].map((row) => (
              <div key={row.title} className="py-5 first:pt-0 grid sm:grid-cols-12 gap-2">
                <div className="sm:col-span-5 text-sm font-medium text-zinc-950">{row.title}</div>
                <div className="sm:col-span-7 text-sm text-zinc-600 leading-relaxed">{row.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Install steps */}
      <section id="install" className="max-w-5xl mx-auto px-6 py-16 border-t border-zinc-200">
        <div className="grid md:grid-cols-12 gap-10">
          <div className="md:col-span-4">
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-950">Install in a minute.</h2>
            <p className="text-sm text-zinc-500 mt-2 leading-relaxed">
              No Chrome Web Store required — download the packaged build straight from your workspace.
            </p>
          </div>
          <ol className="md:col-span-8 space-y-5">
            {[
              ['Sign in with Google', 'Open your LeadsWine workspace to unlock the download link.'],
              ['Download & unzip', 'Save leadswine-v1.5.0.zip from your dashboard and extract it.'],
              ['Load in Chrome', 'Visit chrome://extensions, turn on Developer mode, and select Load unpacked.'],
              ['Pair your browser', 'Sign in with Google inside the extension popup — or generate a 6-character code under Link your browser.'],
            ].map(([title, desc], idx) => (
              <li key={title} className="flex items-start gap-4">
                <span className="w-6 h-6 rounded-full bg-zinc-100 border border-zinc-300 text-xs font-mono text-zinc-700 flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <div>
                  <div className="text-sm font-medium text-zinc-950">{title}</div>
                  <div className="text-sm text-zinc-600 mt-0.5">{desc}</div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Simple bottom CTA */}
      <section className="max-w-5xl mx-auto px-6 py-14 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-1">
          <div className="text-lg font-semibold tracking-tight">Ready to connect your seller account?</div>
          <div className="text-sm text-zinc-500 inline-flex items-center gap-4">
            <span className="inline-flex items-center gap-1"><Check className="w-3.5 h-3.5 text-emerald-700" /> Free to use</span>
            <span className="inline-flex items-center gap-1"><Check className="w-3.5 h-3.5 text-emerald-700" /> Chrome 120+</span>
          </div>
        </div>
        <button
          onClick={handleGoogleLogin}
          className="px-5 py-2.5 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-medium transition inline-flex items-center gap-2"
        >
          {session ? 'Open workspace' : 'Continue with Google'}
          <ArrowRight className="w-4 h-4" />
        </button>
      </section>

      <footer className="border-t border-zinc-200 py-8">
        <div className="max-w-5xl mx-auto px-6 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <span>LeadsWine</span>
          <span>© {new Date().getFullYear()}</span>
        </div>
      </footer>
    </div>
  );
}
