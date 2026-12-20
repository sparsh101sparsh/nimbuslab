import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  HardDrive,
  Loader2,
  Minimize2,
  Power,
  Server,
  Zap,
} from 'lucide-react';
import { SYSTEM_PARAMETERS } from '@lib/config/systemParameters';
import { nimbusApi } from '@/lib/api';
import type {
  ConsolidationResultDto,
  HostUtilizationDto,
  UserProfile,
  UtilizationSnapshotDto,
} from '@/types/nimbus';

interface HostsViewProps {
  profile: UserProfile;
  hosts: HostUtilizationDto[];
  snapshots: UtilizationSnapshotDto[];
  allocationPolicy: string;
  onRefresh: () => Promise<void>;
}

function heatLevel(pct: number): 0 | 1 | 2 | 3 | 4 {
  if (pct <= 0) return 0;
  if (pct < 25) return 1;
  if (pct < 50) return 2;
  if (pct < 75) return 3;
  return 4;
}

export function HostsView({
  profile,
  hosts,
  snapshots,
  allocationPolicy,
  onRefresh,
}: HostsViewProps) {
  const [consolidating, setConsolidating] = useState(false);
  const [powerBusyHost, setPowerBusyHost] = useState<string | null>(null);
  const [result, setResult] = useState<ConsolidationResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const poweredOffCount = hosts.filter((h) => h.status === 'Powered Off').length;
  const idleWattsSaved = poweredOffCount * SYSTEM_PARAMETERS.ENERGY.IDLE_WATTS_PER_HOST;

  // Group historical snapshots by host for the utilization heatmap over time
  const heatmapByHost = useMemo(() => {
    const map = new Map<string, UtilizationSnapshotDto[]>();
    for (const h of hosts) {
      map.set(h.id, []);
    }
    for (const snap of snapshots) {
      const arr = map.get(snap.host_id);
      if (arr) arr.push(snap);
    }
    return map;
  }, [hosts, snapshots]);

  async function handleConsolidate() {
    setError(null);
    setSuccess(null);
    setConsolidating(true);
    try {
      const res = await nimbusApi.consolidateHosts();
      setResult(res);
      setSuccess(
        `Consolidated cluster: ${res.active_hosts_before} -> ${res.active_hosts_after} active host(s), ${res.moved_vms.length} VM(s) migrated, ~${res.estimated_watts_saved} W saved (${res.estimated_kwh_per_day_saved} kWh/day).`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Host consolidation failed.');
    } finally {
      setConsolidating(false);
    }
  }

  async function handlePowerToggle(host: HostUtilizationDto) {
    setError(null);
    setSuccess(null);
    setPowerBusyHost(host.id);
    const nextStatus = host.status === 'Online' ? 'Powered Off' : 'Online';
    try {
      await nimbusApi.setHostPower(host.id, nextStatus);
      setSuccess(`${host.name} is now ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update host power state.');
    } finally {
      setPowerBusyHost(null);
    }
  }

  return (
    <div className="space-y-5">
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

      <div className="nimbus-card px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Physical Host Pool (4 Nodes)</h2>
          <p className="text-xs text-[#888] mt-0.5">
            {SYSTEM_PARAMETERS.PHYSICAL_CPU_PER_HOST} physical cores ·{' '}
            {SYSTEM_PARAMETERS.VIRTUAL_CPU_PER_HOST} vCPU (
            {SYSTEM_PARAMETERS.CPU_OVERCOMMIT_RATIO}x overcommit) ·{' '}
            {SYSTEM_PARAMETERS.PHYSICAL_RAM_GB_PER_HOST} GB RAM (no overcommit) · Active policy:{' '}
            <span className="text-[#d48a56] font-mono font-medium">{allocationPolicy}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#050505] px-3 py-1.5 font-mono text-[11px] text-[#ccc]">
            <Zap className="h-3.5 w-3.5 text-[#d48a56]" />
            <span>
              Energy Saved:{' '}
              <span className="text-[#d48a56] font-bold">{idleWattsSaved} W</span> (
              {((idleWattsSaved * 24) / 1000).toFixed(2)} kWh/d)
            </span>
          </div>

          {profile.role === 'admin' && (
            <button
              type="button"
              disabled={consolidating}
              onClick={handleConsolidate}
              className="inline-flex items-center gap-2 rounded-md bg-[#d48a56] hover:bg-[#e09a68] disabled:opacity-60 px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-[1.5px] text-[#050505] transition"
            >
              {consolidating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Minimize2 className="h-3.5 w-3.5" />
              )}
              {consolidating ? 'Consolidating...' : 'Consolidate Hosts'}
            </button>
          )}
        </div>
      </div>

      {result && result.moved_vms.length > 0 && (
        <div className="nimbus-card p-4 text-xs space-y-2">
          <p className="micro-label text-[#d48a56]">Last Consolidation Moves</p>
          <div className="flex flex-wrap gap-2">
            {result.moved_vms.map((m) => (
              <span
                key={m.vm_id}
                className="px-2.5 py-1 rounded border border-white/10 bg-[#050505] font-mono text-[#ccc]"
              >
                {m.vm_name}: {m.from_host} → <span className="text-[#d48a56]">{m.to_host}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {hosts.map((host) => {
          const isBusy = powerBusyHost === host.id;
          return (
            <div key={host.id} className="nimbus-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-lg bg-[#d48a56]/10 border border-[#d48a56]/25 text-[#d48a56]">
                    <Server className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-white">{host.name}</h3>
                      <span className="text-[11px] font-mono text-[#666]">({host.id})</span>
                    </div>
                    <p className="text-xs text-[#888]">
                      {host.allocatedVmCount} allocated VMs ({host.runningVmCount} running,{' '}
                      {host.stoppedVmCount} stopped)
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono border ${
                      host.status === 'Online'
                        ? 'bg-[#d48a56]/10 text-[#d48a56] border-[#d48a56]/30'
                        : 'bg-white/5 text-[#888] border-white/10'
                    }`}
                  >
                    {host.status}
                  </span>
                  {profile.role === 'admin' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handlePowerToggle(host)}
                      title={
                        host.status === 'Online'
                          ? 'Power off empty host'
                          : 'Power host back online'
                      }
                      className="p-1.5 rounded-md border border-white/10 bg-[#050505] text-[#ccc] hover:border-[#d48a56]/50 disabled:opacity-50 transition"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#d48a56]" />
                      ) : (
                        <Power className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs rounded-lg border border-white/5 bg-[#050505] p-3">
                <div>
                  <p className="text-[#666]">Physical CPU</p>
                  <p className="font-mono font-semibold text-white mt-0.5">
                    {host.physicalCpu} cores
                  </p>
                </div>
                <div>
                  <p className="text-[#666]">vCPU Capacity</p>
                  <p className="font-mono font-semibold text-[#d48a56] mt-0.5">
                    {host.virtualCpuCapacity} vCPU
                  </p>
                </div>
                <div>
                  <p className="text-[#666]">Overall Util</p>
                  <p className="font-mono font-semibold text-white mt-0.5">
                    {host.overallUtilizationPct}%
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="flex items-center gap-1.5 text-[#ccc]">
                      <Cpu className="h-3.5 w-3.5 text-[#d48a56]" />
                      vCPU: {host.usedCpu} used · {host.freeCpu} free / {host.virtualCpuCapacity}
                    </span>
                    <span className="font-mono text-[#d48a56]">{host.cpuUtilizationPct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-[2px] bg-[#050505] overflow-hidden border border-white/5">
                    <div
                      className="h-full bg-[#d48a56] transition-all duration-300"
                      style={{ width: `${Math.min(100, host.cpuUtilizationPct)}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="flex items-center gap-1.5 text-[#ccc]">
                      <HardDrive className="h-3.5 w-3.5 text-[#d48a56]/75" />
                      RAM: {host.usedRamGb} GB used · {host.freeRamGb} GB free /{' '}
                      {host.physicalRamGb} GB
                    </span>
                    <span className="font-mono text-[#ccc]">{host.ramUtilizationPct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-[2px] bg-[#050505] overflow-hidden border border-white/5">
                    <div
                      className="h-full bg-[#d48a56]/70 transition-all duration-300"
                      style={{ width: `${Math.min(100, host.ramUtilizationPct)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bonus 2: Utilization Heatmap Over Time */}
      <div className="nimbus-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="micro-label text-[#d48a56]">utilization heatmap over time</p>
            <p className="text-xs text-[#666] mt-0.5">
              Persisted cluster snapshots captured on each allocation, lifecycle change, migration,
              and consolidation
            </p>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#555]">
            <span>idle</span>
            {[0, 1, 2, 3, 4].map((lvl) => (
              <div key={lvl} className="heat-cell" data-level={lvl} />
            ))}
            <span>high</span>
          </div>
        </div>

        <div className="space-y-2.5 overflow-x-auto">
          {hosts.map((host) => {
            const list = (heatmapByHost.get(host.id) ?? []).slice(-32);
            return (
              <div key={`hm-${host.id}`} className="flex items-center gap-3 min-w-[360px]">
                <span className="w-32 shrink-0 font-mono text-xs text-[#ccc] truncate">
                  {host.name}
                </span>
                <div className="flex items-center gap-[3px] flex-1">
                  {list.map((snap) => (
                    <div
                      key={snap.id}
                      className="heat-cell"
                      data-level={heatLevel(Number(snap.overall_pct))}
                      title={`${host.name} · ${new Date(snap.recorded_at).toLocaleString()} · CPU ${snap.cpu_pct}% (${snap.used_vcpu} vCPU) · RAM ${snap.ram_pct}% (${snap.used_ram_gb} GB) · ${snap.host_status}`}
                    />
                  ))}
                  {list.length === 0 && (
                    <span className="text-[11px] text-[#555] font-mono">
                      Waiting for first snapshot...
                    </span>
                  )}
                </div>
                <span className="w-12 text-right font-mono text-[11px] text-[#666]">
                  {list.length} pts
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
