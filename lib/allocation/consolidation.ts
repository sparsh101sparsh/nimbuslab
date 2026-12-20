import { SYSTEM_PARAMETERS } from '../config/systemParameters.js';
import type { HostRecord, VmRecord } from '../allocation/allocator.js';

export interface ConsolidationMove {
  vmId: string;
  vmName: string;
  fromHostId: string;
  toHostId: string;
}

export interface ConsolidationPlan {
  moves: ConsolidationMove[];
  poweredOffHostIds: string[];
  activeHostsBefore: number;
  activeHostsAfter: number;
  estimatedWattsSaved: number;
  estimatedKwhPerDaySaved: number;
}

/**
 * Pure First-Fit Decreasing (FFD) bin-packing planner used for testing and
 * verifying the behavior of `rpc_consolidate_hosts`.
 */
export function planHostConsolidation(
  hosts: readonly HostRecord[],
  vms: readonly VmRecord[]
): ConsolidationPlan {
  const sortedHosts = [...hosts].sort((a, b) => a.sortOrder - b.sortOrder);
  const runningVms = vms
    .filter((v) => v.state === 'Running')
    .sort((a, b) => b.ramGb - a.ramGb || b.vcpu - a.vcpu || a.id.localeCompare(b.id));

  const activeHostsBefore = sortedHosts.filter((h) => h.status === 'Online').length;

  const usedCpu = new Map<string, number>();
  const usedRam = new Map<string, number>();
  for (const h of sortedHosts) {
    usedCpu.set(h.id, 0);
    usedRam.set(h.id, 0);
  }

  const moves: ConsolidationMove[] = [];
  for (const vm of runningVms) {
    const target = sortedHosts.find(
      (h) =>
        (usedCpu.get(h.id) ?? 0) + vm.vcpu <= h.virtualCpuCapacity &&
        (usedRam.get(h.id) ?? 0) + vm.ramGb <= h.physicalRamGb
    );
    if (!target) {
      throw new Error(`Unable to pack VM ${vm.name} (${vm.vcpu} vCPU, ${vm.ramGb} GB RAM).`);
    }
    usedCpu.set(target.id, (usedCpu.get(target.id) ?? 0) + vm.vcpu);
    usedRam.set(target.id, (usedRam.get(target.id) ?? 0) + vm.ramGb);
    if (target.id !== vm.hostId) {
      moves.push({
        vmId: vm.id,
        vmName: vm.name,
        fromHostId: vm.hostId,
        toHostId: target.id,
      });
    }
  }

  let activeHostsAfter = sortedHosts.filter((h) => (usedCpu.get(h.id) ?? 0) > 0).length;
  let poweredOffHostIds = sortedHosts
    .filter((h) => (usedCpu.get(h.id) ?? 0) === 0)
    .map((h) => h.id);

  // Keep host-1 online when cluster has zero running VMs
  if (activeHostsAfter === 0 && sortedHosts.length > 0) {
    activeHostsAfter = 1;
    poweredOffHostIds = sortedHosts.slice(1).map((h) => h.id);
  }

  const estimatedWattsSaved =
    poweredOffHostIds.length * SYSTEM_PARAMETERS.ENERGY.IDLE_WATTS_PER_HOST;
  const estimatedKwhPerDaySaved = Number(((estimatedWattsSaved * 24) / 1000).toFixed(2));

  return {
    moves,
    poweredOffHostIds,
    activeHostsBefore,
    activeHostsAfter,
    estimatedWattsSaved,
    estimatedKwhPerDaySaved,
  };
}
