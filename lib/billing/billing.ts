import { SYSTEM_PARAMETERS, VmState } from '../config/systemParameters.js';

export interface BillingVmMetadata {
  id: string;
  name: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  state: VmState;
}

export interface BillingEventRecord {
  id: string;
  vmId: string | null;
  tenantId: string | null;
  eventType: string;
  previousState: string | null;
  newState: string | null;
  occurredAt: string;
}

export interface RunningInterval {
  startedAt: string;
  endedAt: string;
  isActive: boolean;
  durationSeconds: number;
  durationHours: number;
  cpuCharge: number;
  ramCharge: number;
  totalCharge: number;
}

export interface VmBillSummary {
  vmId: string;
  vmName: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  currentState: VmState;
  runningSeconds: number;
  runningHours: number;
  cpuCharge: number;
  ramCharge: number;
  totalCharge: number;
  intervals: RunningInterval[];
}

export interface TenantBillSummary {
  tenantId: string;
  asOf: string;
  rates: {
    cpuPerVcpuHour: number;
    ramPerGbHour: number;
    currency: string;
    roundingPolicy: string;
  };
  totalRunningHours: number;
  cpuCharge: number;
  ramCharge: number;
  totalCharge: number;
  vms: VmBillSummary[];
}

const MS_PER_HOUR = 3_600_000;

function roundCurrency(value: number): number {
  const factor = 10 ** SYSTEM_PARAMETERS.BILLING.ROUNDING_DECIMALS;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Deterministic ordering when two events share the exact same millisecond timestamp.
 */
function eventOrderPriority(eventType: string): number {
  switch (eventType) {
    case 'VM_CREATED':
      return 0;
    case 'VM_STOPPED':
      return 1;
    case 'VM_MIGRATED':
      return 2;
    case 'VM_STARTED':
      return 3;
    case 'VM_RESTARTED':
      return 4;
    case 'VM_TERMINATED':
      return 5;
    default:
      return 9;
  }
}

/**
 * Authoritative event-based billing calculator.
 * - Derives Running intervals strictly from ordered vm_events (VM_CREATED, VM_STARTED,
 *   VM_RESTARTED, VM_STOPPED, VM_TERMINATED).
 * - Sums exact raw milliseconds across all intervals before converting to hours and rounding
 *   to 2 decimal places (INR paise), preventing cumulative rounding drift.
 * - Never bills Stopped or Terminated periods.
 * - Never double-bills when a Running VM is restarted in-place.
 * - Guarantees displayed totalCharge === roundCurrency(cpuCharge + ramCharge).
 */
export function calculateVmBill(
  vm: BillingVmMetadata,
  events: readonly BillingEventRecord[],
  asOf: Date = new Date()
): VmBillSummary {
  const vmEvents = events
    .filter((e) => e.vmId === vm.id)
    .sort((a, b) => {
      const diff = new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime();
      if (diff !== 0) return diff;
      const pDiff = eventOrderPriority(a.eventType) - eventOrderPriority(b.eventType);
      if (pDiff !== 0) return pDiff;
      return a.id.localeCompare(b.id);
    });

  const intervals: RunningInterval[] = [];
  let activeStartMs: number | null = null;
  let totalMs = 0;

  const pushInterval = (startMs: number, endMs: number, isActive: boolean) => {
    const safeEndMs = Math.max(startMs, endMs);
    const durationMs = safeEndMs - startMs;
    totalMs += durationMs;

    const durationSeconds = durationMs / 1000;
    const durationHours = durationMs / MS_PER_HOUR;
    const cpuCharge = roundCurrency(
      durationHours * vm.vcpu * SYSTEM_PARAMETERS.BILLING.CPU_RATE_PER_VCPU_HOUR
    );
    const ramCharge = roundCurrency(
      durationHours * vm.ramGb * SYSTEM_PARAMETERS.BILLING.RAM_RATE_PER_GB_HOUR
    );

    intervals.push({
      startedAt: new Date(startMs).toISOString(),
      endedAt: new Date(safeEndMs).toISOString(),
      isActive,
      durationSeconds: Number(durationSeconds.toFixed(2)),
      durationHours: Number(durationHours.toFixed(6)),
      cpuCharge,
      ramCharge,
      totalCharge: roundCurrency(cpuCharge + ramCharge),
    });
  };

  for (const ev of vmEvents) {
    const ts = new Date(ev.occurredAt).getTime();
    if (Number.isNaN(ts)) continue;

    const startsRunning =
      ev.eventType === 'VM_CREATED' ||
      ev.eventType === 'VM_STARTED' ||
      (ev.eventType === 'VM_RESTARTED' && ev.newState === 'Running');

    const stopsRunning =
      ev.eventType === 'VM_STOPPED' || ev.eventType === 'VM_TERMINATED';

    if (startsRunning) {
      if (activeStartMs === null) {
        activeStartMs = ts;
      }
    } else if (stopsRunning) {
      if (activeStartMs !== null) {
        pushInterval(activeStartMs, ts, false);
        activeStartMs = null;
      }
    }
  }

  // If a Running interval is still open at `asOf`, meter up to `asOf`
  if (activeStartMs !== null) {
    pushInterval(activeStartMs, asOf.getTime(), true);
  }

  const totalHours = totalMs / MS_PER_HOUR;
  const cpuCharge = roundCurrency(
    totalHours * vm.vcpu * SYSTEM_PARAMETERS.BILLING.CPU_RATE_PER_VCPU_HOUR
  );
  const ramCharge = roundCurrency(
    totalHours * vm.ramGb * SYSTEM_PARAMETERS.BILLING.RAM_RATE_PER_GB_HOUR
  );

  return {
    vmId: vm.id,
    vmName: vm.name,
    tenantId: vm.tenantId,
    vcpu: vm.vcpu,
    ramGb: vm.ramGb,
    currentState: vm.state,
    runningSeconds: Number((totalMs / 1000).toFixed(2)),
    runningHours: Number(totalHours.toFixed(6)),
    cpuCharge,
    ramCharge,
    totalCharge: roundCurrency(cpuCharge + ramCharge),
    intervals,
  };
}

export function calculateTenantBill(
  tenantId: string,
  vms: readonly BillingVmMetadata[],
  events: readonly BillingEventRecord[],
  asOf: Date = new Date()
): TenantBillSummary {
  const tenantVms = vms.filter((v) => v.tenantId === tenantId);
  const vmBills = tenantVms.map((vm) => calculateVmBill(vm, events, asOf));

  const totalHours = vmBills.reduce((sum, b) => sum + b.runningHours, 0);
  const cpuCharge = roundCurrency(vmBills.reduce((sum, b) => sum + b.cpuCharge, 0));
  const ramCharge = roundCurrency(vmBills.reduce((sum, b) => sum + b.ramCharge, 0));
  const totalCharge = roundCurrency(cpuCharge + ramCharge);

  return {
    tenantId,
    asOf: asOf.toISOString(),
    rates: {
      cpuPerVcpuHour: SYSTEM_PARAMETERS.BILLING.CPU_RATE_PER_VCPU_HOUR,
      ramPerGbHour: SYSTEM_PARAMETERS.BILLING.RAM_RATE_PER_GB_HOUR,
      currency: SYSTEM_PARAMETERS.BILLING.CURRENCY_CODE,
      roundingPolicy:
        'Exact millisecond Running durations are summed per VM, billed at ₹3/vCPU-hr + ₹0.50/GB-hr, and rounded to 2 decimal places (INR paise).',
    },
    totalRunningHours: Number(totalHours.toFixed(6)),
    cpuCharge,
    ramCharge,
    totalCharge,
    vms: vmBills,
  };
}
