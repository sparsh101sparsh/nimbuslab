import { useMemo, useState } from 'react';
import { ScrollText, Search } from 'lucide-react';
import type { VmEventDto } from '@/types/nimbus';

interface EventsViewProps {
  events: VmEventDto[];
}

function summarizeDetails(details: Record<string, unknown> | null | undefined): string {
  if (!details) return '—';
  if (typeof details.explanation === 'string') return details.explanation;
  if (typeof details.reason === 'string') return details.reason;
  if (typeof details.estimated_watts_saved === 'number') {
    return `${details.moved_count ?? 0} moved · ~${details.estimated_watts_saved} W saved`;
  }
  if (typeof details.new_policy === 'string') {
    return `${details.previous_policy ?? '—'} → ${details.new_policy}`;
  }
  if (typeof details.target_host_name === 'string') {
    return `Target: ${details.target_host_name}`;
  }
  if (details.in_place === true) return 'In-place restart (no billing gap)';
  if (typeof details.released_vcpu === 'number') {
    return `Released ${details.released_vcpu} vCPU, ${details.released_ram_gb ?? 0} GB RAM`;
  }
  return '—';
}

export function EventsView({ events }: EventsViewProps) {
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const eventTypes = ['ALL', ...Array.from(new Set(events.map((e) => e.event_type)))];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (filter !== 'ALL' && e.event_type !== filter) return false;
      if (!q) return true;
      return (
        e.event_type.toLowerCase().includes(q) ||
        (e.virtual_machines?.name || '').toLowerCase().includes(q) ||
        (e.tenants?.name || '').toLowerCase().includes(q) ||
        (e.source_host_id || '').toLowerCase().includes(q) ||
        (e.destination_host_id || '').toLowerCase().includes(q) ||
        summarizeDetails(e.details).toLowerCase().includes(q)
      );
    });
  }, [events, filter, search]);

  return (
    <div className="space-y-4">
      <div className="nimbus-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ScrollText className="h-4 w-4 text-[#d48a56]" />
          <h2 className="text-sm font-semibold text-white">
            Authoritative Event Log ({filtered.length})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#555] absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter VM, host, details..."
              className="rounded-lg border border-white/10 bg-[#050505] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#555] focus:border-[#d48a56] focus:outline-none"
            />
          </div>

          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#050505] px-3 py-1.5 text-xs font-mono text-white focus:border-[#d48a56] focus:outline-none"
          >
            {eventTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="nimbus-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#050505] text-[#888] uppercase tracking-wider font-mono">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Event Type</th>
                <th className="px-4 py-3">VM</th>
                <th className="px-4 py-3">Tenant</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">Host Path</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.map((ev) => (
                <tr key={ev.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-mono text-[#888] whitespace-nowrap">
                    {new Date(ev.occurred_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-[#d48a56] whitespace-nowrap">
                    {ev.event_type}
                  </td>
                  <td className="px-4 py-3 text-white">
                    {ev.virtual_machines?.name || (ev.vm_id ? ev.vm_id.slice(0, 8) : '—')}
                  </td>
                  <td className="px-4 py-3 text-[#ccc]">
                    {ev.tenants?.name || (ev.tenant_id ? ev.tenant_id.slice(0, 8) : 'System')}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#ccc] whitespace-nowrap">
                    {ev.previous_state || '—'} → {ev.new_state || '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#888] whitespace-nowrap">
                    {ev.source_host_id || '—'} → {ev.destination_host_id || '—'}
                  </td>
                  <td className="px-4 py-3 text-[#888] max-w-xs truncate" title={summarizeDetails(ev.details)}>
                    {summarizeDetails(ev.details)}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#666]">
                    No events found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
