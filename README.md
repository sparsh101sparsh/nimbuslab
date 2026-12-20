# NimbusLab

## 1. Project Overview
- **Project Name:** NimbusLab
- **Student Name:** Sparsh (`<FULL_NAME>`)
- **University Roll Number:** `<ROLL_NUMBER>`
- **Problem Chosen:** Problem 1 — NimbusLab (Mini-IaaS Console)
- **Summary:** Multi-tenant mini-IaaS cloud console for simulated VM placement, lifecycle, live migration, and event-based billing.

---

## 2. System Parameters
All system parameters are defined in one centralized configuration file: [`lib/config/systemParameters.ts`](lib/config/systemParameters.ts).

| Parameter | Official Value | Config Key |
| :--- | :--- | :--- |
| Physical hosts | `4` (`nimbus-node-01` .. `nimbus-node-04`) | `SYSTEM_PARAMETERS.PHYSICAL_HOST_COUNT` |
| Physical CPU per host | `16` physical cores | `SYSTEM_PARAMETERS.PHYSICAL_CPU_PER_HOST` |
| Physical RAM per host | `32` GB | `SYSTEM_PARAMETERS.PHYSICAL_RAM_GB_PER_HOST` |
| CPU overcommit ratio | `1.5` (`24` vCPU capacity per host) | `SYSTEM_PARAMETERS.CPU_OVERCOMMIT_RATIO` / `VIRTUAL_CPU_PER_HOST` |
| RAM overcommit | `NOT ALLOWED` (`32` GB strict cap) | `SYSTEM_PARAMETERS.ALLOW_RAM_OVERCOMMIT` |
| Default placement | `Best-Fit` (admin can switch to `First-Fit`) | `SYSTEM_PARAMETERS.DEFAULT_ALLOCATION_POLICY` |
| Billing rate | `₹3` per vCPU-hour and `₹0.50` per GB-hour of RAM | `SYSTEM_PARAMETERS.BILLING` |

---

## 3. Technical Architecture

![NimbusLab Architecture](docs/architecture.png)

| Layer | Technology | Hosting Platform | Service Model | Why Chosen |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend (UI)** | React 18, TypeScript, Vite, Tailwind CSS, Recharts | **Vercel Hobby** (Global Edge CDN) | **PaaS** (Static Edge Hosting) | Fast SPA delivery, zero server management, automatic GitHub CI/CD previews. |
| **Backend (API)** | Node.js, TypeScript REST API | **Vercel Serverless Functions** | **FaaS / PaaS** (Serverless Compute) | Stateless per-request scaling, zero idle cost, native TypeScript routing under `/api/*` and `/health`. |
| **Database & Auth** | PostgreSQL 17, Supabase Auth, Row Level Security (RLS) | **Supabase Free** (`ap-south-1`) | **BaaS / DBaaS** (Managed Postgres & Auth) | Persistent relational storage surviving redeploys, database-level tenant isolation via RLS, and `FOR UPDATE` transactional RPCs to prevent concurrent overcommit. |
| **Source Control** | Git & GitHub | **GitHub Free** (Public Repo) | **SaaS** | Version control, commit history for `/health` verification, and automated Vercel deployments. |

---

## 4. Proof of Zero Cost
- **Vercel Hobby:** Free tier for personal/non-commercial projects (100 GB bandwidth, 100 GB-hours serverless functions/month).
- **Supabase Free:** Free tier (2 projects, 500 MB Postgres database, 5 GB egress, built-in Auth).
- **GitHub Free:** Free public repository hosting.
- **Confirmation:** No credit or debit card was entered on any platform, and no paid plan or paid trial was started.

---

