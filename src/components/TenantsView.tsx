import { FormEvent, useState } from 'react';
import { Building2, Plus, AlertCircle, CheckCircle2 } from 'lucide-react';
import { nimbusApi } from '@/lib/api';
import type { TenantInfo, UserProfile, VirtualMachineDto } from '@/types/nimbus';

interface TenantsViewProps {
  profile: UserProfile;
  tenants: TenantInfo[];
  vms: VirtualMachineDto[];
  onRefresh: () => Promise<void>;
}

export function TenantsView({ profile, tenants, vms, onRefresh }: TenantsViewProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await nimbusApi.createTenant({
        name: name.trim(),
        slug: slug.trim() || undefined,
      });
      setSuccess(`Created tenant "${res.tenant.name}" (${res.tenant.slug}).`);
      setName('');
      setSlug('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tenant.');
    } finally {
      setSubmitting(false);
    }
  }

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

      {profile.role === 'admin' && (
        <form onSubmit={handleCreate} className="nimbus-card p-5 space-y-4">
          <p className="micro-label">Create New Tenant / Lab Group</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="CSE 2nd Year Lab"
              className="rounded-lg border border-white/10 bg-[#050505] px-3 py-2 text-sm text-white placeholder:text-[#555] focus:border-[#d48a56] focus:outline-none"
            />
            <input
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="cse-2nd-year (optional)"
              className="rounded-lg border border-white/10 bg-[#050505] px-3 py-2 text-sm font-mono text-white placeholder:text-[#555] focus:border-[#d48a56] focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#d48a56] hover:bg-[#e09a68] disabled:opacity-60 px-4 py-2 text-sm font-semibold text-[#050505] transition"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Creating...' : 'Add Tenant'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {tenants.map((tenant) => {
          const tenantVms = vms.filter((v) => v.tenant_id === tenant.id);
          const running = tenantVms.filter((v) => v.state === 'Running').length;
          return (
            <div key={tenant.id} className="nimbus-card p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-[#d48a56]/10 border border-[#d48a56]/25 text-[#d48a56]">
                    <Building2 className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">{tenant.name}</h3>
                    <p className="text-xs font-mono text-[#888]">{tenant.slug}</p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5 text-xs">
                <div>
                  <span className="text-[#666] block">Total VMs</span>
                  <span className="font-mono font-semibold text-white">{tenantVms.length}</span>
                </div>
                <div>
                  <span className="text-[#666] block">Running</span>
                  <span className="font-mono font-semibold text-[#d48a56]">{running}</span>
                </div>
              </div>
              <p className="text-[11px] font-mono text-[#555] truncate">ID: {tenant.id}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
