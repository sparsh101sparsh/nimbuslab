import { supabase } from './supabaseClient';
import type { AllocationPolicy } from '@lib/config/systemParameters';
import type {
  ConsolidationResultDto,
  HostsResponse,
  TenantBillDto,
  TenantInfo,
  UserProfile,
  UtilizationSnapshotDto,
  VirtualMachineDto,
  VmEventDto,
} from '@/types/nimbus';

async function authHeaders(): Promise<Record<string, string>> {
  if (!supabase) {
    throw new Error('Supabase environment variables are not configured.');
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error('Not authenticated. Please sign in again.');
  }

  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${session.access_token}`,
  };
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = await authHeaders();
  const res = await fetch(path, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers ?? {}),
    },
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || `Request failed with status ${res.status}`);
  }
  return payload as T;
}

export const nimbusApi = {
  getMe: () => apiFetch<{ profile: UserProfile; tenant: TenantInfo | null }>('/api/me'),
  getHosts: () => apiFetch<HostsResponse>('/api/hosts'),
  consolidateHosts: () =>
    apiFetch<ConsolidationResultDto>('/api/hosts/consolidate', {
      method: 'POST',
    }),
  setHostPower: (hostId: string, status: 'Online' | 'Powered Off') =>
    apiFetch<{ host: { id: string; status: string } }>('/api/hosts/power', {
      method: 'PATCH',
      body: JSON.stringify({ hostId, status }),
    }),
  getHostSnapshots: (limit = 96) =>
    apiFetch<{ snapshots: UtilizationSnapshotDto[] }>(`/api/hosts/snapshots?limit=${limit}`),
  getVms: () => apiFetch<{ vms: VirtualMachineDto[] }>('/api/vms'),
  createVm: (input: {
    name: string;
    tenantId?: string;
    vcpu: number;
    ramGb: number;
    osImage: string;
  }) =>
    apiFetch<{ vm: VirtualMachineDto; policy: AllocationPolicy; explanation: string }>('/api/vms', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  transitionVm: (vmId: string, action: 'start' | 'stop' | 'restart' | 'terminate') =>
    apiFetch<{ vm: VirtualMachineDto; auto_migrated: boolean }>(`/api/vms/${vmId}`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    }),
  migrateVm: (vmId: string, targetHostId: string) =>
    apiFetch<{ vm: VirtualMachineDto; source_host_id: string; destination_host_id: string }>(
      `/api/vms/${vmId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ action: 'migrate', targetHostId }),
      }
    ),
  getTenants: () => apiFetch<{ tenants: TenantInfo[] }>('/api/tenants'),
  createTenant: (input: { name: string; slug?: string }) =>
    apiFetch<{ tenant: TenantInfo }>('/api/tenants', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getTenantBill: (tenantId: string) => apiFetch<TenantBillDto>(`/api/tenants/${tenantId}/bill`),
  getEvents: (limit = 100) => apiFetch<{ events: VmEventDto[] }>(`/api/events?limit=${limit}`),
  updatePolicy: (allocationPolicy: AllocationPolicy) =>
    apiFetch<{ allocationPolicy: AllocationPolicy; updatedAt: string }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ allocationPolicy }),
    }),
};
