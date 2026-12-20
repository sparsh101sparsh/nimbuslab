import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

export interface DemoAccount {
  label: string;
  role: 'admin' | 'tenant';
  tenantNote: string;
  email: string;
  password: string;
}

export const EVALUATOR_ACCOUNTS: readonly DemoAccount[] = [
  {
    label: 'Admin',
    role: 'admin',
    tenantNote: 'all hosts, tenants, migration & billing',
    email: 'admin@nimbuslab.local',
    password: 'NimbusAdmin@2026!',
  },
  {
    label: 'Tenant A',
    role: 'tenant',
    tenantNote: 'abes cse lab a · isolated scope',
    email: 'tenant-a@nimbuslab.local',
    password: 'NimbusLabA@2026!',
  },
  {
    label: 'Tenant B',
    role: 'tenant',
    tenantNote: 'abes ai/ml lab b · isolated scope',
    email: 'tenant-b@nimbuslab.local',
    password: 'NimbusLabB@2026!',
  },
];

interface TestCredentialsMenuProps {
  onSelectAccount?: (account: DemoAccount) => void;
  defaultOpen?: boolean;
}

/**
 * Minimal typographic test-credentials trigger & popover modeled directly on
 * https://sparsh.is-a.dev/ (.nav-links underline, .github-card surface,
 * .project-item hairline rows, and bare "↗ fill" copper micro-links).
 */
export function TestCredentialsMenu({
  onSelectAccount,
  defaultOpen = false,
}: TestCredentialsMenuProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  async function handleCopy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="relative font-mono text-[11px] font-normal leading-none uppercase tracking-[2px] text-white hover:text-[#d48a56] transition-colors flex items-center gap-1.5 whitespace-nowrap after:content-[''] after:absolute after:left-0 after:right-0 after:-bottom-[6px] after:h-[2px] after:bg-[#d48a56]"
      >
        <span className="prompt-glow text-[11px] leading-none">&gt;</span>
        <span>credentials</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Test Credentials"
          className="absolute right-0 mt-4 w-[310px] max-w-[calc(100vw-2rem)] rounded-[8px] border border-white/[0.06] bg-[#0f0f0f]/95 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-md z-50"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="font-mono text-[11px] font-bold tracking-[3px] text-[#d48a56] lowercase">
              test logins
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="font-mono text-[10px] tracking-[2px] text-[#555] hover:text-white lowercase transition-colors"
            >
              close ×
            </button>
          </div>
          <div className="rule mb-4" />

          <div className="divide-y divide-white/[0.05]">
            {EVALUATOR_ACCOUNTS.map((acct) => {
              const emailKey = `${acct.label}-email`;
              const passKey = `${acct.label}-pass`;
              return (
                <div key={acct.email} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="font-mono text-[13px] font-bold text-white flex items-baseline gap-2">
                      <span>{acct.label}</span>
                      <span className="text-[10px] font-normal tracking-[1.5px] text-[#555] lowercase">
                        {acct.role}
                      </span>
                    </div>
                    {onSelectAccount && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAccount(acct);
                          setOpen(false);
                        }}
                        className="font-mono text-[11px] tracking-[1px] text-[#d48a56] hover:text-white lowercase transition-colors"
                      >
                        ↗ fill
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-[#666] mt-0.5 leading-snug">
                    {acct.tenantNote}
                  </p>

                  <div className="mt-2 space-y-1 font-mono text-[11px]">
                    <button
                      type="button"
                      onClick={() => handleCopy(emailKey, acct.email)}
                      title="Click to copy email"
                      className="w-full flex items-center justify-between gap-2 text-left text-[#888] hover:text-[#fff] transition-colors group"
                    >
                      <span className="truncate">{acct.email}</span>
                      <span className="text-[#444] group-hover:text-[#d48a56] shrink-0">
                        {copiedKey === emailKey ? (
                          <Check className="h-3 w-3 text-[#d48a56]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopy(passKey, acct.password)}
                      title="Click to copy password"
                      className="w-full flex items-center justify-between gap-2 text-left text-[#666] hover:text-[#fff] transition-colors group"
                    >
                      <span className="truncate">{acct.password}</span>
                      <span className="text-[#444] group-hover:text-[#d48a56] shrink-0">
                        {copiedKey === passKey ? (
                          <Check className="h-3 w-3 text-[#d48a56]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
