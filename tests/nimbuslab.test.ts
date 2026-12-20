import { describe, expect, it } from 'vitest';
import { SYSTEM_PARAMETERS } from '../lib/config/systemParameters.js';
import {
  HostRecord,
  VmRecord,
  computeHostUtilizations,
  selectHostForVm,
} from '../lib/allocation/allocator.js';
import {
  evaluateLifecycleTransition,
  evaluateLiveMigration,
} from '../lib/lifecycle/lifecycle.js';
import {
  BillingEventRecord,
  BillingVmMetadata,
  calculateTenantBill,
  calculateVmBill,
} from '../lib/billing/billing.js';
import { planHostConsolidation } from '../lib/allocation/consolidation.js';

function makeDefaultHosts(): HostRecord[] {
  return SYSTEM_PARAMETERS.DEFAULT_HOSTS.map((h, idx) => ({
    id: h.id,
    name: h.name,
    physicalCpu: SYSTEM_PARAMETERS.PHYSICAL_CPU_PER_HOST,
    virtualCpuCapacity: SYSTEM_PARAMETERS.VIRTUAL_CPU_PER_HOST,
    physicalRamGb: SYSTEM_PARAMETERS.PHYSICAL_RAM_GB_PER_HOST,
    status: 'Online',
    sortOrder: idx + 1,
  }));
}

