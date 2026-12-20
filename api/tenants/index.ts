import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, parseBody, sendError, sendJson } from '../../lib/server/auth.js';

interface CreateTenantBody {
  name?: string;
  slug?: string;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  if (req.method === 'GET') {
    const { data, error } = await auth.userClient
      .from('tenants')
      .select('id, name, slug, created_at')
      .order('created_at', { ascending: true });

    if (error) {
      sendError(res, 500, 'Failed to load tenants.', error.message);
      return;
    }

    sendJson(res, 200, { tenants: data ?? [] });
    return;
  }

  if (req.method === 'POST') {
    if (auth.profile.role !== 'admin') {
      sendError(res, 403, 'Only administrators can create tenants.');
      return;
    }

    const body = parseBody<CreateTenantBody>(req);
    const name = (body.name ?? '').trim();
    const slug = (body.slug ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).trim();

    if (name.length < 2 || slug.length < 2) {
      sendError(res, 400, 'Tenant name and slug must be at least 2 characters.');
      return;
    }

    const { data, error } = await auth.adminClient
      .from('tenants')
      .insert({ name, slug })
      .select()
      .single();

    if (error) {
      sendError(res, 400, error.message);
      return;
    }

    sendJson(res, 201, { tenant: data });
    return;
  }

  sendError(res, 405, 'Method not allowed. Use GET or POST.');
}
