import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, isUuid, parseBody, sendError, sendJson } from '../../lib/server/auth.js';
import { recordUtilizationSnapshots } from '../../lib/server/snapshots.js';
import type { LifecycleAction } from '../../lib/lifecycle/lifecycle.js';

interface PatchVmBody {
  action?: LifecycleAction | 'migrate';
  targetHostId?: string;
}

const VALID_ACTIONS = new Set(['start', 'stop', 'restart', 'terminate', 'migrate']);

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'PATCH') {
    sendError(res, 405, 'Method not allowed. Use PATCH.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  const vmId = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (!vmId || !isUuid(vmId)) {
    sendError(res, 400, 'Invalid or missing VM ID (expected UUID).');
    return;
  }

  const body = parseBody<PatchVmBody>(req);
  const action = body.action;

  if (!action || !VALID_ACTIONS.has(action)) {
    sendError(res, 400, 'Invalid action. Must be one of: start, stop, restart, terminate, migrate.');
    return;
  }

  // Verify VM access via RLS-enforced userClient first
  const { data: vmRecord, error: vmLookupError } = await auth.userClient
    .from('virtual_machines')
    .select('id, tenant_id, state, host_id')
    .eq('id', vmId)
    .single();

  if (vmLookupError || !vmRecord) {
    // Check if VM exists at all to return 403 vs 404 accurately
    const { data: adminCheck } = await auth.adminClient
      .from('virtual_machines')
      .select('id')
      .eq('id', vmId)
      .single();

    if (adminCheck) {
      sendError(res, 403, 'You do not have permission to manage another tenant\'s virtual machine.');
    } else {
      sendError(res, 404, `Virtual machine ${vmId} not found.`);
    }
    return;
  }

  if (action === 'migrate') {
    if (auth.profile.role !== 'admin') {
      sendError(res, 403, 'Only administrators can perform live VM migration.');
      return;
    }

    const targetHostId = (body.targetHostId ?? '').trim();
    if (!targetHostId) {
      sendError(res, 400, 'targetHostId is required for live migration.');
      return;
    }

    const { data, error } = await auth.adminClient.rpc('rpc_migrate_vm', {
      p_vm_id: vmId,
      p_target_host_id: targetHostId,
      p_actor_id: auth.user.id,
    });

    if (error) {
      const status =
        error.message.includes('free RAM') ||
        error.message.includes('free vCPU') ||
        error.message.includes('Only Running') ||
        error.message.includes('already running')
          ? 409
          : 400;
      sendError(res, status, error.message);
      return;
    }

    await recordUtilizationSnapshots(auth.adminClient);
    sendJson(res, 200, data);
    return;
  }

  // Lifecycle transition: start | stop | restart | terminate
  const { data, error } = await auth.adminClient.rpc('rpc_transition_vm', {
    p_vm_id: vmId,
    p_action: action,
    p_actor_id: auth.user.id,
  });

  if (error) {
    const status =
      error.message.includes('lacks') ||
      error.message.includes('Cannot') ||
      error.message.includes('already')
        ? 409
        : 400;
    sendError(res, status, error.message);
    return;
  }

  await recordUtilizationSnapshots(auth.adminClient);
  sendJson(res, 200, data);
}
