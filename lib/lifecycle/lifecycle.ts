import { AllocationPolicy, VmState } from '../config/systemParameters.js';
import {
  HostRecord,
  VmRecord,
  computeHostUtilizations,
  selectHostForVm,
} from '../allocation/allocator.js';

export type LifecycleAction = 'start' | 'stop' | 'restart' | 'terminate';

export interface LifecycleCheckResult {
  allowed: boolean;
  nextState?: VmState;
  targetHostId?: string;
  autoMigrated?: boolean;
  reason?: string;
}

/**
 * Evaluates whether a lifecycle action (start, stop, restart, terminate) is valid
 * and checks host capacity (with automatic migration fallback on restart/start if
 * the VM's assigned host is full).
 */
export function evaluateLifecycleTransition(
  vm: VmRecord,
  action: LifecycleAction,
  hosts: readonly HostRecord[],
  vms: readonly VmRecord[],
  policy: AllocationPolicy
): LifecycleCheckResult {
  if (vm.state === 'Terminated') {
    return {
      allowed: false,
      reason: `Cannot ${action} a Terminated virtual machine.`,
    };
  }

  if (action === 'stop') {
    if (vm.state !== 'Running') {
      return {
        allowed: false,
        reason: `Cannot stop VM in ${vm.state} state. Only Running VMs can be stopped.`,
      };
    }
    return {
      allowed: true,
      nextState: 'Stopped',
      targetHostId: vm.hostId,
      autoMigrated: false,
    };
  }

  if (action === 'terminate') {
    return {
      allowed: true,
      nextState: 'Terminated',
      targetHostId: vm.hostId,
      autoMigrated: false,
    };
  }

  if (action === 'start' && vm.state === 'Running') {
    return {
      allowed: false,
      reason: 'Virtual machine is already Running.',
    };
  }

  if (action === 'restart' && vm.state === 'Running') {
    return {
      allowed: true,
      nextState: 'Running',
      targetHostId: vm.hostId,
      autoMigrated: false,
    };
  }

  // Stopped -> Running (start or restart)
  const utilizations = computeHostUtilizations(hosts, vms);
  const currentHost = utilizations.find((h) => h.id === vm.hostId);

  if (
    currentHost &&
    currentHost.status === 'Online' &&
    currentHost.freeCpu >= vm.vcpu &&
    currentHost.freeRamGb >= vm.ramGb
  ) {
    return {
      allowed: true,
      nextState: 'Running',
      targetHostId: currentHost.id,
      autoMigrated: false,
    };
  }

  // Existing host is full or offline: attempt automatic migration
  const fallback = selectHostForVm(
    hosts,
    vms,
    {
      name: vm.name,
      tenantId: vm.tenantId,
      vcpu: vm.vcpu,
      ramGb: vm.ramGb,
      osImage: vm.osImage,
    },
    policy,
    vm.hostId
  );

  if (fallback.accepted && fallback.selectedHost) {
    return {
      allowed: true,
      nextState: 'Running',
      targetHostId: fallback.selectedHost.id,
      autoMigrated: true,
    };
  }

  return {
    allowed: false,
    reason: `Cannot ${action} VM: existing host ${vm.hostId} lacks ${vm.vcpu} vCPU / ${vm.ramGb} GB RAM and no other host has sufficient capacity.`,
  };
}

export interface MigrationCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Validates administrator-controlled live migration of a Running VM.
 */
export function evaluateLiveMigration(
  vm: VmRecord,
  targetHostId: string,
  hosts: readonly HostRecord[],
  vms: readonly VmRecord[]
): MigrationCheckResult {
  if (vm.state !== 'Running') {
    return {
      allowed: false,
      reason: `Only Running VMs can be live migrated. Current state: ${vm.state}.`,
    };
  }

  if (vm.hostId === targetHostId) {
    return {
      allowed: false,
      reason: `VM is already running on host ${targetHostId}.`,
    };
  }

  const utilizations = computeHostUtilizations(hosts, vms);
  const target = utilizations.find((h) => h.id === targetHostId);

  if (!target) {
    return {
      allowed: false,
      reason: `Target host ${targetHostId} does not exist.`,
    };
  }

  if (target.status !== 'Online') {
    return {
      allowed: false,
      reason: `Target host ${target.name} is ${target.status}, not Online.`,
    };
  }

  if (target.freeRamGb < vm.ramGb) {
    return {
      allowed: false,
      reason: `Migration failed: host ${target.name} only has ${target.freeRamGb} GB free RAM (needs ${vm.ramGb} GB).`,
    };
  }

  if (target.freeCpu < vm.vcpu) {
    return {
      allowed: false,
      reason: `Migration failed: host ${target.name} only has ${target.freeCpu} free vCPU (needs ${vm.vcpu} vCPU).`,
    };
  }

  return { allowed: true };
}
