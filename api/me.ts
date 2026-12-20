import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, sendError, sendJson } from '../lib/server/auth.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendError(res, 405, 'Method not allowed. Use GET.');
    return;
  }

  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  let tenant = null;
  if (auth.profile.tenant_id) {
    const { data } = await auth.userClient
      .from('tenants')
      .select('id, name, slug')
      .eq('id', auth.profile.tenant_id)
      .single();
    tenant = data ?? null;
  }

  sendJson(res, 200, {
    profile: auth.profile,
    tenant,
  });
}
