-- NimbusLab Migration 002: Security Hardening (Read-Only Direct PostgREST) +
-- Bonus 1 (Host Consolidation & Power Toggle) + Bonus 2 (Historical Utilization Heatmap)

-- ============================================================================
-- 1. SECURITY HARDENING: Close direct PostgREST mutation bypass on RLS tables
--    All mutations must flow through authenticated serverless API -> FOR UPDATE RPCs
-- ============================================================================

DROP POLICY IF EXISTS vms_insert_policy ON public.virtual_machines;
DROP POLICY IF EXISTS vms_update_policy ON public.virtual_machines;
DROP POLICY IF EXISTS hosts_update_policy ON public.hosts;
DROP POLICY IF EXISTS settings_update_policy ON public.system_settings;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
GRANT SELECT ON
  public.tenants,
  public.profiles,
  public.hosts,
  public.system_settings,
  public.virtual_machines,
  public.vm_events
TO authenticated;

-- ============================================================================
-- 2. BONUS 2: Historical Utilization Snapshots Table
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.utilization_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id text NOT NULL REFERENCES public.hosts(id) ON DELETE CASCADE,
  used_vcpu integer NOT NULL DEFAULT 0,
  used_ram_gb integer NOT NULL DEFAULT 0,
  cpu_pct numeric(5, 1) NOT NULL DEFAULT 0,
  ram_pct numeric(5, 1) NOT NULL DEFAULT 0,
  overall_pct numeric(5, 1) NOT NULL DEFAULT 0,
  host_status text NOT NULL DEFAULT 'Online',
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_util_snapshots_host_time
  ON public.utilization_snapshots(host_id, recorded_at DESC);

ALTER TABLE public.utilization_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS util_snapshots_select_policy ON public.utilization_snapshots;
CREATE POLICY util_snapshots_select_policy ON public.utilization_snapshots
  FOR SELECT TO authenticated
  USING (true);

GRANT SELECT ON public.utilization_snapshots TO authenticated;
GRANT ALL ON public.utilization_snapshots TO service_role;

-- ============================================================================
-- 3. HARDENED rpc_allocate_vm (trim + validate name bounds)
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
  v_name text := trim(coalesce(p_name, ''));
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
  IF length(v_name) < 2 OR length(v_name) > 64 THEN
    RAISE EXCEPTION 'VM name must be between 2 and 64 characters.';
  END IF;
  IF p_vcpu < 1 OR p_vcpu > 24 THEN
    RAISE EXCEPTION 'Requested vCPU (%) must be between 1 and 24.', p_vcpu;
  END IF;
  IF p_ram_gb < 1 OR p_ram_gb > 32 THEN
    RAISE EXCEPTION 'Requested RAM (% GB) must be between 1 and 32 GB.', p_ram_gb;
  END IF;

  IF p_policy IS NOT NULL AND p_policy IN ('Best-Fit', 'First-Fit') THEN
    v_policy := p_policy;
  ELSE
    SELECT allocation_policy INTO v_policy FROM public.system_settings WHERE id = 1;
    IF v_policy IS NULL THEN
      v_policy := 'Best-Fit';
    END IF;
  END IF;

  FOR v_host IN
    SELECT * FROM public.hosts ORDER BY sort_order ASC FOR UPDATE
  LOOP
    IF v_host.status <> 'Online' THEN
      CONTINUE;
    END IF;
    v_online_count := v_online_count + 1;

    SELECT COALESCE(SUM(vcpu), 0), COALESCE(SUM(ram_gb), 0)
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
    v_name, p_tenant_id, v_best_host_id, p_vcpu, p_ram_gb, p_os_image, 'Running', p_actor_id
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

