import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, parseBody, sendError, sendJson } from '../../lib/server/auth.js';
import { recordUtilizationSnapshots } from '../../lib/server/snapshots.js';

interface HostPowerBody {
  hostId?: string;
  status?: 'Online' | 'Powered Off';
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'PATCH') {
    sendError(res, 405, 'Method not allowed. Use PATCH.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  if (auth.profile.role !== 'admin') {
    sendError(res, 403, 'Only administrators can change host power state.');
    return;
  }

  const body = parseBody<HostPowerBody>(req);
  const hostId = (body.hostId ?? '').trim();
  const status = body.status;

  if (!hostId || (status !== 'Online' && status !== 'Powered Off')) {
    sendError(res, 400, 'hostId and status ("Online" or "Powered Off") are required.');
    return;
  }

  const { data, error } = await auth.adminClient.rpc('rpc_set_host_power', {
    p_host_id: hostId,
    p_status: status,
    p_actor_id: auth.user.id,
  });

  if (error) {
    sendError(res, 409, error.message);
    return;
  }

  await recordUtilizationSnapshots(auth.adminClient);
  sendJson(res, 200, data);
}
