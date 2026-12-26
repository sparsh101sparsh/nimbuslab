# NimbusLab

Multi-tenant mini-IaaS cloud management console built for **Fundamental Cloud Computing (25VA302) — Cloud Hackathon 2026 (Problem 1)**.

![NimbusLab Overview](docs/screenshots/03-overview-kpis.png)

---

## 1. Project Overview
- **Project Name:** NimbusLab
- **Student Name:** Sparsh Singh
- **University Roll Number:** `2500320101179`
- **Problem Chosen:** Problem 1 — NimbusLab (Mini-IaaS Console)
- **Live App:** https://nimbuslab-ten.vercel.app
- **Health Endpoint:** https://nimbuslab-ten.vercel.app/health
- **Summary:** Multi-tenant mini-IaaS cloud console for simulated VM placement, lifecycle, live migration, and event-based billing.

---

## 2. System Parameters
All system parameters live in one centralized config file: [`lib/config/systemParameters.ts`](lib/config/systemParameters.ts). Nothing is hardcoded across views or API handlers.

| Parameter | Official Value | Config Key |
| :--- | :--- | :--- |
| Physical hosts | `4` (`nimbus-node-01` .. `nimbus-node-04`) | `SYSTEM_PARAMETERS.PHYSICAL_HOST_COUNT` |
| Physical CPU per host | `16` physical cores | `SYSTEM_PARAMETERS.PHYSICAL_CPU_PER_HOST` |
| Physical RAM per host | `32` GB | `SYSTEM_PARAMETERS.PHYSICAL_RAM_GB_PER_HOST` |
| CPU overcommit ratio | `1.5` (`24` vCPU capacity per host) | `SYSTEM_PARAMETERS.CPU_OVERCOMMIT_RATIO` / `VIRTUAL_CPU_PER_HOST` |
| RAM overcommit | `NOT ALLOWED` (`32` GB strict cap) | `SYSTEM_PARAMETERS.ALLOW_RAM_OVERCOMMIT` |
| Default placement | `Best-Fit` (admin can switch to `First-Fit`) | `SYSTEM_PARAMETERS.DEFAULT_ALLOCATION_POLICY` |
| Billing rate | `₹3` per vCPU-hour and `₹0.50` per GB-hour of RAM | `SYSTEM_PARAMETERS.BILLING` |
| OS catalogue | Ubuntu 24.04 LTS, Debian 12 Bookworm, Windows Server 2022 Datacenter, CentOS Stream 9 | `SYSTEM_PARAMETERS.OS_IMAGES` |

---

## 3. Technical Architecture

![NimbusLab Architecture](docs/architecture.png)

| Layer | Technology | Hosting Platform | Service Model | Why Chosen |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend (UI)** | React 18, TypeScript, Vite, Tailwind CSS, Recharts | **Vercel Hobby** (Global Edge CDN) | **PaaS** (Static Edge Hosting) | Fast SPA delivery, zero server management, automatic GitHub CI/CD. |
| **Backend (API)** | Node.js, TypeScript REST API | **Vercel Serverless Functions** | **FaaS / PaaS** (Serverless Compute) | Stateless per-request scaling, zero idle cost, native `/api/*` and `/health` routing. |
| **Database & Auth** | PostgreSQL 17, Supabase Auth, Row Level Security (RLS) | **Supabase Free** (`ap-southeast-2`) | **BaaS / DBaaS** (Managed Postgres & Auth) | Persistent storage across redeploys, DB-level tenant isolation via RLS, and `FOR UPDATE` transactional RPCs to prevent concurrent overcommit. |
| **Source Control** | Git & GitHub | **GitHub Free** (Public Repo) | **SaaS** | Version control, commit history verified by `/health`, and automated Vercel deploys. |

### Key Engineering Decisions
- **Read-only browser access to Postgres:** `002_hardening_and_bonus.sql` revokes direct `INSERT` / `UPDATE` / `DELETE` / `TRUNCATE` from `anon` and `authenticated` roles. Every mutation runs through an authenticated serverless API route into a `SELECT ... FOR UPDATE` PL/pgSQL RPC.
- **Event-log derived billing:** Bills are never calculated from VM creation timestamps. `lib/billing/billing.ts` walks immutable `vm_events` rows in chronological order, sums raw `Running` milliseconds, charges `₹3/vCPU-hr` and `₹0.50/GB-hr`, and rounds once at output so `total === round2(cpu + ram)`.
- **Bonus features included:**
  - **Host Consolidation (Bonus 1):** First-Fit Decreasing bin packing packs Running VMs onto fewer nodes, powers off idle hosts (`host-1` remains online if all VMs are idle), and reports estimated Watts / kWh saved.
  - **Utilization Heatmap Over Time (Bonus 2):** `utilization_snapshots` records cluster utilization on allocation, lifecycle, migration, and consolidation events.

