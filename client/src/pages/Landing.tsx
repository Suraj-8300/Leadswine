import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { ShieldCheck, Zap, BarChart3, Download, Filter, Smartphone, ArrowRight } from 'lucide-react';
import { supabase, BASE_PRICE_INR } from '../lib/supabase';

export default function Landing({ session }: { session: Session | null }) {
  const navigate = useNavigate();
  const [priceInr, setPriceInr] = useState(BASE_PRICE_INR);

  useEffect(() => {
    supabase
      .from('plans')
      .select('price_inr')
      .eq('id', 'starter_1d')
      .maybeSingle()
      .then(({ data }) => {
        if (data?.price_inr != null) setPriceInr(data.price_inr);
      });
  }, []);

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
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center font-bold text-white">lw</div>
          <div>
            <div className="font-bold tracking-tight text-lg leading-none">LeadsWine</div>
            <div className="text-[11px] text-slate-400">IndiaMART Lead Automation</div>
          </div>
        </div>
        <button
          onClick={handleGoogleLogin}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold transition flex items-center gap-2"
        >
          {session ? 'Open Dashboard' : 'Continue with Google'} <ArrowRight className="w-4 h-4" />
        </button>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-16 space-y-20">
        <section className="text-center max-w-3xl mx-auto space-y-6">
          <span className="inline-block px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-medium">
            No Chrome Web Store Needed · Instant Direct Download
          </span>
          <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight leading-tight">
            Capture IndiaMART Leads &amp; Contact Them <span className="text-blue-400">Automatically</span>
          </h1>
          <p className="text-slate-400 text-lg">
            Filter up to 1,000 products, enforce buyer quality rules, manage filters from your web dashboard, and track every captured, matched, and contacted lead in real time.
          </p>
          <div className="flex flex-wrap justify-center gap-4 pt-2">
            <button
              onClick={handleGoogleLogin}
              className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 font-semibold text-base flex items-center gap-2"
            >
              Start with Google <ArrowRight className="w-4 h-4" />
            </button>
            <a
              href="#pricing"
              className="px-6 py-3 rounded-xl border border-slate-700 hover:bg-slate-900 font-semibold text-base"
            >
              View Pricing (₹{priceInr}/mo)
            </a>
          </div>
        </section>

        <section className="grid md:grid-cols-3 gap-6">
          {[
            { icon: Zap, title: 'Instant Auto-Contact', desc: 'Contact matching IndiaMART buy leads via Seller API or Contact Now button with daily/weekly limits.' },
            { icon: Filter, title: 'Remote Filter Control', desc: 'Update up to 1,000 product keywords, countries, buyer quality rules, and schedules right from the website.' },
            { icon: BarChart3, title: 'Live Lead Analytics', desc: 'See captured, matched, rejected, and confirmed contacted counts across every day — synced from Chrome.' },
            { icon: ShieldCheck, title: 'Account-Bound Security', desc: 'No guessable license keys. Protected by Google login, verified Seller ID binding, and per-device enrollment.' },
            { icon: Smartphone, title: 'Zero-Fee UPI Payments', desc: 'Pay ₹1,000/month directly via GPay, PhonePe, or Paytm QR — zero payment gateway surcharge.' },
            { icon: Download, title: '60-Second Install', desc: 'Active subscribers download the latest extension zip directly from the dashboard and load it in Chrome.' },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <h3 className="font-semibold text-lg">{title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed">{desc}</p>
            </div>
          ))}
        </section>

        <section id="pricing" className="max-w-lg mx-auto p-8 rounded-3xl bg-gradient-to-b from-slate-900 to-slate-900/50 border border-blue-500/40 text-center space-y-5">
          <div className="text-xs uppercase tracking-widest text-blue-400 font-semibold">Starter SaaS Plan</div>
          <div className="text-5xl font-extrabold">
            ₹{priceInr}<span className="text-lg text-slate-400 font-normal"> / month</span>
          </div>
          <ul className="text-sm text-slate-300 space-y-2 text-left max-w-xs mx-auto">
            <li>• 1 enrolled Chrome device (add more anytime)</li>
            <li>• 1 verified IndiaMART Seller ID</li>
            <li>• 1,000 product keywords &amp; smart filters</li>
            <li>• Auto-contact (API &amp; Button modes)</li>
            <li>• Remote web dashboard &amp; analytics</li>
            <li>• Direct extension zip download &amp; updates</li>
          </ul>
          <button
            onClick={handleGoogleLogin}
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 font-semibold"
          >
            Sign In &amp; Subscribe via UPI
          </button>
        </section>

        <section className="max-w-3xl mx-auto p-6 rounded-2xl bg-slate-900/40 border border-slate-800 space-y-3">
          <h2 className="font-bold text-xl">How to Install (Without Chrome Web Store)</h2>
          <ol className="text-sm text-slate-300 space-y-2 list-decimal list-inside">
            <li>Sign in with Google and activate your subscription.</li>
            <li>Download the latest <code>leadswine.zip</code> from your dashboard &amp; unzip it.</li>
            <li>Open <code>chrome://extensions</code> in Chrome and turn on <strong>Developer mode</strong>.</li>
            <li>Click <strong>Load unpacked</strong> and select the unzipped folder.</li>
            <li>Open LeadsWine popup → Sign in with Google or paste your 6-digit Pairing Code.</li>
          </ol>
        </section>
      </main>

      <footer className="border-t border-slate-800/80 py-8 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} LeadsWine. All rights reserved.
      </footer>
    </div>
  );
}
