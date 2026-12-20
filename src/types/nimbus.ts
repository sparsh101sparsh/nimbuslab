import type { AllocationPolicy, HostStatus, VmState } from '@lib/config/systemParameters';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'tenant';
  tenant_id: string | null;
}

export interface TenantInfo {
  id: string;
  name: string;
  slug: string;
  created_at?: string;
}

export interface HostUtilizationDto {
  id: string;
  name: string;
  physicalCpu: number;
  virtualCpuCapacity: number;
  physicalRamGb: number;
  status: HostStatus;
  sortOrder: number;
  usedCpu: number;
  freeCpu: number;
  usedRamGb: number;
  freeRamGb: number;
  allocatedVmCount: number;
  runningVmCount: number;
  stoppedVmCount: number;
  cpuUtilizationPct: number;
  ramUtilizationPct: number;
  overallUtilizationPct: number;
}

export interface HostsResponse {
  allocationPolicy: AllocationPolicy;
  hosts: HostUtilizationDto[];
}

export interface VirtualMachineDto {
  id: string;
  name: string;
  tenant_id: string;
  host_id: string;
  vcpu: number;
  ram_gb: number;
  os_image: string;
  state: VmState;
  created_at: string;
  updated_at: string;
  tenants?: { name: string; slug: string } | null;
  hosts?: { name: string } | null;
}

export interface VmEventDto {
  id: string;
  vm_id: string | null;
  tenant_id: string | null;
  event_type: string;
  previous_state: string | null;
  new_state: string | null;
  source_host_id: string | null;
  destination_host_id: string | null;
  occurred_at: string;
  details: Record<string, unknown>;
  virtual_machines?: { name: string } | null;
  tenants?: { name: string } | null;
}

export interface RunningIntervalDto {
  startedAt: string;
  endedAt: string;
  isActive: boolean;
  durationSeconds: number;
  durationHours: number;
  cpuCharge: number;
  ramCharge: number;
  totalCharge: number;
}

export interface VmBillDto {
  vmId: string;
  vmName: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  currentState: VmState;
  runningSeconds: number;
  runningHours: number;
  cpuCharge: number;
  ramCharge: number;
  totalCharge: number;
  intervals: RunningIntervalDto[];
}

export interface UtilizationSnapshotDto {
  id: string;
  host_id: string;
  used_vcpu: number;
  used_ram_gb: number;
  cpu_pct: number;
  ram_pct: number;
  overall_pct: number;
  host_status: string;
  recorded_at: string;
}

export interface ConsolidationResultDto {
  moved_vms: Array<{
    vm_id: string;
    vm_name: string;
    from_host: string;
    to_host: string;
  }>;
  powered_off_hosts: string[];
  active_hosts_before: number;
  active_hosts_after: number;
  estimated_watts_saved: number;
  estimated_kwh_per_day_saved: number;
}

export interface TenantBillDto {
  tenant: TenantInfo;
  tenantId: string;
  asOf: string;
  rates: {
    cpuPerVcpuHour: number;
    ramPerGbHour: number;
    currency: string;
    roundingPolicy: string;
  };
  totalRunningHours: number;
  cpuCharge: number;
  ramCharge: number;
  totalCharge: number;
  vms: VmBillDto[];
}
