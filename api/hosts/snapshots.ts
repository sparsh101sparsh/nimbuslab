import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, sendError, sendJson } from '../../lib/server/auth.js';
import { recordUtilizationSnapshots } from '../../lib/server/snapshots.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendError(res, 405, 'Method not allowed. Use GET.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  const limitParam = Number(req.query.limit || 96);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 4), 400) : 96;

  let { data, error } = await auth.userClient
    .from('utilization_snapshots')
    .select('id, host_id, used_vcpu, used_ram_gb, cpu_pct, ram_pct, overall_pct, host_status, recorded_at')
    .order('recorded_at', { ascending: false })
    .limit(limit);

  if (error) {
    sendError(res, 500, 'Failed to fetch utilization snapshots.', error.message);
    return;
  }

  // Capture initial real snapshot automatically if the table is brand new
  if (!data || data.length === 0) {
    await recordUtilizationSnapshots(auth.adminClient);
    const retry = await auth.userClient
      .from('utilization_snapshots')
      .select('id, host_id, used_vcpu, used_ram_gb, cpu_pct, ram_pct, overall_pct, host_status, recorded_at')
      .order('recorded_at', { ascending: false })
      .limit(limit);
    data = retry.data ?? [];
  }

  sendJson(res, 200, { snapshots: data.reverse() });
}
