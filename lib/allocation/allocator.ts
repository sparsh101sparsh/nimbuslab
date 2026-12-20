import {
  AllocationPolicy,
  HostStatus,
  SYSTEM_PARAMETERS,
  VmState,
  isValidOsImage,
} from '../config/systemParameters.js';

export interface HostRecord {
  id: string;
  name: string;
  physicalCpu: number;
  virtualCpuCapacity: number;
  physicalRamGb: number;
  status: HostStatus;
  sortOrder: number;
}

export interface VmRecord {
  id: string;
  name: string;
  tenantId: string;
  hostId: string;
  vcpu: number;
  ramGb: number;
  osImage: string;
  state: VmState;
}

export interface HostUtilization extends HostRecord {
  usedCpu: number;
  freeCpu: number;
  usedRamGb: number;
  freeRamGb: number;
  allocatedVmCount: number;
  runningVmCount: number;
  stoppedVmCount: number;
  cpuUtilizationPct: number;
  ramUtilizationPct: number;
  overallUtilizationPct: number;
}

export interface AllocationRequest {
  name: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  osImage: string;
}

export interface AllocationResult {
  accepted: boolean;
  selectedHost?: HostUtilization;
  policy: AllocationPolicy;
  explanation: string;
  reason?: string;
}

/**
 * Computes live resource usage and free capacity for each physical host
 * strictly from persistent VM records and their current states.
 * Only Running VMs consume CPU and RAM; Stopped and Terminated VMs do not.
 */
export function computeHostUtilizations(
  hosts: readonly HostRecord[],
  vms: readonly VmRecord[]
): HostUtilization[] {
  const sorted = [...hosts].sort((a, b) => a.sortOrder - b.sortOrder);

  return sorted.map((host) => {
    const hostVms = vms.filter((vm) => vm.hostId === host.id && vm.state !== 'Terminated');
    const runningVms = hostVms.filter((vm) => vm.state === 'Running');
    const stoppedVms = hostVms.filter((vm) => vm.state === 'Stopped');

    const usedCpu = runningVms.reduce((sum, vm) => sum + vm.vcpu, 0);
    const usedRamGb = runningVms.reduce((sum, vm) => sum + vm.ramGb, 0);
    const freeCpu = Math.max(0, host.virtualCpuCapacity - usedCpu);
    const freeRamGb = Math.max(0, host.physicalRamGb - usedRamGb);

    const cpuUtilizationPct =
      host.virtualCpuCapacity > 0
        ? Number(((usedCpu / host.virtualCpuCapacity) * 100).toFixed(1))
        : 0;
    const ramUtilizationPct =
      host.physicalRamGb > 0
        ? Number(((usedRamGb / host.physicalRamGb) * 100).toFixed(1))
        : 0;
    const overallUtilizationPct = Number(((cpuUtilizationPct + ramUtilizationPct) / 2).toFixed(1));

    return {
      ...host,
      usedCpu,
      freeCpu,
      usedRamGb,
      freeRamGb,
      allocatedVmCount: hostVms.length,
      runningVmCount: runningVms.length,
      stoppedVmCount: stoppedVms.length,
      cpuUtilizationPct,
      ramUtilizationPct,
      overallUtilizationPct,
    };
  });
}

/**
 * Validates VM creation inputs against official system parameters.
 */