-- ============================================================================
-- 4. BONUS 1: Host Power Control & Transactional Consolidation RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_set_host_power(
  p_host_id text,
  p_status text,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_host public.hosts%ROWTYPE;
  v_running_count integer;
  v_prev_status text;
BEGIN
  IF p_status NOT IN ('Online', 'Powered Off') THEN
    RAISE EXCEPTION 'Invalid host status %. Use Online or Powered Off.', p_status;
  END IF;

  SELECT * INTO v_host FROM public.hosts WHERE id = p_host_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Host % does not exist.', p_host_id;
  END IF;

  IF p_status = 'Powered Off' THEN
    SELECT COUNT(*) INTO v_running_count
    FROM public.virtual_machines
    WHERE host_id = p_host_id AND state = 'Running';

    IF v_running_count > 0 THEN
      RAISE EXCEPTION 'Cannot power off % while % Running VM(s) remain on it. Migrate or stop them first.',
        v_host.name, v_running_count;
    END IF;
  END IF;

  v_prev_status := v_host.status;
  UPDATE public.hosts
  SET status = p_status, updated_at = now()
  WHERE id = p_host_id
  RETURNING * INTO v_host;

  INSERT INTO public.vm_events (
    vm_id, tenant_id, event_type, previous_state, new_state,
    source_host_id, destination_host_id, actor_id, details
  )
  VALUES (
    NULL, NULL, 'HOST_POWER_CHANGED', v_prev_status, p_status,
    p_host_id, p_host_id, p_actor_id,
    jsonb_build_object('host_name', v_host.name)
  );

  RETURN jsonb_build_object('host', to_jsonb(v_host));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_consolidate_hosts(
  p_actor_id uuid DEFAULT NULL,
  p_idle_watts_per_host integer DEFAULT 150
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_host record;
  v_vm record;
  v_active_before integer := 0;
  v_active_after integer := 0;
  v_moved jsonb := '[]'::jsonb;
  v_powered_off jsonb := '[]'::jsonb;
  v_target_host_id text;
  v_used_cpu jsonb := '{}'::jsonb;
  v_used_ram jsonb := '{}'::jsonb;
  v_h_cpu integer;
  v_h_ram integer;
  v_host_ids text[];
  v_watts_saved integer;
  v_kwh_day numeric;
BEGIN
  -- Lock hosts in deterministic order, then all VMs
  SELECT COUNT(*) INTO v_active_before
  FROM public.hosts WHERE status = 'Online';

  PERFORM id FROM public.hosts ORDER BY sort_order ASC FOR UPDATE;
  PERFORM id FROM public.virtual_machines ORDER BY id ASC FOR UPDATE;

  SELECT array_agg(id ORDER BY sort_order ASC) INTO v_host_ids FROM public.hosts;

  -- Initialize virtual packing maps at 0
  FOR v_host IN SELECT id FROM public.hosts ORDER BY sort_order ASC LOOP
    v_used_cpu := jsonb_set(v_used_cpu, ARRAY[v_host.id], '0'::jsonb);
    v_used_ram := jsonb_set(v_used_ram, ARRAY[v_host.id], '0'::jsonb);
  END LOOP;

  -- First-Fit Decreasing packing: largest RAM/vCPU Running VMs first
  FOR v_vm IN
    SELECT * FROM public.virtual_machines
    WHERE state = 'Running'
    ORDER BY ram_gb DESC, vcpu DESC, created_at ASC
  LOOP
    v_target_host_id := NULL;
    FOR v_host IN SELECT * FROM public.hosts ORDER BY sort_order ASC LOOP
      v_h_cpu := (v_used_cpu ->> v_host.id)::integer;
      v_h_ram := (v_used_ram ->> v_host.id)::integer;
      IF v_h_cpu + v_vm.vcpu <= v_host.virtual_cpu_capacity
         AND v_h_ram + v_vm.ram_gb <= v_host.physical_ram_gb THEN
        v_target_host_id := v_host.id;
        v_used_cpu := jsonb_set(v_used_cpu, ARRAY[v_host.id], to_jsonb(v_h_cpu + v_vm.vcpu));
        v_used_ram := jsonb_set(v_used_ram, ARRAY[v_host.id], to_jsonb(v_h_ram + v_vm.ram_gb));
        EXIT;
      END IF;
    END LOOP;

    IF v_target_host_id IS NULL THEN
      RAISE EXCEPTION 'Consolidation aborted: unable to pack VM % (% vCPU, % GB RAM).',
        v_vm.name, v_vm.vcpu, v_vm.ram_gb;
    END IF;

    IF v_target_host_id <> v_vm.host_id THEN
      UPDATE public.virtual_machines
      SET host_id = v_target_host_id, updated_at = now()
      WHERE id = v_vm.id;

      INSERT INTO public.vm_events (
        vm_id, tenant_id, event_type, previous_state, new_state,
        source_host_id, destination_host_id, actor_id, details
      )
      VALUES (
        v_vm.id, v_vm.tenant_id, 'VM_MIGRATED', 'Running', 'Running',
        v_vm.host_id, v_target_host_id, p_actor_id,
        jsonb_build_object('reason', 'host_consolidation')
      );

      v_moved := v_moved || jsonb_build_object(
        'vm_id', v_vm.id,
        'vm_name', v_vm.name,
        'from_host', v_vm.host_id,
        'to_host', v_target_host_id
      );
    END IF;
  END LOOP;

  -- Bring non-empty hosts Online and mark empty hosts Powered Off
  FOR v_host IN SELECT * FROM public.hosts ORDER BY sort_order ASC LOOP
    v_h_cpu := (v_used_cpu ->> v_host.id)::integer;
    IF v_h_cpu > 0 THEN
      v_active_after := v_active_after + 1;
      IF v_host.status <> 'Online' THEN
        UPDATE public.hosts SET status = 'Online', updated_at = now() WHERE id = v_host.id;
      END IF;
    ELSE
      IF v_host.status <> 'Powered Off' THEN
        UPDATE public.hosts SET status = 'Powered Off', updated_at = now() WHERE id = v_host.id;
        INSERT INTO public.vm_events (
          vm_id, tenant_id, event_type, previous_state, new_state,
          source_host_id, destination_host_id, actor_id, details
        )
        VALUES (
          NULL, NULL, 'HOST_POWER_CHANGED', v_host.status, 'Powered Off',
          v_host.id, v_host.id, p_actor_id,
          jsonb_build_object('reason', 'host_consolidation', 'host_name', v_host.name)
        );
      END IF;
      v_powered_off := v_powered_off || to_jsonb(v_host.id);
    END IF;
  END LOOP;

  -- Keep at least host-1 Online if cluster has zero running VMs
  IF v_active_after = 0 THEN
    UPDATE public.hosts SET status = 'Online', updated_at = now() WHERE id = 'host-1';
    v_active_after := 1;
    v_powered_off := '["host-2","host-3","host-4"]'::jsonb;
  END IF;

  v_watts_saved := GREATEST(0, (jsonb_array_length(v_powered_off)) * p_idle_watts_per_host);
  v_kwh_day := round((v_watts_saved::numeric * 24) / 1000, 2);

  INSERT INTO public.vm_events (
    vm_id, tenant_id, event_type, previous_state, new_state,
    source_host_id, destination_host_id, actor_id, details
  )
  VALUES (
    NULL, NULL, 'HOST_CONSOLIDATED',
    format('%s active', v_active_before),
    format('%s active', v_active_after),
    NULL, NULL, p_actor_id,
    jsonb_build_object(
      'moved_count', jsonb_array_length(v_moved),
      'powered_off_hosts', v_powered_off,
      'estimated_watts_saved', v_watts_saved,
      'estimated_kwh_per_day_saved', v_kwh_day
    )
  );

  RETURN jsonb_build_object(
    'moved_vms', v_moved,
    'powered_off_hosts', v_powered_off,
    'active_hosts_before', v_active_before,
    'active_hosts_after', v_active_after,
    'estimated_watts_saved', v_watts_saved,
    'estimated_kwh_per_day_saved', v_kwh_day
  );
END;
$$;

-- Restrict mutating RPCs to service_role only (called via authenticated Vercel API)
REVOKE EXECUTE ON FUNCTION public.rpc_allocate_vm(text, uuid, integer, integer, text, uuid, text) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rpc_set_host_power(text, text, uuid) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rpc_consolidate_hosts(uuid, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_allocate_vm(text, uuid, integer, integer, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_set_host_power(text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_consolidate_hosts(uuid, integer) TO service_role;
