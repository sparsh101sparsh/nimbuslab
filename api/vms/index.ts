import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, parseBody, sendError, sendJson } from '../../lib/server/auth.js';
import { validateAllocationRequest } from '../../lib/allocation/allocator.js';
import { recordUtilizationSnapshots } from '../../lib/server/snapshots.js';

interface CreateVmBody {
  name?: string;
  tenantId?: string;
  vcpu?: number;
  ramGb?: number;
  osImage?: string;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  if (req.method === 'GET') {
    // RLS-scoped query via userClient: tenants see only their own VMs, admins see all.
    const { data, error } = await auth.userClient
      .from('virtual_machines')
      .select('*, tenants(name, slug), hosts(name)')
      .order('created_at', { ascending: false });

    if (error) {
      sendError(res, 500, 'Failed to fetch virtual machines.', error.message);
      return;
    }

    sendJson(res, 200, { vms: data ?? [] });
    return;
  }

  if (req.method === 'POST') {
    const body = parseBody<CreateVmBody>(req);
    const requestedTenantId =
      auth.profile.role === 'admin'
        ? body.tenantId?.trim() || auth.profile.tenant_id || ''
        : auth.profile.tenant_id || '';

    if (
      auth.profile.role === 'tenant' &&
      body.tenantId &&
      body.tenantId !== auth.profile.tenant_id
    ) {
      sendError(res, 403, 'Tenants cannot create virtual machines for another tenant.');
      return;
    }

    const request = {
      name: (body.name ?? '').trim(),
      tenantId: requestedTenantId,
      vcpu: Number(body.vcpu),
      ramGb: Number(body.ramGb),
      osImage: (body.osImage ?? '').trim(),
    };

    const validationError = validateAllocationRequest(request);
    if (validationError) {
      sendError(res, 400, validationError);
      return;
    }

    // Verify tenant exists
    const { data: tenantExists, error: tenantErr } = await auth.adminClient
      .from('tenants')
      .select('id')
      .eq('id', request.tenantId)
      .single();

    if (tenantErr || !tenantExists) {
      sendError(res, 404, 'Target tenant not found.');
      return;
    }

    // Transactional allocation via PostgreSQL FOR UPDATE RPC
    const { data, error } = await auth.adminClient.rpc('rpc_allocate_vm', {
      p_name: request.name,
      p_tenant_id: request.tenantId,
      p_vcpu: request.vcpu,
      p_ram_gb: request.ramGb,
      p_os_image: request.osImage,
      p_actor_id: auth.user.id,
      p_policy: null,
    });

    if (error) {
      const status = error.message.includes('No host') || error.message.includes('No online') ? 409 : 400;
      sendError(res, status, error.message);
      return;
    }

    await recordUtilizationSnapshots(auth.adminClient);
    sendJson(res, 201, data);
    return;
  }

  sendError(res, 405, 'Method not allowed. Use GET or POST.');
}