export function validateAllocationRequest(req: AllocationRequest): string | null {
  if (!req.name || req.name.trim().length < 2 || req.name.trim().length > 64) {
    return 'VM name must be between 2 and 64 characters.';
  }
  if (!req.tenantId || req.tenantId.trim().length === 0) {
    return 'Tenant ID is required.';
  }
  if (!Number.isInteger(req.vcpu) || req.vcpu < SYSTEM_PARAMETERS.VM_LIMITS.MIN_VCPU) {
    return `vCPU must be an integer of at least ${SYSTEM_PARAMETERS.VM_LIMITS.MIN_VCPU}.`;
  }
  if (req.vcpu > SYSTEM_PARAMETERS.VM_LIMITS.MAX_VCPU) {
    return `Requested ${req.vcpu} vCPU exceeds single-host virtual CPU limit (${SYSTEM_PARAMETERS.VM_LIMITS.MAX_VCPU} vCPU).`;
  }
  if (!Number.isInteger(req.ramGb) || req.ramGb < SYSTEM_PARAMETERS.VM_LIMITS.MIN_RAM_GB) {
    return `RAM must be an integer of at least ${SYSTEM_PARAMETERS.VM_LIMITS.MIN_RAM_GB} GB.`;
  }
  if (req.ramGb > SYSTEM_PARAMETERS.VM_LIMITS.MAX_RAM_GB) {
    return `Requested ${req.ramGb} GB RAM exceeds single-host physical RAM limit (${SYSTEM_PARAMETERS.VM_LIMITS.MAX_RAM_GB} GB).`;
  }
  if (!isValidOsImage(req.osImage)) {
    return `Unsupported OS image "${req.osImage}".`;
  }
  return null;
}

/**
 * Allocates a VM onto an eligible physical host using Best-Fit or First-Fit.
 * - Enforces CPU capacity (including 1.5x overcommit: 24 vCPU/host).
 * - Enforces strict physical RAM capacity (no RAM overcommit: 32 GB/host).
 */
export function selectHostForVm(
  hosts: readonly HostRecord[],
  vms: readonly VmRecord[],
  request: AllocationRequest,
  policy: AllocationPolicy = SYSTEM_PARAMETERS.DEFAULT_ALLOCATION_POLICY,
  excludeHostId?: string
): AllocationResult {
  const validationError = validateAllocationRequest(request);
  if (validationError) {
    return {
      accepted: false,
      policy,
      explanation: validationError,
      reason: validationError,
    };
  }

  const utilizations = computeHostUtilizations(hosts, vms).filter(
    (h) => h.status === 'Online' && h.id !== excludeHostId
  );

  if (utilizations.length === 0) {
    const reason = 'No online physical hosts are available.';
    return { accepted: false, policy, explanation: reason, reason };
  }

  const cpuFitHosts = utilizations.filter((h) => h.freeCpu >= request.vcpu);
  const ramFitHosts = utilizations.filter((h) => h.freeRamGb >= request.ramGb);
  const eligible = utilizations.filter(
    (h) => h.freeCpu >= request.vcpu && h.freeRamGb >= request.ramGb
  );

  if (eligible.length === 0) {
    let reason: string;
    if (ramFitHosts.length === 0) {
      reason = `No host has ${request.ramGb} GB free RAM.`;
    } else if (cpuFitHosts.length === 0) {
      reason = `No host has ${request.vcpu} free vCPU.`;
    } else {
      reason = `No single host has both ${request.vcpu} free vCPU and ${request.ramGb} GB free RAM.`;
    }
    return { accepted: false, policy, explanation: reason, reason };
  }

  let selected: HostUtilization;
  if (policy === 'First-Fit') {
    selected = eligible[0];
    return {
      accepted: true,
      selectedHost: selected,
      policy,
      explanation: `First-Fit selected ${selected.name} (${selected.id}) as the first eligible host with ${selected.freeCpu} free vCPU and ${selected.freeRamGb} GB free RAM.`,
    };
  }

  // Best-Fit: choose the host leaving the least normalized remaining CPU + RAM capacity
  selected = eligible.reduce((best, candidate) => {
    const bestScore =
      (best.freeCpu - request.vcpu) / best.virtualCpuCapacity +
      (best.freeRamGb - request.ramGb) / best.physicalRamGb;
    const candidateScore =
      (candidate.freeCpu - request.vcpu) / candidate.virtualCpuCapacity +
      (candidate.freeRamGb - request.ramGb) / candidate.physicalRamGb;
    return candidateScore < bestScore ? candidate : best;
  });

  return {
    accepted: true,
    selectedHost: selected,
    policy,
    explanation: `Best-Fit selected ${selected.name} (${selected.id}) leaving ${selected.freeCpu - request.vcpu} vCPU and ${selected.freeRamGb - request.ramGb} GB RAM remaining.`,
  };
}