describe('NimbusLab Core Engine (Mandatory 14 Test Cases)', () => {
  it('1. Creating a valid VM succeeds and respects system parameters', () => {
    const hosts = makeDefaultHosts();
    const res = selectHostForVm(hosts, [], {
      name: 'lab-ubuntu-01',
      tenantId: 'tenant-a',
      vcpu: 4,
      ramGb: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(res.accepted).toBe(true);
    expect(res.selectedHost?.id).toBe('host-1');
    expect(res.policy).toBe('Best-Fit');
  });

  it('2. Rejects a VM when CPU capacity is insufficient', () => {
    const hosts = makeDefaultHosts();
    // Fill all 4 hosts with 20 vCPU each (leaving 4 free vCPU per host)
    const vms: VmRecord[] = hosts.map((h, i) => ({
      id: `vm-${i}`,
      name: `busy-${i}`,
      tenantId: 'tenant-a',
      hostId: h.id,
      vcpu: 20,
      ramGb: 8,
      osImage: 'ubuntu-24.04',
      state: 'Running',
    }));

    const res = selectHostForVm(hosts, vms, {
      name: 'cpu-heavy',
      tenantId: 'tenant-a',
      vcpu: 8,
      ramGb: 4,
      osImage: 'debian-12',
    });
    expect(res.accepted).toBe(false);
    expect(res.reason).toBe('No host has 8 free vCPU.');
  });

  it('3. Rejects a VM when RAM capacity is insufficient (no RAM overcommit)', () => {
    const hosts = makeDefaultHosts();
    // Fill all 4 hosts with 24 GB RAM each (leaving 8 GB free RAM per host)
    const vms: VmRecord[] = hosts.map((h, i) => ({
      id: `vm-${i}`,
      name: `mem-${i}`,
      tenantId: 'tenant-a',
      hostId: h.id,
      vcpu: 4,
      ramGb: 24,
      osImage: 'ubuntu-24.04',
      state: 'Running',
    }));

    const res = selectHostForVm(hosts, vms, {
      name: 'ram-heavy',
      tenantId: 'tenant-a',
      vcpu: 2,
      ramGb: 12,
      osImage: 'centos-stream-9',
    });
    expect(res.accepted).toBe(false);
    expect(res.reason).toBe('No host has 12 GB free RAM.');
  });

  it('4. Best-Fit allocation chooses the tightest eligible host', () => {
    const hosts = makeDefaultHosts();
    const vms: VmRecord[] = [
      // host-1: 12 vCPU, 16 GB used -> 12 vCPU, 16 GB free
      {
        id: 'vm-1',
        name: 'vm-1',
        tenantId: 't1',
        hostId: 'host-1',
        vcpu: 12,
        ramGb: 16,
        osImage: 'ubuntu-24.04',
        state: 'Running',
      },
      // host-2: 18 vCPU, 24 GB used -> 6 vCPU, 8 GB free (tighter fit for 4 vCPU, 8 GB)
      {
        id: 'vm-2',
        name: 'vm-2',
        tenantId: 't1',
        hostId: 'host-2',
        vcpu: 18,
        ramGb: 24,
        osImage: 'ubuntu-24.04',
        state: 'Running',
      },
    ];

    const res = selectHostForVm(
      hosts,
      vms,
      {
        name: 'tight-fit',
        tenantId: 't1',
        vcpu: 4,
        ramGb: 8,
        osImage: 'debian-12',
      },
      'Best-Fit'
    );

    expect(res.accepted).toBe(true);
    expect(res.selectedHost?.id).toBe('host-2');
  });

  it('5. First-Fit allocation chooses the first eligible host in deterministic order', () => {
    const hosts = makeDefaultHosts();
    const vms: VmRecord[] = [
      // host-1 has 12 free vCPU, 16 free RAM (eligible)
      {
        id: 'vm-1',
        name: 'vm-1',
        tenantId: 't1',
        hostId: 'host-1',
        vcpu: 12,
        ramGb: 16,
        osImage: 'ubuntu-24.04',
        state: 'Running',
      },
      // host-2 has 6 free vCPU, 8 free RAM (tighter, but second)
      {
        id: 'vm-2',
        name: 'vm-2',
        tenantId: 't1',
        hostId: 'host-2',
        vcpu: 18,
        ramGb: 24,
        osImage: 'ubuntu-24.04',
        state: 'Running',
      },
    ];

    const res = selectHostForVm(
      hosts,
      vms,
      {
        name: 'first-fit-vm',
        tenantId: 't1',
        vcpu: 4,
        ramGb: 8,
        osImage: 'debian-12',
      },
      'First-Fit'
    );

    expect(res.accepted).toBe(true);
    expect(res.selectedHost?.id).toBe('host-1');
  });

  it('6. Stopping a VM releases CPU and RAM resources while keeping host assignment', () => {
    const hosts = makeDefaultHosts();
    const runningVm: VmRecord = {
      id: 'vm-1',
      name: 'lab-1',
      tenantId: 't1',
      hostId: 'host-1',
      vcpu: 8,
      ramGb: 16,
      osImage: 'ubuntu-24.04',
      state: 'Running',
    };

    const before = computeHostUtilizations(hosts, [runningVm])[0];
    expect(before.usedCpu).toBe(8);
    expect(before.usedRamGb).toBe(16);

    const transition = evaluateLifecycleTransition(runningVm, 'stop', hosts, [runningVm], 'Best-Fit');
    expect(transition.allowed).toBe(true);
    expect(transition.nextState).toBe('Stopped');
    expect(transition.targetHostId).toBe('host-1');

    const stoppedVm: VmRecord = { ...runningVm, state: 'Stopped' };
    const after = computeHostUtilizations(hosts, [stoppedVm])[0];
    expect(after.usedCpu).toBe(0);
    expect(after.usedRamGb).toBe(0);
    expect(after.allocatedVmCount).toBe(1);
    expect(after.stoppedVmCount).toBe(1);
  });

  it('7. Restarting a stopped VM checks available resources and auto-migrates or rejects cleanly', () => {
    const hosts = makeDefaultHosts();
    const stoppedVm: VmRecord = {
      id: 'vm-stopped',
      name: 'stopped-vm',
      tenantId: 't1',
      hostId: 'host-1',
      vcpu: 8,
      ramGb: 16,
      osImage: 'ubuntu-24.04',
      state: 'Stopped',
    };

    // Another running VM fills host-1 to 20 vCPU / 24 GB RAM
    const blockerOnHost1: VmRecord = {
      id: 'vm-blocker',
      name: 'blocker',
      tenantId: 't1',
      hostId: 'host-1',
      vcpu: 20,
      ramGb: 24,
      osImage: 'ubuntu-24.04',
      state: 'Running',
    };

    // Should auto-migrate to another free host
    const canRestartViaMigration = evaluateLifecycleTransition(
      stoppedVm,
      'restart',
      hosts,
      [stoppedVm, blockerOnHost1],
      'Best-Fit'
    );
    expect(canRestartViaMigration.allowed).toBe(true);
    expect(canRestartViaMigration.autoMigrated).toBe(true);
    expect(canRestartViaMigration.targetHostId).not.toBe('host-1');

    // Fill all other hosts too -> restart must be rejected with exact reason
    const fullClusterVms: VmRecord[] = [
      stoppedVm,
      ...hosts.map((h, idx) => ({
        id: `full-${idx}`,
        name: `full-${idx}`,
        tenantId: 't1',
        hostId: h.id,
        vcpu: 20,
        ramGb: 24,
        osImage: 'ubuntu-24.04',
        state: 'Running' as const,
      })),
    ];

    const rejectedRestart = evaluateLifecycleTransition(
      stoppedVm,
      'restart',
      hosts,
      fullClusterVms,
      'Best-Fit'
    );
    expect(rejectedRestart.allowed).toBe(false);
    expect(rejectedRestart.reason).toContain('lacks 8 vCPU / 16 GB RAM');
  });

  it('8. Migration succeeds when destination host has capacity', () => {
    const hosts = makeDefaultHosts();
    const vm: VmRecord = {
      id: 'vm-1',
      name: 'migratable',
      tenantId: 't1',
      hostId: 'host-1',
      vcpu: 4,
      ramGb: 8,
      osImage: 'ubuntu-24.04',
      state: 'Running',
    };

    const res = evaluateLiveMigration(vm, 'host-2', hosts, [vm]);
    expect(res.allowed).toBe(true);
  });

  it('9. Migration fails safely when destination host lacks capacity', () => {
    const hosts = makeDefaultHosts();
    const vm: VmRecord = {
      id: 'vm-1',
      name: 'migratable',
      tenantId: 't1',
      hostId: 'host-1',
      vcpu: 8,
      ramGb: 16,
      osImage: 'ubuntu-24.04',
      state: 'Running',
    };
    const destBlocker: VmRecord = {
      id: 'vm-2',
      name: 'dest-busy',
      tenantId: 't1',
      hostId: 'host-2',
      vcpu: 12,
      ramGb: 24,
      osImage: 'ubuntu-24.04',
      state: 'Running',
    };

    const res = evaluateLiveMigration(vm, 'host-2', hosts, [vm, destBlocker]);
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('only has 8 GB free RAM');
  });

  it('10. Tenant A cannot access Tenant B billing or VMs (isolation filter)', () => {
    const vms: BillingVmMetadata[] = [
      { id: 'vm-a', name: 'a-vm', tenantId: 'tenant-a', vcpu: 4, ramGb: 8, state: 'Running' },
      { id: 'vm-b', name: 'b-vm', tenantId: 'tenant-b', vcpu: 8, ramGb: 16, state: 'Running' },
    ];
    const events: BillingEventRecord[] = [
      {
        id: 'e1',
        vmId: 'vm-a',
        tenantId: 'tenant-a',
        eventType: 'VM_CREATED',
        previousState: null,
        newState: 'Running',
        occurredAt: '2026-12-20T00:00:00.000Z',
      },
      {
        id: 'e2',
        vmId: 'vm-b',
        tenantId: 'tenant-b',
        eventType: 'VM_CREATED',
        previousState: null,
        newState: 'Running',
        occurredAt: '2026-12-20T00:00:00.000Z',
      },
    ];

    const billA = calculateTenantBill('tenant-a', vms, events, new Date('2026-12-20T01:00:00.000Z'));
    expect(billA.vms).toHaveLength(1);
    expect(billA.vms[0].vmId).toBe('vm-a');
    expect(billA.vms.some((v) => v.tenantId === 'tenant-b')).toBe(false);
  });

  it('11. Stopped VMs are not billed during stopped periods', () => {
    const vm: BillingVmMetadata = {
      id: 'vm-1',
      name: 'stop-test',
      tenantId: 'tenant-a',
      vcpu: 2,
      ramGb: 4,
      state: 'Stopped',
    };
    const events: BillingEventRecord[] = [
      {
        id: 'e1',
        vmId: 'vm-1',
        tenantId: 'tenant-a',
        eventType: 'VM_CREATED',
        previousState: null,
        newState: 'Running',
        occurredAt: '2026-12-20T00:00:00.000Z',
      },
      {
        id: 'e2',
        vmId: 'vm-1',
        tenantId: 'tenant-a',
        eventType: 'VM_STOPPED',
        previousState: 'Running',
        newState: 'Stopped',
        occurredAt: '2026-12-20T01:00:00.000Z',
      },
    ];

    // Evaluated 5 hours later: must only bill the 1 Running hour!
    const bill = calculateVmBill(vm, events, new Date('2026-12-20T06:00:00.000Z'));
    expect(bill.runningHours).toBe(1);
    // 2 vCPU * 3 + 4 GB * 0.5 = 6 + 2 = ₹8.00
    expect(bill.totalCharge).toBe(8);
  });

  it('12. Restarted VMs have separate billing periods and no double billing', () => {
    const vm: BillingVmMetadata = {
      id: 'vm-1',
      name: 'restart-test',
      tenantId: 'tenant-a',
      vcpu: 2,
      ramGb: 4,
      state: 'Terminated',
    };
    const events: BillingEventRecord[] = [
      // Interval 1: 00:00 -> 01:00 (1h)
      {
        id: 'e1',
        vmId: 'vm-1',
        tenantId: 'tenant-a',
        eventType: 'VM_CREATED',
        previousState: null,
        newState: 'Running',
        occurredAt: '2026-12-20T00:00:00.000Z',
      },
      {
        id: 'e2',
        vmId: 'vm-1',
        tenantId: 'tenant-a',
        eventType: 'VM_STOPPED',
        previousState: 'Running',
        newState: 'Stopped',
        occurredAt: '2026-12-20T01:00:00.000Z',
      },
      // Stopped for 2 hours (01:00 -> 03:00): zero charge
      // Interval 2: 03:00 -> 05:00 (2h), with an in-place restart at 04:00 (must NOT double bill)
      {
        id: 'e3',
        vmId: 'vm-1',
        tenantId: 'tenant-a',
        eventType: 'VM_STARTED',
        previousState: 'Stopped',
        newState: 'Running',
        occurredAt: '2026-12-20T03:00:00.000Z',
      },
      {
        id: 'e4',
        vmId: 'vm-1',
        tenantId: 'tenant-a',
        eventType: 'VM_RESTARTED',
        previousState: 'Running',
        newState: 'Running',
        occurredAt: '2026-12-20T04:00:00.000Z',
      },
      {
        id: 'e5',
        vmId: 'vm-1',
        tenantId: 'tenant-a',
        eventType: 'VM_TERMINATED',
        previousState: 'Running',
        newState: 'Terminated',
        occurredAt: '2026-12-20T05:00:00.000Z',
      },
    ];

    const bill = calculateVmBill(vm, events, new Date('2026-12-20T10:00:00.000Z'));
    expect(bill.intervals).toHaveLength(2);
    expect(bill.runningHours).toBe(3);
    // 3 hours * (2*3 + 4*0.5) = 3 * 8 = ₹24.00
    expect(bill.totalCharge).toBe(24);
  });

  it('13. Billing uses official ₹3/vCPU-hour and ₹0.50/GB-hour rates', () => {
    const vm: BillingVmMetadata = {
      id: 'vm-rate',
      name: 'rate-vm',
      tenantId: 'tenant-a',
      vcpu: 4,
      ramGb: 10,
      state: 'Running',
    };
    const events: BillingEventRecord[] = [
      {
        id: 'e1',
        vmId: 'vm-rate',
        tenantId: 'tenant-a',
        eventType: 'VM_CREATED',
        previousState: null,
        newState: 'Running',
        occurredAt: '2026-12-20T00:00:00.000Z',
      },
    ];

    const bill = calculateVmBill(vm, events, new Date('2026-12-20T02:30:00.000Z'));
    // 2.5 hours: CPU = 2.5 * 4 * 3 = 30, RAM = 2.5 * 10 * 0.5 = 12.5, Total = 42.5
    expect(bill.cpuCharge).toBe(30);
    expect(bill.ramCharge).toBe(12.5);
    expect(bill.totalCharge).toBe(42.5);
  });

  it('14. Concurrent allocation simulation cannot overcommit a host', async () => {
    // Simulate a serialized/transactional lock around host state (mirrors PostgreSQL FOR UPDATE)
    const hosts = makeDefaultHosts().slice(0, 1); // single host: 24 vCPU, 32 GB RAM
    const vms: VmRecord[] = [];
    let lock = Promise.resolve();

    function allocateWithLock(idx: number) {
      const run = lock.then(() => {
        const res = selectHostForVm(hosts, vms, {
          name: `concurrent-${idx}`,
          tenantId: 't1',
          vcpu: 10,
          ramGb: 16,
          osImage: 'ubuntu-24.04',
        });
        if (res.accepted && res.selectedHost) {
          vms.push({
            id: `vm-${idx}`,
            name: `concurrent-${idx}`,
            tenantId: 't1',
            hostId: res.selectedHost.id,
            vcpu: 10,
            ramGb: 16,
            osImage: 'ubuntu-24.04',
            state: 'Running',
          });
        }
        return res;
      });
      lock = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    }

    // 3 concurrent requests each asking for 10 vCPU + 16 GB RAM on a 24 vCPU / 32 GB host:
    // At most 2 can succeed (20 vCPU, 32 GB RAM); the 3rd must be rejected!
    const results = await Promise.all([
      allocateWithLock(1),
      allocateWithLock(2),
      allocateWithLock(3),
    ]);

    const acceptedCount = results.filter((r) => r.accepted).length;
    const rejectedCount = results.filter((r) => !r.accepted).length;
    expect(acceptedCount).toBe(2);
    expect(rejectedCount).toBe(1);

    const util = computeHostUtilizations(hosts, vms)[0];
    expect(util.usedCpu).toBeLessThanOrEqual(hosts[0].virtualCpuCapacity);
    expect(util.usedRamGb).toBeLessThanOrEqual(hosts[0].physicalRamGb);
  });

  it('15. Host consolidation packs Running VMs onto fewest hosts and calculates energy saved', () => {
    const hosts = makeDefaultHosts();
    const vms: VmRecord[] = [
      {
        id: 'vm-a',
        name: 'node-1-small',
        tenantId: 't1',
        hostId: 'host-1',
        vcpu: 4,
        ramGb: 8,
        osImage: 'ubuntu-24.04',
        state: 'Running',
      },
      {
        id: 'vm-b',
        name: 'node-2-small',
        tenantId: 't1',
        hostId: 'host-2',
        vcpu: 4,
        ramGb: 8,
        osImage: 'debian-12',
        state: 'Running',
      },
      {
        id: 'vm-c',
        name: 'node-3-medium',
        tenantId: 't2',
        hostId: 'host-3',
        vcpu: 8,
        ramGb: 16,
        osImage: 'centos-stream-9',
        state: 'Running',
      },
    ];

    const plan = planHostConsolidation(hosts, vms);
    // 8+8+16 = 32 GB RAM and 4+4+8 = 16 vCPU -> all 3 fit on host-1!
    expect(plan.activeHostsAfter).toBe(1);
    expect(plan.poweredOffHostIds).toEqual(['host-2', 'host-3', 'host-4']);
    expect(plan.moves.length).toBe(2);
    expect(plan.estimatedWattsSaved).toBe(450);
    expect(plan.estimatedKwhPerDaySaved).toBe(10.8);
  });

  it('16. Consolidation keeps host-1 online when all VMs are Stopped/Terminated', () => {
    const hosts = makeDefaultHosts();
    const plan = planHostConsolidation(hosts, [
      {
        id: 'vm-stopped',
        name: 'stopped',
        tenantId: 't1',
        hostId: 'host-2',
        vcpu: 4,
        ramGb: 8,
        osImage: 'ubuntu-24.04',
        state: 'Stopped',
      },
    ]);
    expect(plan.activeHostsAfter).toBe(1);
    expect(plan.poweredOffHostIds).toEqual(['host-2', 'host-3', 'host-4']);
    expect(plan.moves).toHaveLength(0);
  });

  it('17. Billing handles exact millisecond sums without cumulative rounding drift', () => {
    const vm: BillingVmMetadata = {
      id: 'vm-drift',
      name: 'drift',
      tenantId: 't1',
      vcpu: 1,
      ramGb: 2,
      state: 'Stopped',
    };
    const events: BillingEventRecord[] = [];
    // 4 intervals of 15 minutes each = 1 exact hour (1*3 + 2*0.5 = ₹4.00)
    for (let i = 0; i < 4; i++) {
      const start = new Date(Date.UTC(2026, 11, 20, i, 0, 0)).toISOString();
      const stop = new Date(Date.UTC(2026, 11, 20, i, 15, 0)).toISOString();
      events.push(
        {
          id: `s-${i}`,
          vmId: 'vm-drift',
          tenantId: 't1',
          eventType: i === 0 ? 'VM_CREATED' : 'VM_STARTED',
          previousState: i === 0 ? null : 'Stopped',
          newState: 'Running',
          occurredAt: start,
        },
        {
          id: `p-${i}`,
          vmId: 'vm-drift',
          tenantId: 't1',
          eventType: 'VM_STOPPED',
          previousState: 'Running',
          newState: 'Stopped',
          occurredAt: stop,
        }
      );
    }

    const bill = calculateVmBill(vm, events, new Date(Date.UTC(2026, 11, 20, 10, 0, 0)));
    expect(bill.intervals).toHaveLength(4);
    expect(bill.runningHours).toBe(1);
    expect(bill.cpuCharge).toBe(3);
    expect(bill.ramCharge).toBe(1);
    expect(bill.totalCharge).toBe(4);
  });
});
