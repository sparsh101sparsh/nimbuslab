import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticateRequest, parseBody, sendError, sendJson } from '../../lib/server/auth.js';
import { AllocationPolicy, SYSTEM_PARAMETERS } from '../../lib/config/systemParameters.js';

interface UpdateSettingsBody {
  allocationPolicy?: AllocationPolicy;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const auth = await authenticateRequest(req, res);
  if (!auth) return;

  if (req.method === 'GET') {
    const { data, error } = await auth.userClient
      .from('system_settings')
      .select('allocation_policy, updated_at')
      .eq('id', 1)
      .single();

    if (error) {
      sendError(res, 500, 'Failed to fetch system settings.', error.message);
      return;
    }

    sendJson(res, 200, {
      allocationPolicy: data?.allocation_policy ?? SYSTEM_PARAMETERS.DEFAULT_ALLOCATION_POLICY,
      updatedAt: data?.updated_at ?? null,
    });
    return;
  }

  if (req.method === 'PATCH') {
    if (auth.profile.role !== 'admin') {
      sendError(res, 403, 'Only administrators can change the allocation policy.');
      return;
    }

    const body = parseBody<UpdateSettingsBody>(req);
    const nextPolicy = body.allocationPolicy;
    if (
      !nextPolicy ||
      !SYSTEM_PARAMETERS.SUPPORTED_ALLOCATION_POLICIES.includes(nextPolicy)
    ) {
      sendError(
        res,
        400,
        `Invalid allocationPolicy. Must be one of: ${SYSTEM_PARAMETERS.SUPPORTED_ALLOCATION_POLICIES.join(', ')}.`
      );
      return;
    }

    const { data: current } = await auth.adminClient
      .from('system_settings')
      .select('allocation_policy')
      .eq('id', 1)
      .single();

    const { data, error } = await auth.adminClient
      .from('system_settings')
      .update({
        allocation_policy: nextPolicy,
        updated_at: new Date().toISOString(),
        updated_by: auth.user.id,
      })
      .eq('id', 1)
      .select()
      .single();

    if (error) {
      sendError(res, 500, 'Failed to update allocation policy.', error.message);
      return;
    }

    await auth.adminClient.from('vm_events').insert({
      vm_id: null,
      tenant_id: null,
      event_type: 'POLICY_CHANGED',
      previous_state: current?.allocation_policy ?? null,
      new_state: nextPolicy,
      actor_id: auth.user.id,
      details: {
        previous_policy: current?.allocation_policy ?? null,
        new_policy: nextPolicy,
      },
    });

    sendJson(res, 200, {
      allocationPolicy: data.allocation_policy,
      updatedAt: data.updated_at,
    });
    return;
  }

  sendError(res, 405, 'Method not allowed. Use GET or PATCH.');
}
