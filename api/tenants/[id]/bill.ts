import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, isUuid, sendError, sendJson } from '../../../lib/server/auth.js';
import {
  BillingEventRecord,
  BillingVmMetadata,
  calculateTenantBill,
} from '../../../lib/billing/billing.js';

const PAGE_SIZE = 1000;

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendError(res, 405, 'Method not allowed. Use GET.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  const tenantId = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (!tenantId || !isUuid(tenantId)) {
    sendError(res, 400, 'Invalid or missing tenant ID (expected UUID).');
    return;
  }

  if (auth.profile.role !== 'admin' && auth.profile.tenant_id !== tenantId) {
    sendError(res, 403, "You do not have permission to view another tenant's billing.");
    return;
  }

  const [tenantRes, vmsRes] = await Promise.all([
    auth.userClient.from('tenants').select('id, name, slug').eq('id', tenantId).single(),
    auth.userClient
      .from('virtual_machines')
      .select('id, name, tenant_id, vcpu, ram_gb, state')
      .eq('tenant_id', tenantId),
  ]);

  if (tenantRes.error || !tenantRes.data) {
    sendError(res, 404, `Tenant ${tenantId} not found.`);
    return;
  }
  if (vmsRes.error) {
    sendError(res, 500, 'Failed to load tenant VMs.', vmsRes.error.message);
    return;
  }

  // Paginate vm_events so billing never silently truncates past PostgREST's 1000-row default
  const rawEvents: Array<{
    id: string;
    vm_id: string | null;
    tenant_id: string | null;
    event_type: string;
    previous_state: string | null;
    new_state: string | null;
    occurred_at: string;
  }> = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const pageRes = await auth.userClient
      .from('vm_events')
      .select('id, vm_id, tenant_id, event_type, previous_state, new_state, occurred_at')
      .eq('tenant_id', tenantId)
      .order('occurred_at', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (pageRes.error) {
      sendError(res, 500, 'Failed to load tenant VM events.', pageRes.error.message);
      return;
    }

    const batch = pageRes.data ?? [];
    rawEvents.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }

  const vms: BillingVmMetadata[] = (vmsRes.data ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    tenantId: v.tenant_id,
    vcpu: v.vcpu,
    ramGb: v.ram_gb,
    state: v.state,
  }));

  const events: BillingEventRecord[] = rawEvents.map((e) => ({
    id: e.id,
    vmId: e.vm_id,
    tenantId: e.tenant_id,
    eventType: e.event_type,
    previousState: e.previous_state,
    newState: e.new_state,
    occurredAt: e.occurred_at,
  }));

  const bill = calculateTenantBill(tenantId, vms, events, new Date());

  sendJson(res, 200, {
    tenant: tenantRes.data,
    ...bill,
  });
}
