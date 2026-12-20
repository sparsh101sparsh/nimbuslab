import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getServiceSupabase, getUserSupabase } from './supabase.js';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'tenant';
  tenant_id: string | null;
}

export interface AuthContext {
  user: User;
  profile: UserProfile;
  accessToken: string;
  userClient: SupabaseClient;
  adminClient: SupabaseClient;
}

export function sendJson(res: VercelResponse, status: number, payload: unknown): void {
  res.status(status).setHeader('Content-Type', 'application/json').json(payload);
}

export function sendError(
  res: VercelResponse,
  status: number,
  error: string,
  details?: unknown
): void {
  sendJson(res, status, details !== undefined ? { error, details } : { error });
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function parseBody<T = Record<string, unknown>>(req: VercelRequest): T {
  if (!req.body) return {} as T;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as T;
    } catch {
      return {} as T;
    }
  }
  return req.body as T;
}

export async function authenticateRequest(
  req: VercelRequest,
  res: VercelResponse
): Promise<AuthContext | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendError(res, 401, 'Missing or invalid Authorization Bearer token.');
    return null;
  }

  const accessToken = authHeader.slice('Bearer '.length).trim();
  if (!accessToken) {
    sendError(res, 401, 'Empty Authorization Bearer token.');
    return null;
  }

  const adminClient = getServiceSupabase();
  const {
    data: { user },
    error: authError,
  } = await adminClient.auth.getUser(accessToken);

  if (authError || !user) {
    sendError(res, 401, 'Invalid or expired session token.');
    return null;
  }

  const userClient = getUserSupabase(accessToken);
  const { data: profile, error: profileError } = await userClient
    .from('profiles')
    .select('id, email, full_name, role, tenant_id')
    .eq('id', user.id)
    .single();

  if (profileError || !profile) {
    sendError(res, 403, 'User profile is not provisioned for NimbusLab.');
    return null;
  }

  return {
    user,
    profile: profile as UserProfile,
    accessToken,
    userClient,
    adminClient,
  };
}
