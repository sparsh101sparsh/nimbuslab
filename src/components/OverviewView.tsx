import {
  Activity,
  Cpu,
  HardDrive,
  IndianRupee,
  Play,
  Server,
  Square,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  HostUtilizationDto,
  TenantBillDto,
  VirtualMachineDto,
  VmEventDto,
} from '@/types/nimbus';

interface OverviewViewProps {
  hosts: HostUtilizationDto[];
  vms: VirtualMachineDto[];
  events: VmEventDto[];
  totalBillingInr: number;
  bills: TenantBillDto[];
  allocationPolicy: string;
}

function toHeatLevel(pct: number): 0 | 1 | 2 | 3 | 4 {
  if (pct <= 0) return 0;
  if (pct < 25) return 1;
  if (pct < 50) return 2;
  if (pct < 75) return 3;
  return 4;
}

export function OverviewView({
  hosts,
  vms,
  events,
  totalBillingInr,
  allocationPolicy,
}: OverviewViewProps) {
  const activeVms = vms.filter((v) => v.state !== 'Terminated');
  const runningVms = vms.filter((v) => v.state === 'Running');
  const stoppedVms = vms.filter((v) => v.state === 'Stopped');

  const totalVcpuCap = hosts.reduce((s, h) => s + h.virtualCpuCapacity, 0);
  const usedVcpu = hosts.reduce((s, h) => s + h.usedCpu, 0);
  const cpuPct = totalVcpuCap > 0 ? Math.round((usedVcpu / totalVcpuCap) * 1000) / 10 : 0;

  const totalRamCap = hosts.reduce((s, h) => s + h.physicalRamGb, 0);
  const usedRam = hosts.reduce((s, h) => s + h.usedRamGb, 0);
  const ramPct = totalRamCap > 0 ? Math.round((usedRam / totalRamCap) * 1000) / 10 : 0;

  const chartData = hosts.map((h) => ({
    name: h.name.replace('nimbus-', ''),
    'CPU %': h.cpuUtilizationPct,
    'RAM %': h.ramUtilizationPct,
  }));

  const cards = [
    {
      label: 'Physical Hosts',
      value: `${hosts.filter((h) => h.status === 'Online').length} / ${hosts.length}`,
      sub: `Policy: ${allocationPolicy}`,
      icon: Server,
    },
    {
      label: 'Active VMs',
      value: String(activeVms.length),
      sub: `${vms.filter((v) => v.state === 'Terminated').length} terminated`,
      icon: Activity,
    },
    {
      label: 'Running / Stopped',
      value: `${runningVms.length} / ${stoppedVms.length}`,
      sub: 'Stopped VMs release CPU & RAM',
      icon: runningVms.length > 0 ? Play : Square,
    },
    {
      label: 'Cluster CPU',
      value: `${cpuPct}%`,
      sub: `${usedVcpu} / ${totalVcpuCap} vCPU (1.5x overcommit)`,
      icon: Cpu,
    },
    {
      label: 'Cluster RAM',
      value: `${ramPct}%`,
      sub: `${usedRam} / ${totalRamCap} GB (strict cap)`,
      icon: HardDrive,
    },
    {
      label: 'Simulated Billing',
      value: `₹${totalBillingInr.toFixed(2)}`,
      sub: 'Event-based Running intervals',
      icon: IndianRupee,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="nimbus-card p-5 flex items-start justify-between">
              <div>
                <p className="micro-label">{card.label}</p>
                <p className="mt-2 text-2xl font-mono font-bold text-white">{card.value}</p>
                <p className="mt-1 text-xs text-[#666]">{card.sub}</p>
              </div>
              <div className="p-2.5 rounded-md bg-[#050505] border border-white/5 text-[#d48a56]">
                <Icon className="h-4 w-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Host Density Grid (matches sparsh.is-a.dev copper calendar grid) */}
      <div className="nimbus-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="micro-label text-[#d48a56]">resource density matrix</p>
            <p className="text-xs text-[#666] mt-0.5">
              Each cell represents 1 vCPU slot (24/node) or 2 GB RAM block (16/node)
            </p>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#555]">
            <span>idle</span>
            {[0, 1, 2, 3, 4].map((lvl) => (
              <div key={lvl} className="heat-cell" data-level={lvl} />
            ))}
            <span>full</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {hosts.map((host) => {
            const vcpuBlocks = Array.from({ length: host.virtualCpuCapacity }, (_, i) =>
              i < host.usedCpu ? toHeatLevel(host.cpuUtilizationPct) : 0
            );
            const ramSlots = Math.ceil(host.physicalRamGb / 2);
            const usedRamSlots = Math.ceil(host.usedRamGb / 2);
            const ramBlocks = Array.from({ length: ramSlots }, (_, i) =>
              i < usedRamSlots ? toHeatLevel(host.ramUtilizationPct) : 0
            );

            return (
              <div
                key={host.id}
                className="rounded-md border border-white/5 bg-[#050505]/70 p-4 space-y-3"
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-white font-bold">{host.name}</span>
                  <span className="text-[#d48a56]">{host.overallUtilizationPct}%</span>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[10px] font-mono text-[#555] w-10">vCPU</span>
                    <div className="flex flex-wrap gap-[3px] flex-1">
                      {vcpuBlocks.map((lvl, idx) => (
                        <div
                          key={idx}
                          className="heat-cell"
                          data-level={lvl}
                          title={`${host.name} · vCPU slot ${idx + 1}/${host.virtualCpuCapacity} (${idx < host.usedCpu ? 'Allocated' : 'Free'})`}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[10px] font-mono text-[#555] w-10">RAM</span>
                    <div className="flex flex-wrap gap-[3px] flex-1">
                      {ramBlocks.map((lvl, idx) => (
                        <div
                          key={idx}
                          className="heat-cell"
                          data-level={lvl}
                          title={`${host.name} · RAM block ${(idx + 1) * 2} GB / ${host.physicalRamGb} GB (${idx < usedRamSlots ? 'Allocated' : 'Free'})`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 nimbus-card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-white">Host CPU &amp; RAM Utilization</h2>
            <p className="text-xs text-[#666]">Live percentage per physical node</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="name" stroke="#888" fontSize={12} />
                <YAxis stroke="#888" fontSize={12} domain={[0, 100]} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f0f0f',
                    borderColor: 'rgba(255,255,255,0.1)',
                    borderRadius: '8px',
                    color: '#fff',
                  }}
                />
                <Bar dataKey="CPU %" fill="#d48a56" radius={[2, 2, 0, 0]} />
                <Bar dataKey="RAM %" fill="rgba(212, 138, 86, 0.45)" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-2 nimbus-card p-5">
          <h2 className="text-sm font-semibold text-white mb-1">Recent Activity</h2>
          <p className="text-xs text-[#666] mb-4">Latest persisted lifecycle &amp; policy events</p>
          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {events.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="rounded-md border border-white/5 bg-[#050505] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[#d48a56]">{ev.event_type}</span>
                  <span className="font-mono text-[11px] text-[#555]">
                    {new Date(ev.occurred_at).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-[#ccc] mt-1">
                  {ev.virtual_machines?.name ? `VM: ${ev.virtual_machines.name}` : 'System'}
                  {ev.destination_host_id ? ` · Host: ${ev.destination_host_id}` : ''}
                </p>
              </div>
            ))}
            {events.length === 0 && (
              <p className="text-xs text-[#666] py-8 text-center">No events recorded yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
