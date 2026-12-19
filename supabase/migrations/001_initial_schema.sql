-- NimbusLab Initial Schema, RLS Policies, Seed Data, and Transactional RPCs
-- Official System Parameters:
--   4 hosts | 16 physical cores | 24 vCPU (1.5x overcommit) | 32 GB RAM (no overcommit)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('admin', 'tenant')),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_tenant_required CHECK (
    role = 'admin' OR (role = 'tenant' AND tenant_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.hosts (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  physical_cpu integer NOT NULL DEFAULT 16 CHECK (physical_cpu > 0),
  virtual_cpu_capacity integer NOT NULL DEFAULT 24 CHECK (virtual_cpu_capacity >= physical_cpu),
  physical_ram_gb integer NOT NULL DEFAULT 32 CHECK (physical_ram_gb > 0),
  status text NOT NULL DEFAULT 'Online' CHECK (status IN ('Online', 'Powered Off', 'Maintenance')),
  sort_order integer NOT NULL UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.system_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  allocation_policy text NOT NULL DEFAULT 'Best-Fit' CHECK (allocation_policy IN ('Best-Fit', 'First-Fit')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.virtual_machines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  host_id text NOT NULL REFERENCES public.hosts(id) ON DELETE RESTRICT,
  vcpu integer NOT NULL CHECK (vcpu >= 1 AND vcpu <= 24),
  ram_gb integer NOT NULL CHECK (ram_gb >= 1 AND ram_gb <= 32),
  os_image text NOT NULL,
  state text NOT NULL DEFAULT 'Running' CHECK (state IN ('Running', 'Stopped', 'Terminated')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vm_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vm_id uuid REFERENCES public.virtual_machines(id) ON DELETE SET NULL,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (
    event_type IN (
      'VM_CREATED',
      'VM_STARTED',
      'VM_STOPPED',
      'VM_RESTARTED',
      'VM_TERMINATED',
      'VM_MIGRATED',
      'POLICY_CHANGED',
      'HOST_CONSOLIDATED',
      'HOST_POWER_CHANGED',
      'AUTOSCALE_TRIGGERED'
    )
  ),
  previous_state text,
  new_state text,
  source_host_id text REFERENCES public.hosts(id) ON DELETE SET NULL,
  destination_host_id text REFERENCES public.hosts(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for fast host accounting, tenant filtering, and event-log billing queries
CREATE INDEX IF NOT EXISTS idx_profiles_tenant_id ON public.profiles(tenant_id);
CREATE INDEX IF NOT EXISTS idx_vms_tenant_id ON public.virtual_machines(tenant_id);
CREATE INDEX IF NOT EXISTS idx_vms_host_state ON public.virtual_machines(host_id, state);
CREATE INDEX IF NOT EXISTS idx_vm_events_vm_time ON public.vm_events(vm_id, occurred_at ASC);
CREATE INDEX IF NOT EXISTS idx_vm_events_tenant_time ON public.vm_events(tenant_id, occurred_at ASC);
CREATE INDEX IF NOT EXISTS idx_vm_events_occurred_desc ON public.vm_events(occurred_at DESC);

-- ============================================================================
-- 2. SEED OFFICIAL HOSTS AND DEFAULT POLICY
-- ============================================================================

INSERT INTO public.hosts (id, name, physical_cpu, virtual_cpu_capacity, physical_ram_gb, status, sort_order)
VALUES
  ('host-1', 'nimbus-node-01', 16, 24, 32, 'Online', 1),
  ('host-2', 'nimbus-node-02', 16, 24, 32, 'Online', 2),
  ('host-3', 'nimbus-node-03', 16, 24, 32, 'Online', 3),
  ('host-4', 'nimbus-node-04', 16, 24, 32, 'Online', 4)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.system_settings (id, allocation_policy)
VALUES (1, 'Best-Fit')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 3. ROW LEVEL SECURITY (RLS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT tenant_id FROM public.profiles WHERE id = auth.uid();
$$;

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_machines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_events ENABLE ROW LEVEL SECURITY;

-- Tenants: admins see all; tenant users see only their own tenant
DROP POLICY IF EXISTS tenants_select_policy ON public.tenants;
CREATE POLICY tenants_select_policy ON public.tenants
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'admin'
    OR id = public.current_user_tenant_id()
  );

-- Profiles: admins see all; users see their own profile
DROP POLICY IF EXISTS profiles_select_policy ON public.profiles;
CREATE POLICY profiles_select_policy ON public.profiles
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'admin'
    OR id = auth.uid()
  );

-- Hosts: all authenticated users can view hosts; only admins can update hosts
DROP POLICY IF EXISTS hosts_select_policy ON public.hosts;
CREATE POLICY hosts_select_policy ON public.hosts
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS hosts_update_policy ON public.hosts;
CREATE POLICY hosts_update_policy ON public.hosts
  FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- System settings: authenticated users can read; only admins can update
DROP POLICY IF EXISTS settings_select_policy ON public.system_settings;
CREATE POLICY settings_select_policy ON public.system_settings
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS settings_update_policy ON public.system_settings;
CREATE POLICY settings_update_policy ON public.system_settings
  FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- Virtual machines: strict tenant isolation
DROP POLICY IF EXISTS vms_select_policy ON public.virtual_machines;
CREATE POLICY vms_select_policy ON public.virtual_machines
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'admin'
    OR tenant_id = public.current_user_tenant_id()
  );

DROP POLICY IF EXISTS vms_insert_policy ON public.virtual_machines;
CREATE POLICY vms_insert_policy ON public.virtual_machines
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'admin'
    OR tenant_id = public.current_user_tenant_id()
  );

DROP POLICY IF EXISTS vms_update_policy ON public.virtual_machines;
CREATE POLICY vms_update_policy ON public.virtual_machines
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'admin'
    OR tenant_id = public.current_user_tenant_id()
  )
  WITH CHECK (
    public.current_user_role() = 'admin'
    OR tenant_id = public.current_user_tenant_id()
  );

-- VM events: strict tenant isolation
DROP POLICY IF EXISTS vm_events_select_policy ON public.vm_events;
CREATE POLICY vm_events_select_policy ON public.vm_events
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'admin'
    OR tenant_id = public.current_user_tenant_id()
  );

-- ============================================================================
-- 4. TRANSACTIONAL RPCs FOR CONCURRENCY-SAFE ALLOCATION, LIFECYCLE & MIGRATION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_allocate_vm(
  p_name text,
  p_tenant_id uuid,
  p_vcpu integer,
  p_ram_gb integer,
  p_os_image text,
  p_actor_id uuid DEFAULT NULL,
  p_policy text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_policy text;
  v_host record;
  v_best_host_id text;
  v_best_host_name text;
  v_best_score numeric := 999999;
  v_score numeric;
  v_used_cpu integer;
  v_used_ram integer;
  v_free_cpu integer;
  v_free_ram integer;
  v_online_count integer := 0;
  v_cpu_fit_count integer := 0;
  v_ram_fit_count integer := 0;
  v_vm_row public.virtual_machines%ROWTYPE;
  v_reason text;
BEGIN
  -- Validate inputs
  IF p_vcpu < 1 OR p_vcpu > 24 THEN
    RAISE EXCEPTION 'Requested vCPU (%) must be between 1 and 24.', p_vcpu;
  END IF;
  IF p_ram_gb < 1 OR p_ram_gb > 32 THEN
    RAISE EXCEPTION 'Requested RAM (% GB) must be between 1 and 32 GB.', p_ram_gb;
  END IF;

  -- Determine active policy
  IF p_policy IS NOT NULL AND p_policy IN ('Best-Fit', 'First-Fit') THEN
    v_policy := p_policy;
  ELSE
    SELECT allocation_policy INTO v_policy FROM public.system_settings WHERE id = 1;
    IF v_policy IS NULL THEN
      v_policy := 'Best-Fit';
    END IF;
  END IF;

  -- Lock all hosts in deterministic order to prevent concurrent overcommit
  FOR v_host IN
    SELECT * FROM public.hosts ORDER BY sort_order ASC FOR UPDATE
  LOOP
    IF v_host.status <> 'Online' THEN
      CONTINUE;
    END IF;
    v_online_count := v_online_count + 1;

    SELECT
      COALESCE(SUM(vcpu), 0),
      COALESCE(SUM(ram_gb), 0)
    INTO v_used_cpu, v_used_ram
    FROM public.virtual_machines
    WHERE host_id = v_host.id AND state = 'Running';

    v_free_cpu := v_host.virtual_cpu_capacity - v_used_cpu;
    v_free_ram := v_host.physical_ram_gb - v_used_ram;

    IF v_free_cpu >= p_vcpu THEN
      v_cpu_fit_count := v_cpu_fit_count + 1;
    END IF;
    IF v_free_ram >= p_ram_gb THEN
      v_ram_fit_count := v_ram_fit_count + 1;
    END IF;

    IF v_free_cpu >= p_vcpu AND v_free_ram >= p_ram_gb THEN
      IF v_policy = 'First-Fit' THEN
        IF v_best_host_id IS NULL THEN
          v_best_host_id := v_host.id;
          v_best_host_name := v_host.name;
        END IF;
      ELSE
        -- Best-Fit: normalized remaining capacity after placement (lower is tighter fit)
        v_score := ((v_free_cpu - p_vcpu)::numeric / v_host.virtual_cpu_capacity::numeric)
                 + ((v_free_ram - p_ram_gb)::numeric / v_host.physical_ram_gb::numeric);
        IF v_score < v_best_score THEN
          v_best_score := v_score;
          v_best_host_id := v_host.id;
          v_best_host_name := v_host.name;
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF v_best_host_id IS NULL THEN
    IF v_online_count = 0 THEN
      RAISE EXCEPTION 'No online physical hosts are available.';
    ELSIF v_ram_fit_count = 0 THEN
      RAISE EXCEPTION 'No host has % GB free RAM.', p_ram_gb;
    ELSIF v_cpu_fit_count = 0 THEN
      RAISE EXCEPTION 'No host has % free vCPU.', p_vcpu;
    ELSE
      RAISE EXCEPTION 'No single host has both % free vCPU and % GB free RAM.', p_vcpu, p_ram_gb;
    END IF;
  END IF;

  INSERT INTO public.virtual_machines (
    name, tenant_id, host_id, vcpu, ram_gb, os_image, state, created_by
  )
  VALUES (
    p_name, p_tenant_id, v_best_host_id, p_vcpu, p_ram_gb, p_os_image, 'Running', p_actor_id
  )
  RETURNING * INTO v_vm_row;

  v_reason := format(
    'Placed on %s (%s) using %s policy (%s vCPU, %s GB RAM).',
    v_best_host_name, v_best_host_id, v_policy, p_vcpu, p_ram_gb
  );

  INSERT INTO public.vm_events (
    vm_id, tenant_id, event_type, previous_state, new_state,
    source_host_id, destination_host_id, actor_id, details
  )
  VALUES (
    v_vm_row.id, p_tenant_id, 'VM_CREATED', NULL, 'Running',
    NULL, v_best_host_id, p_actor_id,
    jsonb_build_object(
      'policy', v_policy,
      'vcpu', p_vcpu,
      'ram_gb', p_ram_gb,
      'os_image', p_os_image,
      'explanation', v_reason
    )
  );

  RETURN jsonb_build_object(
    'vm', to_jsonb(v_vm_row),
    'policy', v_policy,
    'explanation', v_reason
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_transition_vm(
  p_vm_id uuid,
  p_action text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vm public.virtual_machines%ROWTYPE;
  v_policy text;
  v_host record;
  v_used_cpu integer;
  v_used_ram integer;
  v_free_cpu integer;
  v_free_ram integer;
  v_target_host_id text;
  v_target_host_name text;
  v_best_score numeric := 999999;
  v_score numeric;
  v_auto_migrated boolean := false;
  v_event_type text;
  v_prev_state text;
  v_new_state text;
  v_source_host_id text;
BEGIN
  -- Lock hosts first in deterministic order, then lock the VM to prevent deadlocks
  PERFORM id FROM public.hosts ORDER BY sort_order ASC FOR UPDATE;

  SELECT * INTO v_vm FROM public.virtual_machines WHERE id = p_vm_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Virtual machine % not found.', p_vm_id;
  END IF;

  v_prev_state := v_vm.state;
  v_source_host_id := v_vm.host_id;

  IF p_action = 'stop' THEN
    IF v_vm.state <> 'Running' THEN
      RAISE EXCEPTION 'Cannot stop VM in % state. Only Running VMs can be stopped.', v_vm.state;
    END IF;

    UPDATE public.virtual_machines
    SET state = 'Stopped', updated_at = now()
    WHERE id = v_vm.id
    RETURNING * INTO v_vm;

    INSERT INTO public.vm_events (
      vm_id, tenant_id, event_type, previous_state, new_state,
      source_host_id, destination_host_id, actor_id, details
    )
    VALUES (
      v_vm.id, v_vm.tenant_id, 'VM_STOPPED', v_prev_state, 'Stopped',
      v_vm.host_id, v_vm.host_id, p_actor_id,
      jsonb_build_object('released_vcpu', v_vm.vcpu, 'released_ram_gb', v_vm.ram_gb)
    );

    RETURN jsonb_build_object('vm', to_jsonb(v_vm), 'auto_migrated', false);

  ELSIF p_action = 'terminate' THEN
    IF v_vm.state = 'Terminated' THEN
      RAISE EXCEPTION 'Virtual machine is already Terminated.';
    END IF;

    UPDATE public.virtual_machines
    SET state = 'Terminated', updated_at = now()
    WHERE id = v_vm.id
    RETURNING * INTO v_vm;

    INSERT INTO public.vm_events (
      vm_id, tenant_id, event_type, previous_state, new_state,
      source_host_id, destination_host_id, actor_id, details
    )
    VALUES (
      v_vm.id, v_vm.tenant_id, 'VM_TERMINATED', v_prev_state, 'Terminated',
      v_vm.host_id, v_vm.host_id, p_actor_id,
      jsonb_build_object('vcpu', v_vm.vcpu, 'ram_gb', v_vm.ram_gb)
    );

    RETURN jsonb_build_object('vm', to_jsonb(v_vm), 'auto_migrated', false);

  ELSIF p_action IN ('start', 'restart') THEN
    IF v_vm.state = 'Terminated' THEN
      RAISE EXCEPTION 'Cannot % a Terminated virtual machine.', p_action;
    END IF;

    IF p_action = 'start' AND v_vm.state = 'Running' THEN
      RAISE EXCEPTION 'Virtual machine is already Running.';
    END IF;

    -- Running -> Restart stays Running on current host
    IF p_action = 'restart' AND v_vm.state = 'Running' THEN
      UPDATE public.virtual_machines SET updated_at = now() WHERE id = v_vm.id RETURNING * INTO v_vm;

      INSERT INTO public.vm_events (
        vm_id, tenant_id, event_type, previous_state, new_state,
        source_host_id, destination_host_id, actor_id, details
      )
      VALUES (
        v_vm.id, v_vm.tenant_id, 'VM_RESTARTED', 'Running', 'Running',
        v_vm.host_id, v_vm.host_id, p_actor_id,
        jsonb_build_object('in_place', true)
      );

      RETURN jsonb_build_object('vm', to_jsonb(v_vm), 'auto_migrated', false);
    END IF;

    -- Stopped -> Running (start or restart): check existing host first
    SELECT * INTO v_host FROM public.hosts WHERE id = v_vm.host_id;
    SELECT COALESCE(SUM(vcpu), 0), COALESCE(SUM(ram_gb), 0)
    INTO v_used_cpu, v_used_ram
    FROM public.virtual_machines
    WHERE host_id = v_vm.host_id AND state = 'Running';

    v_free_cpu := v_host.virtual_cpu_capacity - v_used_cpu;
    v_free_ram := v_host.physical_ram_gb - v_used_ram;

    IF v_host.status = 'Online' AND v_free_cpu >= v_vm.vcpu AND v_free_ram >= v_vm.ram_gb THEN
      v_target_host_id := v_vm.host_id;
    ELSE
      -- Existing host is full or offline: attempt automatic migration using active policy
      SELECT allocation_policy INTO v_policy FROM public.system_settings WHERE id = 1;
      IF v_policy IS NULL THEN v_policy := 'Best-Fit'; END IF;

      FOR v_host IN SELECT * FROM public.hosts WHERE id <> v_vm.host_id ORDER BY sort_order ASC LOOP
        IF v_host.status <> 'Online' THEN CONTINUE; END IF;

        SELECT COALESCE(SUM(vcpu), 0), COALESCE(SUM(ram_gb), 0)
        INTO v_used_cpu, v_used_ram
        FROM public.virtual_machines
        WHERE host_id = v_host.id AND state = 'Running';

        v_free_cpu := v_host.virtual_cpu_capacity - v_used_cpu;
        v_free_ram := v_host.physical_ram_gb - v_used_ram;

        IF v_free_cpu >= v_vm.vcpu AND v_free_ram >= v_vm.ram_gb THEN
          IF v_policy = 'First-Fit' THEN
            IF v_target_host_id IS NULL THEN
              v_target_host_id := v_host.id;
              v_target_host_name := v_host.name;
            END IF;
          ELSE
            v_score := ((v_free_cpu - v_vm.vcpu)::numeric / v_host.virtual_cpu_capacity::numeric)
                     + ((v_free_ram - v_vm.ram_gb)::numeric / v_host.physical_ram_gb::numeric);
            IF v_score < v_best_score THEN
              v_best_score := v_score;
              v_target_host_id := v_host.id;
              v_target_host_name := v_host.name;
            END IF;
          END IF;
        END IF;
      END LOOP;

      IF v_target_host_id IS NULL THEN
        RAISE EXCEPTION 'Cannot % VM: existing host % lacks % vCPU / % GB RAM and no other host has sufficient capacity.',
          p_action, v_vm.host_id, v_vm.vcpu, v_vm.ram_gb;
      END IF;

      v_auto_migrated := true;
    END IF;

    UPDATE public.virtual_machines
    SET state = 'Running', host_id = v_target_host_id, updated_at = now()
    WHERE id = v_vm.id
    RETURNING * INTO v_vm;

    IF v_auto_migrated THEN
      INSERT INTO public.vm_events (
        vm_id, tenant_id, event_type, previous_state, new_state,
        source_host_id, destination_host_id, actor_id, details
      )
      VALUES (
        v_vm.id, v_vm.tenant_id, 'VM_MIGRATED', v_prev_state, v_prev_state,
        v_source_host_id, v_target_host_id, p_actor_id,
        jsonb_build_object('reason', 'auto_migration_on_restart', 'target_host', v_target_host_name)
      );
    END IF;

    v_event_type := CASE WHEN p_action = 'restart' THEN 'VM_RESTARTED' ELSE 'VM_STARTED' END;
    v_new_state := 'Running';

    INSERT INTO public.vm_events (
      vm_id, tenant_id, event_type, previous_state, new_state,
      source_host_id, destination_host_id, actor_id, details
    )
    VALUES (
      v_vm.id, v_vm.tenant_id, v_event_type, v_prev_state, v_new_state,
      v_source_host_id, v_target_host_id, p_actor_id,
      jsonb_build_object('auto_migrated', v_auto_migrated)
    );

    RETURN jsonb_build_object('vm', to_jsonb(v_vm), 'auto_migrated', v_auto_migrated);

  ELSE
    RAISE EXCEPTION 'Unsupported VM lifecycle action: %', p_action;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_migrate_vm(
  p_vm_id uuid,
  p_target_host_id text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vm public.virtual_machines%ROWTYPE;
  v_target public.hosts%ROWTYPE;
  v_used_cpu integer;
  v_used_ram integer;
  v_free_cpu integer;
  v_free_ram integer;
  v_source_host_id text;
BEGIN
  -- Lock hosts in deterministic order, then VM
  PERFORM id FROM public.hosts ORDER BY sort_order ASC FOR UPDATE;

  SELECT * INTO v_vm FROM public.virtual_machines WHERE id = p_vm_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Virtual machine % not found.', p_vm_id;
  END IF;

  IF v_vm.state <> 'Running' THEN
    RAISE EXCEPTION 'Only Running VMs can be live migrated. Current state: %.', v_vm.state;
  END IF;

  IF v_vm.host_id = p_target_host_id THEN
    RAISE EXCEPTION 'VM is already running on host %.', p_target_host_id;
  END IF;

  SELECT * INTO v_target FROM public.hosts WHERE id = p_target_host_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target host % does not exist.', p_target_host_id;
  END IF;

  IF v_target.status <> 'Online' THEN
    RAISE EXCEPTION 'Target host % is %, not Online.', v_target.name, v_target.status;
  END IF;

  SELECT COALESCE(SUM(vcpu), 0), COALESCE(SUM(ram_gb), 0)
  INTO v_used_cpu, v_used_ram
  FROM public.virtual_machines
  WHERE host_id = v_target.id AND state = 'Running';

  v_free_cpu := v_target.virtual_cpu_capacity - v_used_cpu;
  v_free_ram := v_target.physical_ram_gb - v_used_ram;

  IF v_free_ram < v_vm.ram_gb THEN
    RAISE EXCEPTION 'Migration failed: host % only has % GB free RAM (needs % GB).',
      v_target.name, v_free_ram, v_vm.ram_gb;
  END IF;

  IF v_free_cpu < v_vm.vcpu THEN
    RAISE EXCEPTION 'Migration failed: host % only has % free vCPU (needs % vCPU).',
      v_target.name, v_free_cpu, v_vm.vcpu;
  END IF;

  v_source_host_id := v_vm.host_id;

  UPDATE public.virtual_machines
  SET host_id = p_target_host_id, updated_at = now()
  WHERE id = v_vm.id
  RETURNING * INTO v_vm;

  INSERT INTO public.vm_events (
    vm_id, tenant_id, event_type, previous_state, new_state,
    source_host_id, destination_host_id, actor_id, details
  )
  VALUES (
    v_vm.id, v_vm.tenant_id, 'VM_MIGRATED', 'Running', 'Running',
    v_source_host_id, p_target_host_id, p_actor_id,
    jsonb_build_object(
      'vcpu', v_vm.vcpu,
      'ram_gb', v_vm.ram_gb,
      'target_host_name', v_target.name
    )
  );

  RETURN jsonb_build_object('vm', to_jsonb(v_vm), 'source_host_id', v_source_host_id, 'destination_host_id', p_target_host_id);
END;
$$;