### Console Walkthrough & Screenshots

#### Sign-In & Evaluator Credentials
The `> CREDENTIALS` popover appears strictly on the Sign-In navbar (never inside the signed-in console header) so evaluators can fill or copy sandbox logins in one click.

| Sign-In Screen | Credentials Popover |
| :---: | :---: |
| ![Sign-In Screen](docs/screenshots/01-login.png) | ![Credentials Popover](docs/screenshots/02-credentials.png) |

#### Overview & Resource Visualization
Cluster KPIs (physical hosts, active/running/stopped VMs, CPU/RAM usage, live event-based billing), a per-node copper Resource Density Matrix, and Recharts host utilization bars.

| Overview KPIs | Density Matrix & Host Chart |
| :---: | :---: |
| ![Overview KPIs](docs/screenshots/03-overview-kpis.png) | ![Overview Charts](docs/screenshots/04-overview-charts.png) |

#### Compute / Virtual Machines
Provision VMs with live `₹/hr` estimates and host free headroom pills, filter by state or search query, and run lifecycle actions (`Start`, `Stop`, `Restart`, `Migrate`, `Terminate`). Stopping a VM releases CPU and RAM while keeping its assigned host.

| Provision VM Form | VM Table & Lifecycle Controls |
| :---: | :---: |
| ![Provision VM](docs/screenshots/05-compute-provision.png) | ![Virtual Machines Table](docs/screenshots/06-compute-vms.png) |

#### Physical Hosts & Utilization Heatmap (Bonus 1 & 2)
All four simulated nodes (`16` physical cores / `24` vCPU at `1.5×` overcommit, `32` GB strict RAM cap), host consolidation controls, power toggles, and historical utilization snapshots.

| 4 Physical Nodes | Utilization Heatmap Over Time |
| :---: | :---: |
| ![Physical Hosts](docs/screenshots/07-hosts.png) | ![Utilization Heatmap](docs/screenshots/08-hosts-heatmap.png) |

#### Event-Based Billing & Authoritative Audit Log
Tenant-wise and VM-wise invoices calculated strictly over `Running` intervals (expandable per VM), backed by the immutable `vm_events` audit log.

| Billing & Expanded Running Intervals | Authoritative Event Log |
| :---: | :---: |
| ![Billing](docs/screenshots/09-billing.png) | ![Events](docs/screenshots/10-events.png) |

#### Policy Settings & Multi-Tenant Isolation
Admins switch between `Best-Fit` and `First-Fit` live in Settings. Signing in as **Tenant B** shows `0` active VMs and `₹0.00` billing, enforced by PostgreSQL RLS at the database layer.

| Settings & System Parameters | Tenant B Isolated View (RLS) |
| :---: | :---: |
| ![Settings](docs/screenshots/11-settings.png) | ![Tenant B Isolation](docs/screenshots/12-tenant-isolation.png) |

#### Live `/health` Endpoint
![Health Check JSON](docs/screenshots/13-health.png)

---

## 4. Proof of Zero Cost
- **Vercel Hobby:** Free tier for personal/non-commercial projects (100 GB bandwidth, 100 GB-hours serverless functions/month).
- **Supabase Free:** Free tier (2 projects, 500 MB Postgres database, 5 GB egress, built-in Auth).
- **GitHub Free:** Free public repository hosting.
- **Confirmation:** No credit or debit card was entered on any platform, and no paid plan or trial was activated.

---

## 5. Scaling to 800 Users
If 800 students connect at the same time:
1. Static React assets are served from Vercel's global edge CDN with negligible origin load.
2. API requests hit stateless Vercel Serverless Functions that scale horizontally per invocation.
3. **What fails first:** Direct PostgreSQL connection limits on Supabase Free, plus lock contention on the 4 `hosts` rows during bursts of concurrent `rpc_allocate_vm` (`SELECT ... FOR UPDATE`) transactions.
4. **How elasticity mitigates it:** Using Supabase's connection pooler (Supavisor/PgBouncer in transaction mode), keeping RPC transactions short, paginating `vm_events` queries in 1000-row batches, and indexing `(tenant_id)`, `(host_id, state)`, and `(vm_id, occurred_at)`. *(Note: 800-user load testing was not executed; this is an architectural analysis.)*

---

## 6. Setup and API

