# NimbusLab — Official Requirements Checklist

Extracted from **Cloud Hackathon 2026 — Problem 1: NimbusLab (3-page PDF)**.

## 1. System Parameters (Centralized in `lib/config/systemParameters.ts`)
- [x] Physical hosts: `4`
- [x] Physical CPU per host: `16` physical cores
- [x] Physical RAM per host: `32` GB
- [x] CPU overcommit ratio: `1.5` (`24` vCPU capacity per host)
- [x] RAM overcommit: NOT ALLOWED (`1.0x`, `32` GB max per host)
- [x] Default placement algorithm: `Best-Fit` (admin can switch to `First-Fit`)
- [x] Billing rates: `₹3` per vCPU-hour, `₹0.50` per GB-hour of RAM
- [x] OS image catalogue: >= 4 images (Ubuntu Linux, Debian Linux, Windows Server, CentOS Linux)

## 2. Must-Have Features
- [x] **A. Authentication & Multi-Tenancy**: Login/logout, `admin` and `tenant` roles, tenant isolation (tenant sees only own VMs & bill; admin sees all), Supabase Auth + PostgreSQL RLS (direct PostgREST mutations revoked via `002_hardening_and_bonus.sql`).
- [x] **B. Host Management Dashboard**: All 4 hosts with ID, name, physical CPU, virtual CPU (after 1.5x overcommit), used/free CPU, physical RAM, used/free RAM, allocated VM count, utilization %, host status, visual bars, computed from persistent VM state.
- [x] **C. Virtual Machine Creation**: Inputs (VM name, tenant, vCPU, RAM, OS image >= 4). Input validation, host availability check, active placement policy, persistent storage, event log entry, exact rejection reason (e.g., `"No host has 12 GB free RAM."`).
- [x] **D. VM Allocation Engine**: Separate testable backend module implementing `Best-Fit` and `First-Fit`, respecting CPU overcommit (24 vCPU) and strict RAM cap (32 GB), returning selected host and allocation explanation.
- [x] **E. VM Lifecycle Management**: States `Running`, `Stopped`, `Terminated`; operations `Create`, `Start`, `Stop`, `Restart`, `Terminate`. Stopped VM frees CPU/RAM but stays assigned to its host; restarting checks existing host capacity, auto-migrates if full and another host fits, else rejects with exact reason. Invalid transitions blocked; all transitions logged.
- [x] **F. Live VM Migration**: Admin-only, `Running` VMs only, target host capacity check, transactional resource move + VM host update + event log entry. Fails safely if target lacks capacity.
- [x] **G. Event Logging**: Persistent `vm_events` table recording create, start, stop, restart, terminate, migrate, and admin actions with event ID, VM ID, tenant ID, event type, timestamp, previous state, new state, source host, destination host. Authoritative source for billing.
- [x] **H. Metering & Billing**: Event-based billing from `Running` intervals (`start` -> `stop`/`terminate`/now). Stopped and terminated VMs do not accumulate charges. Tenant-wise & VM-wise breakdown (CPU, RAM, total), no double billing on restarts, exact millisecond summing, documented rounding policy.

## 3. Required REST API
- [x] `GET /health` -> `{ "roll_no": "...", "problem": 1, "commit": "..." }`
- [x] `GET /api/hosts`
- [x] `POST /api/vms`
- [x] `PATCH /api/vms/:id` (start, stop, restart, terminate, migrate)
- [x] `GET /api/tenants/:id/bill`

## 4. Testing (17 Automated Tests — All 14 Mandatory + Bonus/Edge Cases)
- [x] 1. Creating a valid VM
- [x] 2. Rejecting a VM when CPU capacity is insufficient
- [x] 3. Rejecting a VM when RAM capacity is insufficient
- [x] 4. Best-Fit allocation
- [x] 5. First-Fit allocation
- [x] 6. Stopping a VM releases resources
- [x] 7. Restarting a VM checks available resources
- [x] 8. Migration succeeds when destination has capacity
- [x] 9. Migration fails when destination lacks capacity
- [x] 10. Tenant A cannot access Tenant B's VMs
- [x] 11. Stopped VMs are not billed
- [x] 12. Restarted VMs have separate billing periods
- [x] 13. Billing uses official CPU and RAM rates
- [x] 14. Concurrent allocation cannot overcommit a host
- [x] 15. Bonus 1: Host consolidation packs Running VMs onto fewest hosts & computes energy saved
- [x] 16. Bonus 1: Consolidation keeps host-1 online when all VMs are stopped/terminated
- [x] 17. Billing exact millisecond summing has zero rounding drift

## 5. Deployment & Documentation
- [ ] Public GitHub repo with steady commits from `sparsh101sparsh` on `main`
- [ ] Supabase Free Postgres + Auth + RLS
- [ ] Vercel Hobby frontend + serverless API (`/health` live)
- [ ] `.env.example` (variable names only, no secrets in repo)
- [ ] Architecture diagram (PNG/PDF)
- [ ] README following Page 3 template (sections 1–8 in exact order)
- [ ] Bonus features (after all must-haves pass): Host Consolidation, Utilization Heatmap, Auto-Scaling Groups, Optional AI Sizing
