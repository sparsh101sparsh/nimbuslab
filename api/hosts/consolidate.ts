import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, sendError, sendJson } from '../../lib/server/auth.js';
import { SYSTEM_PARAMETERS } from '../../lib/config/systemParameters.js';
import { recordUtilizationSnapshots } from '../../lib/server/snapshots.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendError(res, 405, 'Method not allowed. Use POST.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  if (auth.profile.role !== 'admin') {
    sendError(res, 403, 'Only administrators can consolidate physical hosts.');
    return;
  }

  const { data, error } = await auth.adminClient.rpc('rpc_consolidate_hosts', {
    p_actor_id: auth.user.id,
    p_idle_watts_per_host: SYSTEM_PARAMETERS.ENERGY.IDLE_WATTS_PER_HOST,
  });

  if (error) {
    sendError(res, 409, error.message);
    return;
  }

  await recordUtilizationSnapshots(auth.adminClient);
  sendJson(res, 200, data);
}
