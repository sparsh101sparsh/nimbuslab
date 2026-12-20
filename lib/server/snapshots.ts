import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeHostUtilizations,
  type HostRecord,
  type VmRecord,
} from '../allocation/allocator.js';

/**
 * Records a point-in-time utilization snapshot for every physical host.
 * Called after allocation, lifecycle transitions, migrations, and consolidations
 * so the Utilization Heatmap displays authentic persisted cluster history.
 */
export async function recordUtilizationSnapshots(adminClient: SupabaseClient): Promise<void> {
  try {
    const [hostsRes, vmsRes] = await Promise.all([
      adminClient.from('hosts').select('*').order('sort_order', { ascending: true }),
      adminClient
        .from('virtual_machines')
        .select('id, name, tenant_id, host_id, vcpu, ram_gb, os_image, state')
        .neq('state', 'Terminated'),
    ]);

    if (hostsRes.error || vmsRes.error || !hostsRes.data) return;

    const hosts: HostRecord[] = hostsRes.data.map((h) => ({
      id: h.id,
      name: h.name,
      physicalCpu: h.physical_cpu,
      virtualCpuCapacity: h.virtual_cpu_capacity,
      physicalRamGb: h.physical_ram_gb,
      status: h.status,
      sortOrder: h.sort_order,
    }));

    const vms: VmRecord[] = (vmsRes.data ?? []).map((v) => ({
      id: v.id,
      name: v.name,
      tenantId: v.tenant_id,
      hostId: v.host_id,
      vcpu: v.vcpu,
      ramGb: v.ram_gb,
      osImage: v.os_image,
      state: v.state,
    }));

    const utils = computeHostUtilizations(hosts, vms);
    const nowIso = new Date().toISOString();

    await adminClient.from('utilization_snapshots').insert(
      utils.map((u) => ({
        host_id: u.id,
        used_vcpu: u.usedCpu,
        used_ram_gb: u.usedRamGb,
        cpu_pct: u.cpuUtilizationPct,
        ram_pct: u.ramUtilizationPct,
        overall_pct: u.overallUtilizationPct,
        host_status: u.status,
        recorded_at: nowIso,
      }))
    );
  } catch {
    // Non-fatal: snapshot capture must never roll back a completed VM operation.
  }
}