## 5. Scaling to 800 Users
- **What happens if 800 students connect simultaneously:**
  1. Static React assets are served from Vercel's edge CDN with negligible origin load.
  2. Each API call triggers stateless Vercel Serverless Functions that scale horizontally per request.
  3. **What fails first:** Direct PostgreSQL connection limits on Supabase Free (small pooler/connection cap) and lock contention on the 4 `hosts` rows during concurrent `rpc_allocate_vm` (`SELECT ... FOR UPDATE`) transactions.
  4. **How elasticity handles it:** Vercel Serverless Functions automatically spin up concurrent instances without manual server provisioning. On the database side, using Supabase's connection pooler (PgBouncer/Supavisor in transaction mode), keeping transactions short inside `rpc_allocate_vm`, and indexing `(tenant_id)`, `(host_id, state)`, and `(vm_id, occurred_at)` prevents connection exhaustion and keeps query latency low. *(Note: 800-user load testing was not executed; this is an architectural analysis.)*

---

## 6. Setup and API

### Local Setup
1. Clone the repository:
   ```bash
   git clone https://github.com/sparsh101sparsh/nimbuslab.git
   cd nimbuslab
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your values:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ROLL_NUMBER`
   - `PROBLEM_NUMBER`
   - `GIT_COMMIT_SHA`
   - `HUGGINGFACE_API_TOKEN` *(optional)*
3. Apply [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) in your Supabase SQL Editor.
4. Run unit tests (14 mandatory cases) and start locally:
   ```bash
   npm test
   npm run dev
   ```

### REST API Endpoints
| Method & Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /health` | Public | Returns `{ "roll_no": "...", "problem": 1, "commit": "..." }`. |
| `GET /api/me` | Bearer JWT | Returns authenticated user's profile (`role`, `tenant_id`) and tenant info. |
| `GET /api/hosts` | Bearer JWT | Returns all 4 physical hosts with live `usedCpu`, `freeCpu`, `usedRamGb`, `freeRamGb`, VM counts, utilization %, and active policy. |
| `POST /api/hosts/consolidate` | Admin JWT | Bonus 1: First-Fit Decreasing bin packing that moves Running VMs onto fewer hosts, powers off empty nodes, and reports estimated Watts/kWh saved. |
| `PATCH /api/hosts/power` | Admin JWT | Powers an empty host `Powered Off` or brings a host back `Online`. |
| `GET /api/hosts/snapshots` | Bearer JWT | Bonus 2: Returns persisted `utilization_snapshots` rows for the host utilization heatmap over time. |
| `GET /api/vms` | Bearer JWT | Lists VMs (RLS-scoped: tenants see only their own; admin sees all). |
| `POST /api/vms` | Bearer JWT | Validates request, places VM via `Best-Fit` or `First-Fit` in a `FOR UPDATE` transaction, logs `VM_CREATED`, or rejects with exact reason (e.g. `No host has 12 GB free RAM.`). |
| `PATCH /api/vms/:id` | Bearer JWT | Supports `{ "action": "start" \| "stop" \| "restart" \| "terminate" }` and admin-only `{ "action": "migrate", "targetHostId": "host-2" }`. |
| `GET /api/tenants` | Bearer JWT | Lists tenants (admin sees all; tenant sees own). |
| `POST /api/tenants` | Admin JWT | Creates a new tenant / lab group. |
| `GET /api/tenants/:id/bill` | Bearer JWT | Computes authoritative event-based bill (`₹3/vCPU-hr`, `₹0.50/GB-hr`) across `Running` intervals only. |
| `GET /api/events` | Bearer JWT | Returns persistent `vm_events` audit log (RLS-scoped). |
| `GET /api/settings` & `PATCH /api/settings` | Bearer / Admin | Reads or switches active placement algorithm (`Best-Fit` / `First-Fit`). |

---

## 7. Important Links
- **Live Demo (Frontend):** https://nimbuslab-ten.vercel.app
- **Health Endpoint:** https://nimbuslab-ten.vercel.app/health
- **GitHub Repository:** https://github.com/sparsh101sparsh/nimbuslab
- **Demo Video:** `<PENDING_VIDEO_LINK>`

---

## 8. Declaration
I declare that this project is my own individual work completed for Fundamental Cloud Computing (25VA302) — Cloud Hackathon 2026, and I can explain every file and design decision during the viva.

**AI Tools Used:** Antigravity AI coding assistant (used for scaffolding TypeScript modules, SQL migrations/RLS policies, Vitest unit tests, and UI styling).