### Local Setup
1. Clone and install dependencies:
   ```bash
   git clone https://github.com/sparsh101sparsh/nimbuslab.git
   cd nimbuslab
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your Supabase credentials and metadata:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` *(server-only — never expose to browser)*
   - `ROLL_NUMBER`
   - `PROBLEM_NUMBER`
   - `GIT_COMMIT_SHA`
3. Run both SQL migrations in order in your Supabase SQL Editor:
   - [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql)
   - [`supabase/migrations/002_hardening_and_bonus.sql`](supabase/migrations/002_hardening_and_bonus.sql)
4. Create the sandbox users (Admin, Tenant A, Tenant B) in Supabase Auth and map them in `public.profiles`.
5. Run tests, typecheck, build, and launch locally:
   ```bash
   npm test
   npm run typecheck
   npm run build
   npm run dev
   ```

### REST API Endpoints
| Method & Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /health` | Public | Returns `{ "roll_no": "...", "problem": 1, "commit": "..." }`. |
| `GET /api/me` | Bearer JWT | Returns authenticated user profile (`role`, `tenant_id`) and tenant info. |
| `GET /api/hosts` | Bearer JWT | Returns all 4 physical hosts with live CPU/RAM usage, VM counts, utilization %, and active policy. |
| `POST /api/hosts/consolidate` | Admin JWT | Bonus 1: FFD bin-packing consolidation moving Running VMs onto fewer hosts, powering off empty nodes, and reporting Watts/kWh saved. |
| `PATCH /api/hosts/power` | Admin JWT | Powers an empty host `Powered Off` or brings a host back `Online`. |
| `GET /api/hosts/snapshots` | Bearer JWT | Bonus 2: Returns persisted `utilization_snapshots` rows for the host utilization heatmap. |
| `GET /api/vms` | Bearer JWT | Lists VMs (RLS-scoped: tenants see only their own; admin sees all). |
| `POST /api/vms` | Bearer JWT | Places VM via `Best-Fit` or `First-Fit` in a `FOR UPDATE` transaction, logs `VM_CREATED`, or rejects with exact reason (e.g. `No host has 12 GB free RAM.`). |
| `PATCH /api/vms/:id` | Bearer JWT | Supports `{ "action": "start" \| "stop" \| "restart" \| "terminate" }` and admin-only `{ "action": "migrate", "targetHostId": "host-2" }`. |
| `GET /api/tenants` | Bearer JWT | Lists tenants (admin sees all; tenant sees own). |
| `POST /api/tenants` | Admin JWT | Creates a new tenant / lab group. |
| `GET /api/tenants/:id/bill` | Bearer JWT | Computes event-based bill (`₹3/vCPU-hr`, `₹0.50/GB-hr`) across `Running` intervals only. |
| `GET /api/events` | Bearer JWT | Returns persistent `vm_events` audit log (RLS-scoped). |
| `GET /api/settings` & `PATCH /api/settings` | Bearer / Admin | Reads or switches active placement algorithm (`Best-Fit` / `First-Fit`). |

### Unit Tests (`npm test`)
`tests/nimbuslab.test.ts` covers **17 Vitest cases**: all 14 mandatory requirements (valid placement, CPU/RAM rejection, Best-Fit/First-Fit, stop/restart, migration success/failure, tenant isolation, zero stopped billing, separate restart intervals, official rates, concurrency lock) plus 3 bonus/precision tests (consolidation packing, keeping `host-1` online when idle, exact ms summing without rounding drift).

### Sandbox Evaluator Accounts
Sandbox accounts are available via the `> CREDENTIALS` button on the Sign-In screen:
- **Admin:** `admin@nimbuslab.local`
- **Tenant A (ABES CSE Lab A):** `tenant-a@nimbuslab.local`
- **Tenant B (ABES AI/ML Lab B):** `tenant-b@nimbuslab.local`

*(Passwords are configured securely outside this repository and shown inside the Sign-In credentials menu.)*

---

## 7. Important Links
- **Live Demo (Frontend):** https://nimbuslab-ten.vercel.app
- **Health Endpoint:** https://nimbuslab-ten.vercel.app/health
- **GitHub Repository:** https://github.com/sparsh101sparsh/nimbuslab
- **Architecture Diagram:** [`docs/architecture.png`](docs/architecture.png)

---

## 8. Declaration
I declare that this project is my own individual work completed for Fundamental Cloud Computing (25VA302) — Cloud Hackathon 2026, and I can explain every file and design decision during the viva.

**AI Tools Used:** Antigravity AI coding assistant (used for scaffolding TypeScript modules, SQL migrations/RLS policies, Vitest unit tests, UI styling, and documentation).
