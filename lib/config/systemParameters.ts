export type AllocationPolicy = 'Best-Fit' | 'First-Fit';

export type VmState = 'Running' | 'Stopped' | 'Terminated';

export type HostStatus = 'Online' | 'Powered Off' | 'Maintenance';

export interface OsImageOption {
  id: string;
  name: string;
  family: 'Linux' | 'Windows';
  version: string;
  minVcpu: number;
  minRamGb: number;
}

export const SYSTEM_PARAMETERS = {
  /** Number of simulated physical servers in the resource pool */
  PHYSICAL_HOST_COUNT: 4,

  /** Physical CPU cores per host */
  PHYSICAL_CPU_PER_HOST: 16,

  /** Physical RAM per host in GB */
  PHYSICAL_RAM_GB_PER_HOST: 32,

  /** CPU overcommit multiplier (16 * 1.5 = 24 vCPU per host) */
  CPU_OVERCOMMIT_RATIO: 1.5,

  /** Effective virtual CPU capacity per host after overcommit */
  VIRTUAL_CPU_PER_HOST: 24,

  /** RAM overcommit is strictly disallowed */
  ALLOW_RAM_OVERCOMMIT: false,

  /** Default VM placement strategy */
  DEFAULT_ALLOCATION_POLICY: 'Best-Fit' as AllocationPolicy,

  /** Supported placement strategies */
  SUPPORTED_ALLOCATION_POLICIES: ['Best-Fit', 'First-Fit'] as readonly AllocationPolicy[],

  /** Billing rates in INR (₹) */
  BILLING: {
    CPU_RATE_PER_VCPU_HOUR: 3,
    RAM_RATE_PER_GB_HOUR: 0.5,
    CURRENCY_SYMBOL: '₹',
    CURRENCY_CODE: 'INR',
    /**
     * Rounding policy:
     * Raw millisecond durations across all Running intervals are summed,
     * converted to hours (totalMs / 3_600_000), multiplied by exact rates,
     * and rounded to 2 decimal places (paise precision) only at final display/total.
     */
    ROUNDING_DECIMALS: 2,
  },

  /** Minimum and maximum single-VM request bounds (bounded by single host capacity) */
  VM_LIMITS: {
    MIN_VCPU: 1,
    MAX_VCPU: 24,
    MIN_RAM_GB: 1,
    MAX_RAM_GB: 32,
  },

  /** Estimated idle power draw per simulated physical host for consolidation metrics */
  ENERGY: {
    IDLE_WATTS_PER_HOST: 150,
    CO2_KG_PER_KWH: 0.71,
  },

  /** Seeded host definitions matching the 4 physical hosts */
  DEFAULT_HOSTS: [
    { id: 'host-1', name: 'nimbus-node-01' },
    { id: 'host-2', name: 'nimbus-node-02' },
    { id: 'host-3', name: 'nimbus-node-03' },
    { id: 'host-4', name: 'nimbus-node-04' },
  ],

  /** Simulated OS image catalogue (at least 4 required) */
  OS_IMAGES: [
    {
      id: 'ubuntu-24.04',
      name: 'Ubuntu Linux 24.04 LTS',
      family: 'Linux',
      version: '24.04 LTS',
      minVcpu: 1,
      minRamGb: 1,
    },
    {
      id: 'debian-12',
      name: 'Debian Linux 12 (Bookworm)',
      family: 'Linux',
      version: '12',
      minVcpu: 1,
      minRamGb: 1,
    },
    {
      id: 'windows-server-2022',
      name: 'Windows Server 2022 Datacenter',
      family: 'Windows',
      version: '2022',
      minVcpu: 2,
      minRamGb: 4,
    },
    {
      id: 'centos-stream-9',
      name: 'CentOS Stream 9',
      family: 'Linux',
      version: '9',
      minVcpu: 1,
      minRamGb: 1,
    },
  ] as readonly OsImageOption[],
} as const;

export function isValidOsImage(imageId: string): boolean {
  return SYSTEM_PARAMETERS.OS_IMAGES.some((img) => img.id === imageId);
}

export function getOsImageById(imageId: string): OsImageOption | undefined {
  return SYSTEM_PARAMETERS.OS_IMAGES.find((img) => img.id === imageId);
}
