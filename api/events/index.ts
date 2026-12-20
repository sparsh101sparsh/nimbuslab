import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, sendError, sendJson } from '../../lib/server/auth.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendError(res, 405, 'Method not allowed. Use GET.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  const limitParam = Number(req.query.limit || 100);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 500) : 100;
  const vmId = Array.isArray(req.query.vmId) ? req.query.vmId[0] : req.query.vmId;

  let query = auth.userClient
    .from('vm_events')
    .select('*, virtual_machines(name), tenants(name)')
    .order('occurred_at', { ascending: false })
    .limit(limit);

  if (vmId) {
    query = query.eq('vm_id', vmId);
  }

  const { data, error } = await query;
  if (error) {
    sendError(res, 500, 'Failed to load event logs.', error.message);
    return;
  }

  sendJson(res, 200, { events: data ?? [] });
}
