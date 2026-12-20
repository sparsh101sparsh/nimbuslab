import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, sendError, sendJson } from '../../lib/server/auth.js';
import { computeHostUtilizations, HostRecord, VmRecord } from '../../lib/allocation/allocator.js';
import { SYSTEM_PARAMETERS } from '../../lib/config/systemParameters.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendError(res, 405, 'Method not allowed. Use GET.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  try {
    // Use adminClient to compute accurate host-wide utilization (all tenants' Running VMs)
    // without exposing other tenants' VM details to tenant users.
    const [hostsRes, vmsRes, settingsRes] = await Promise.all([
      auth.adminClient.from('hosts').select('*').order('sort_order', { ascending: true }),
      auth.adminClient
        .from('virtual_machines')
        .select('id, name, tenant_id, host_id, vcpu, ram_gb, os_image, state')
        .neq('state', 'Terminated'),
      auth.adminClient.from('system_settings').select('allocation_policy').eq('id', 1).single(),
    ]);

    if (hostsRes.error) {
      sendError(res, 500, 'Failed to load physical hosts.', hostsRes.error.message);
      return;
    }
    if (vmsRes.error) {
      sendError(res, 500, 'Failed to load VM resource usage.', vmsRes.error.message);
      return;
    }

    const hosts: HostRecord[] = (hostsRes.data ?? []).map((h) => ({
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

    const utilizations = computeHostUtilizations(hosts, vms);
    const allocationPolicy =
      settingsRes.data?.allocation_policy ?? SYSTEM_PARAMETERS.DEFAULT_ALLOCATION_POLICY;

    sendJson(res, 200, {
      allocationPolicy,
      systemParameters: {
        physicalHosts: SYSTEM_PARAMETERS.PHYSICAL_HOST_COUNT,
        physicalCpuPerHost: SYSTEM_PARAMETERS.PHYSICAL_CPU_PER_HOST,
        virtualCpuPerHost: SYSTEM_PARAMETERS.VIRTUAL_CPU_PER_HOST,
        cpuOvercommitRatio: SYSTEM_PARAMETERS.CPU_OVERCOMMIT_RATIO,
        physicalRamGbPerHost: SYSTEM_PARAMETERS.PHYSICAL_RAM_GB_PER_HOST,
        allowRamOvercommit: SYSTEM_PARAMETERS.ALLOW_RAM_OVERCOMMIT,
      },
      hosts: utilizations,
    });
  } catch (err) {
    sendError(res, 500, 'Unexpected error fetching hosts.', err instanceof Error ? err.message : err);
  }
}
