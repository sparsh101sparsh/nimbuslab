import { FormEvent, useEffect, useState } from 'react';
import { Lock, Mail, AlertCircle, Loader2 } from 'lucide-react';
import { SYSTEM_PARAMETERS } from '@lib/config/systemParameters';
import { isSupabaseConfigured, supabase } from '@/lib/supabaseClient';
import { AmbientGrid } from '@/components/AmbientGrid';
import { TestCredentialsMenu, type DemoAccount } from '@/components/TestCredentialsMenu';

export function LoginView() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 220);
    return () => window.clearTimeout(id);
  }, []);

  function handleSelectDemo(account: DemoAccount) {
    setEmail(account.email);
    setPassword(account.password);
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setError(
        'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.'
      );
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authErr) {
        setError(authErr.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#050505] text-white relative overflow-hidden">
      <div id="site-curtain" className={ready ? 'loaded' : ''}>
        <div className="flex flex-col items-center gap-3.5 font-mono select-none">
          <div className="text-sm font-bold tracking-[4px] text-white flex items-center gap-2">
            <span className="prompt-glow">&gt;</span>
            <span>NIMBUSLAB</span>
          </div>
          <div className="curtain-track">
            <div className="curtain-bar" />
          </div>
        </div>
      </div>

      <AmbientGrid />

      <header className="nimbus-nav">
        <div className="flex items-center gap-2 font-mono text-xs font-bold tracking-[3px] text-white">
          <span className="prompt-glow">&gt;</span>
          <span>NIMBUSLAB</span>
        </div>
        <div className="flex items-center gap-5">
          <div className="hidden md:flex items-center gap-5 text-[11px] font-mono font-normal leading-none tracking-[2px] text-[#666] uppercase">
            <span>25VA302</span>
            <span>Problem 01</span>
            <span className="text-[#d48a56]">Mini-IaaS</span>
          </div>
          <TestCredentialsMenu onSelectAccount={handleSelectDemo} />
        </div>
      </header>

      <main className="relative z-10 min-h-screen max-w-6xl mx-auto px-6 md:px-12 pt-24 pb-16 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-14">
        <section className="max-w-lg space-y-5">
          <p className="font-mono text-xs font-bold tracking-[3px] text-[#d48a56] uppercase">
            &gt; cloud hackathon 2026
          </p>
          <h1 className="text-4xl sm:text-5xl font-mono font-extrabold tracking-[8px] text-white leading-tight">
            NIMBUS
            <br />
            LAB
          </h1>
          <p className="font-mono text-xs font-bold tracking-[2px] text-[#666] uppercase">
            mini-iaas console · multi-tenant pool
          </p>
          <div className="rule" />
          <p className="text-sm text-[#888] leading-relaxed max-w-md">
            Allocate virtual machines across {SYSTEM_PARAMETERS.PHYSICAL_HOST_COUNT} simulated
            physical nodes ({SYSTEM_PARAMETERS.VIRTUAL_CPU_PER_HOST} vCPU each at{' '}
            {SYSTEM_PARAMETERS.CPU_OVERCOMMIT_RATIO}x overcommit,{' '}
            {SYSTEM_PARAMETERS.PHYSICAL_RAM_GB_PER_HOST} GB strict RAM cap). Track lifecycle states,
            live migrate workloads, and compute event-based bills.
          </p>

          <div className="flex flex-wrap items-center gap-6 pt-2 font-mono text-[11px] tracking-[2px] uppercase">
            <div>
              <span className="text-[#555] block">Policy</span>
              <span className="text-white font-bold">
                {SYSTEM_PARAMETERS.DEFAULT_ALLOCATION_POLICY}
              </span>
            </div>
            <div>
              <span className="text-[#555] block">CPU Rate</span>
              <span className="text-[#d48a56] font-bold">
                ₹{SYSTEM_PARAMETERS.BILLING.CPU_RATE_PER_VCPU_HOUR}/vCPU-hr
              </span>
            </div>
            <div>
              <span className="text-[#555] block">RAM Rate</span>
              <span className="text-[#d48a56] font-bold">
                ₹{SYSTEM_PARAMETERS.BILLING.RAM_RATE_PER_GB_HOUR.toFixed(2)}/GB-hr
              </span>
            </div>
          </div>
        </section>

        <section className="w-full max-w-md nimbus-card p-8">
          <div className="mb-6">
            <p className="micro-label text-[#d48a56]">operator access</p>
            <h2 className="text-base font-mono font-bold tracking-[2px] text-white mt-1.5 uppercase">
              Sign In
            </h2>
          </div>

          {!isSupabaseConfigured && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#d48a56]/35 bg-[#d48a56]/10 p-3 text-xs text-amber-100 leading-relaxed">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-[#d48a56]" />
              <span>
                Supabase <code className="font-mono">.env</code> variables are not set yet. Add{' '}
                <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to connect authentication.
              </span>
            </div>
          )}

          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="micro-label block mb-1.5">Email</label>
              <div className="relative">
                <Mail className="h-4 w-4 text-[#555] absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@nimbuslab.local"
                  className="w-full rounded-md border border-white/10 bg-[#050505]/90 pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-[#444] focus:border-[#d48a56] focus:outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="micro-label block mb-1.5">Password</label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#555] absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-md border border-white/10 bg-[#050505]/90 pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-[#444] focus:border-[#d48a56] focus:outline-none transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-md bg-[#d48a56] hover:bg-[#e09a68] disabled:opacity-60 text-[#050505] font-mono font-bold py-2.5 text-xs uppercase tracking-[2px] transition"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {loading ? 'Authenticating...' : 'Enter Console →'}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-white/5 text-[11px] font-mono text-[#555] leading-relaxed">
            tenant isolation enforced via postgresql row level security
          </div>
        </section>
      </main>
    </div>
  );
}
