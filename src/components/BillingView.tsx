import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight, IndianRupee } from 'lucide-react';
import type { TenantBillDto } from '@/types/nimbus';

interface BillingViewProps {
  bills: TenantBillDto[];
}

export function BillingView({ bills }: BillingViewProps) {
  const [selectedTenantId, setSelectedTenantId] = useState<string>(bills[0]?.tenantId || '');
  const [expandedVmId, setExpandedVmId] = useState<string | null>(null);

  const activeBill = bills.find((b) => b.tenantId === selectedTenantId) || bills[0];

  if (!activeBill) {
    return (
      <div className="nimbus-card p-8 text-center text-sm text-[#888]">
        No billing records available for your account.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="nimbus-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="micro-label">Event-Based Metering &amp; Billing</p>
          <p className="text-xs text-[#888] mt-1">
            Official rates: <span className="font-mono text-white">₹3.00 / vCPU-hr</span> ·{' '}
            <span className="font-mono text-white">₹0.50 / GB-hr RAM</span> · Calculated strictly
            over <span className="text-[#d48a56]">Running</span> intervals.
          </p>
        </div>

        {bills.length > 1 && (
          <select
            value={activeBill.tenantId}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setExpandedVmId(null);
            }}
            className="rounded-lg border border-white/10 bg-[#050505] px-3 py-2 text-sm text-white focus:border-[#d48a56] focus:outline-none"
          >
            {bills.map((b) => (
              <option key={b.tenantId} value={b.tenantId}>
                {b.tenant?.name || b.tenantId} (₹{b.totalCharge.toFixed(2)})
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="nimbus-card p-5">
          <p className="micro-label">CPU Usage Charges</p>
          <p className="mt-2 text-2xl font-mono font-semibold text-white">
            ₹{activeBill.cpuCharge.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-[#666]">₹3.00 per vCPU-hour</p>
        </div>
        <div className="nimbus-card p-5">
          <p className="micro-label">RAM Usage Charges</p>
          <p className="mt-2 text-2xl font-mono font-semibold text-white">
            ₹{activeBill.ramCharge.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-[#666]">₹0.50 per GB-hour</p>
        </div>
        <div className="nimbus-card p-5 border-[#d48a56]/30">
          <p className="micro-label text-[#d48a56]">Total Tenant Bill</p>
          <p className="mt-2 text-2xl font-mono font-semibold text-[#d48a56] flex items-center gap-1">
            <IndianRupee className="h-5 w-5" />
            {activeBill.totalCharge.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-[#888]">
            {activeBill.totalRunningHours.toFixed(4)} total VM running hours
          </p>
        </div>
      </div>

      <div className="nimbus-card overflow-hidden">
        <div className="px-5 py-4 border-b border-white/5 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">
            VM-Wise Breakdown — {activeBill.tenant?.name}
          </h3>
          <span className="text-[11px] font-mono text-[#666]">
            As of {new Date(activeBill.asOf).toLocaleTimeString()}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#050505] text-[#888] uppercase tracking-wider font-mono">
              <tr>
                <th className="px-4 py-3">VM</th>
                <th className="px-4 py-3">Spec</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">Running Hours</th>
                <th className="px-4 py-3">CPU (₹)</th>
                <th className="px-4 py-3">RAM (₹)</th>
                <th className="px-4 py-3 text-right">Total (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {activeBill.vms.map((vm) => {
                const isExpanded = expandedVmId === vm.vmId;
                return (
                  <Fragment key={vm.vmId}>
                    <tr
                      onClick={() => setExpandedVmId(isExpanded ? null : vm.vmId)}
                      className="hover:bg-white/[0.02] cursor-pointer"
                    >
                      <td className="px-4 py-3 font-medium text-white flex items-center gap-2">
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5 text-[#d48a56]" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-[#666]" />
                        )}
                        {vm.vmName}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#ccc]">
                        {vm.vcpu} vCPU · {vm.ramGb} GB
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                            vm.currentState === 'Running'
                              ? 'bg-[#d48a56]/15 text-[#d48a56] border-[#d48a56]/35'
                              : vm.currentState === 'Stopped'
                                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                : 'bg-white/5 text-[#666] border-white/10'
                          }`}
                        >
                          {vm.currentState}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[#ccc]">
                        {vm.runningHours.toFixed(4)} h
                      </td>
                      <td className="px-4 py-3 font-mono text-[#ccc]">₹{vm.cpuCharge.toFixed(2)}</td>
                      <td className="px-4 py-3 font-mono text-[#ccc]">₹{vm.ramCharge.toFixed(2)}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#d48a56]">
                        ₹{vm.totalCharge.toFixed(2)}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-[#050505]/70">
                        <td colSpan={7} className="px-8 py-3">
                          <p className="micro-label mb-2">
                            Running Intervals ({vm.intervals.length})
                          </p>
                          <div className="space-y-1.5">
                            {vm.intervals.map((iv, idx) => (
                              <div
                                key={`${vm.vmId}-iv-${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#888] border border-white/5 rounded px-3 py-1.5"
                              >
                                <span>
                                  {new Date(iv.startedAt).toLocaleString()} →{' '}
                                  {iv.isActive
                                    ? 'Now (Active)'
                                    : new Date(iv.endedAt).toLocaleString()}
                                </span>
                                <span className="text-[#ccc]">
                                  {iv.durationSeconds}s ({iv.durationHours.toFixed(4)}h) · CPU ₹
                                  {iv.cpuCharge.toFixed(2)} + RAM ₹{iv.ramCharge.toFixed(2)} = ₹
                                  {iv.totalCharge.toFixed(2)}
                                </span>
                              </div>
                            ))}
                            {vm.intervals.length === 0 && (
                              <p className="text-[11px] text-[#666]">
                                No Running intervals recorded for this VM.
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {activeBill.vms.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#666]">
                    No VM usage recorded for this tenant yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 border-t border-white/5 text-[11px] text-[#666]">
          Rounding policy: {activeBill.rates.roundingPolicy}
        </div>
      </div>
    </div>
  );
}
