import { useCallback, useEffect, useState } from 'react';
import { Loader2, LogOut, RefreshCw } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { AllocationPolicy, SYSTEM_PARAMETERS } from '@lib/config/systemParameters';
import { supabase } from '@/lib/supabaseClient';
import { nimbusApi } from '@/lib/api';
import type {
  HostUtilizationDto,
  TenantBillDto,
  TenantInfo,
  UserProfile,
  UtilizationSnapshotDto,
  VirtualMachineDto,
  VmEventDto,
} from '@/types/nimbus';
import { AmbientGrid } from '@/components/AmbientGrid';
import { LoginView } from '@/components/LoginView';
import { OverviewView } from '@/components/OverviewView';
import { VmsView } from '@/components/VmsView';
import { HostsView } from '@/components/HostsView';
import { TenantsView } from '@/components/TenantsView';
import { BillingView } from '@/components/BillingView';
import { EventsView } from '@/components/EventsView';
import { SettingsView } from '@/components/SettingsView';

type NavTab = 'overview' | 'vms' | 'hosts' | 'tenants' | 'billing' | 'events' | 'settings';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [hosts, setHosts] = useState<HostUtilizationDto[]>([]);
  const [snapshots, setSnapshots] = useState<UtilizationSnapshotDto[]>([]);
  const [allocationPolicy, setAllocationPolicy] = useState<AllocationPolicy>(
    SYSTEM_PARAMETERS.DEFAULT_ALLOCATION_POLICY
  );
  const [vms, setVms] = useState<VirtualMachineDto[]>([]);
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [events, setEvents] = useState<VmEventDto[]>([]);
  const [bills, setBills] = useState<TenantBillDto[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const loadConsoleData = useCallback(async () => {
    if (!session) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const [meRes, hostsRes, snapshotsRes, vmsRes, tenantsRes, eventsRes] = await Promise.all([
        nimbusApi.getMe(),
        nimbusApi.getHosts(),
        nimbusApi.getHostSnapshots(128).catch(() => ({ snapshots: [] as UtilizationSnapshotDto[] })),
        nimbusApi.getVms(),
        nimbusApi.getTenants(),
        nimbusApi.getEvents(120),
      ]);

      const targetTenantIds =
        meRes.profile.role === 'admin'
          ? tenantsRes.tenants.map((t) => t.id)
          : meRes.profile.tenant_id
            ? [meRes.profile.tenant_id]
            : [];

      const billResults = await Promise.all(
        targetTenantIds.map((id) => nimbusApi.getTenantBill(id))
      );

      // Commit all console slices together so Overview never flashes ₹0.00 while bills load
      setProfile(meRes.profile);
      setHosts(hostsRes.hosts);
      setSnapshots(snapshotsRes.snapshots);
      setAllocationPolicy(hostsRes.allocationPolicy);
      setVms(vmsRes.vms);
      setTenants(tenantsRes.tenants);
      setEvents(eventsRes.events);
      setBills(billResults);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load console data.';
      if (/expired|invalid.*token|not authenticated/i.test(msg)) {
        await supabase?.auth.signOut();
        return;
      }
      setDataError(msg);
    } finally {
      setLoadingData(false);
    }
  }, [session]);

  useEffect(() => {
    if (session) {
      loadConsoleData();
    } else {
      setProfile(null);
      setHosts([]);
      setSnapshots([]);
      setVms([]);
      setTenants([]);
      setEvents([]);
      setBills([]);
    }
  }, [session, loadConsoleData]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#050505] flex items-center justify-center text-[#888]">
        <Loader2 className="h-5 w-5 animate-spin text-[#d48a56]" />
      </div>
    );
  }

  if (!session) {
    return <LoginView />;
  }

  const totalBillingInr = bills.reduce((sum, b) => sum + b.totalCharge, 0);

  const navItems: { id: NavTab; label: string }[] = [
    { id: 'overview', label: 'overview' },
    { id: 'vms', label: 'compute' },
    { id: 'hosts', label: 'hosts' },
    { id: 'tenants', label: 'tenants' },
    { id: 'billing', label: 'billing' },
    { id: 'events', label: 'events' },
    { id: 'settings', label: 'settings' },
  ];

  return (
    <div className="min-h-screen bg-[#050505] text-white relative overflow-x-hidden">
      <AmbientGrid />

      <header className="nimbus-nav">
        <div className="flex items-center gap-2 font-mono text-xs font-bold tracking-[3px] text-white shrink-0">
          <span className="prompt-glow">&gt;</span>
          <span>NIMBUSLAB</span>
        </div>

        <nav className="hidden lg:flex items-center gap-6">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`nimbus-nav-link ${activeTab === item.id ? 'active' : ''}`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {profile && (
            <span className="hidden sm:inline font-mono text-[11px] tracking-[1.5px] uppercase text-[#d48a56]">
              {profile.role}
            </span>
          )}
          <button
            onClick={loadConsoleData}
            disabled={loadingData}
            title="Refresh"
            className="p-2 rounded-md border border-white/10 bg-[#0f0f0f]/80 hover:border-[#d48a56]/40 text-[#ccc] disabled:opacity-50 transition"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin text-[#d48a56]' : ''}`}
            />
          </button>
          <button
            onClick={() => supabase?.auth.signOut()}
            title="Sign out"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/10 bg-[#0f0f0f]/80 hover:border-[#d48a56]/40 font-mono text-[11px] uppercase tracking-[1.5px] text-[#ccc] transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      <div className="lg:hidden relative z-20 pt-[66px] px-4 flex gap-4 overflow-x-auto border-b border-white/5 bg-[#050505]/90">
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={`nimbus-nav-link whitespace-nowrap py-3 ${
              activeTab === item.id ? 'active' : ''
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <main className="relative z-10 max-w-6xl mx-auto px-5 md:px-10 pt-8 lg:pt-28 pb-16 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-white/5">
          <div>
            <p className="font-mono text-[11px] font-bold tracking-[3px] text-[#d48a56] uppercase">
              &gt; {activeTab}
            </p>
            <h1 className="text-2xl font-mono font-bold tracking-[3px] text-white mt-1 uppercase">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>
          <div className="font-mono text-[11px] tracking-[1.5px] text-[#888] uppercase">
            policy: <span className="text-[#d48a56] font-bold">{allocationPolicy}</span>
          </div>
        </div>

        {dataError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            {dataError}
          </div>
        )}

        {!profile && loadingData ? (
          <div className="nimbus-card p-12 flex items-center justify-center gap-3 text-sm text-[#888]">
            <Loader2 className="h-5 w-5 animate-spin text-[#d48a56]" />
            Loading NimbusLab control plane...
          </div>
        ) : profile ? (
          <>
            {activeTab === 'overview' && (
              <OverviewView
                hosts={hosts}
                vms={vms}
                events={events}
                totalBillingInr={totalBillingInr}
                bills={bills}
                allocationPolicy={allocationPolicy}
              />
            )}
            {activeTab === 'vms' && (
              <VmsView
                profile={profile}
                vms={vms}
                hosts={hosts}
                tenants={tenants}
                allocationPolicy={allocationPolicy}
                onRefresh={loadConsoleData}
              />
            )}
            {activeTab === 'hosts' && (
              <HostsView
                profile={profile}
                hosts={hosts}
                snapshots={snapshots}
                allocationPolicy={allocationPolicy}
                onRefresh={loadConsoleData}
              />
            )}
            {activeTab === 'tenants' && (
              <TenantsView
                profile={profile}
                tenants={tenants}
                vms={vms}
                onRefresh={loadConsoleData}
              />
            )}
            {activeTab === 'billing' && <BillingView bills={bills} />}
            {activeTab === 'events' && <EventsView events={events} />}
            {activeTab === 'settings' && (
              <SettingsView
                profile={profile}
                allocationPolicy={allocationPolicy}
                onRefresh={loadConsoleData}
              />
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
