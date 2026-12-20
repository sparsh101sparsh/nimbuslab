import { useState } from 'react';
import { AlertCircle, CheckCircle2, Disc, Sliders } from 'lucide-react';
import { AllocationPolicy, SYSTEM_PARAMETERS } from '@lib/config/systemParameters';
import { nimbusApi } from '@/lib/api';
import type { UserProfile } from '@/types/nimbus';

interface SettingsViewProps {
  profile: UserProfile;
  allocationPolicy: AllocationPolicy;
  onRefresh: () => Promise<void>;
}

export function SettingsView({ profile, allocationPolicy, onRefresh }: SettingsViewProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handlePolicySwitch(next: AllocationPolicy) {
    if (next === allocationPolicy) return;
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await nimbusApi.updatePolicy(next);
      setSuccess(`Active placement algorithm switched to ${next}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update placement policy.');
    } finally {
      setSaving(false);
    }
  }

  const params = [
    ['Physical Hosts', String(SYSTEM_PARAMETERS.PHYSICAL_HOST_COUNT)],
    ['Physical CPU per Host', `${SYSTEM_PARAMETERS.PHYSICAL_CPU_PER_HOST} cores`],
    ['CPU Overcommit Ratio', `${SYSTEM_PARAMETERS.CPU_OVERCOMMIT_RATIO}x`],
    ['Virtual CPU Capacity / Host', `${SYSTEM_PARAMETERS.VIRTUAL_CPU_PER_HOST} vCPU`],
    ['Physical RAM per Host', `${SYSTEM_PARAMETERS.PHYSICAL_RAM_GB_PER_HOST} GB`],
    ['RAM Overcommit', SYSTEM_PARAMETERS.ALLOW_RAM_OVERCOMMIT ? 'Allowed' : 'NOT ALLOWED'],
    ['CPU Billing Rate', `₹${SYSTEM_PARAMETERS.BILLING.CPU_RATE_PER_VCPU_HOUR} / vCPU-hour`],
    ['RAM Billing Rate', `₹${SYSTEM_PARAMETERS.BILLING.RAM_RATE_PER_GB_HOUR.toFixed(2)} / GB-hour`],
    ['Idle Host Power Draw', `${SYSTEM_PARAMETERS.ENERGY.IDLE_WATTS_PER_HOST} W / node`],
  ];

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-start gap-2.5 rounded-lg border border-[#d48a56]/40 bg-[#d48a56]/10 p-3.5 text-sm text-amber-100">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-[#d48a56]" />
          <span>{success}</span>
        </div>
      )}

      <div className="nimbus-card p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Sliders className="h-4 w-4 text-[#d48a56]" />
          <h2 className="text-sm font-semibold text-white">VM Placement Policy</h2>
        </div>
        <p className="text-xs text-[#888]">
          Administrators can switch between Best-Fit (tightest host fit) and First-Fit
          (deterministic host order).
        </p>

        <div className="flex flex-wrap gap-3">
          {SYSTEM_PARAMETERS.SUPPORTED_ALLOCATION_POLICIES.map((pol) => {
            const active = pol === allocationPolicy;
            return (
              <button
                key={pol}
                disabled={saving || profile.role !== 'admin'}
                onClick={() => handlePolicySwitch(pol)}
                className={`px-4 py-2.5 rounded-lg text-xs font-mono font-semibold border transition ${
                  active
                    ? 'bg-[#d48a56]/15 border-[#d48a56] text-[#d48a56]'
                    : 'bg-[#050505] border-white/10 text-[#888] hover:text-white hover:border-white/25'
                } disabled:opacity-60`}
              >
                {pol} {active ? '(Active)' : ''}
              </button>
            );
          })}
        </div>
        {profile.role !== 'admin' && (
          <p className="text-[11px] text-[#666]">Only administrators can switch placement policy.</p>
        )}
      </div>

      <div className="nimbus-card p-6 space-y-4">
        <div>
          <p className="micro-label">Centralized System Parameters</p>
          <p className="text-xs text-[#666] mt-1 font-mono">lib/config/systemParameters.ts</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {params.map(([k, v]) => (
            <div key={k} className="rounded-lg border border-white/5 bg-[#050505] p-3.5">
              <p className="text-[11px] text-[#888]">{k}</p>
              <p className="mt-1 text-sm font-mono font-semibold text-white">{v}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="nimbus-card p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Disc className="h-4 w-4 text-[#d48a56]" />
          <h2 className="text-sm font-semibold text-white">OS Image Catalogue ({SYSTEM_PARAMETERS.OS_IMAGES.length})</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {SYSTEM_PARAMETERS.OS_IMAGES.map((img) => (
            <div
              key={img.id}
              className="rounded-lg border border-white/5 bg-[#050505] p-3.5 flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-medium text-white">{img.name}</p>
                <p className="text-[11px] font-mono text-[#666] mt-0.5">
                  {img.id} · {img.family} {img.version}
                </p>
              </div>
              <span className="text-[10px] font-mono text-[#d48a56] border border-[#d48a56]/25 bg-[#d48a56]/10 px-2 py-0.5 rounded whitespace-nowrap">
                min {img.minVcpu} vCPU / {img.minRamGb} GB
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
