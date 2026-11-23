# StudSRM 2.0 — Production Deployment Guide (Stage 11)

This guide covers deploying **StudSRM 2.0** (Unified Node.js 22 / Express / React 19 / PostgreSQL 16 + Private Ollama) via **Docker Compose** (self-hosted campus server / VM) or **Google Cloud Run + Managed Cloud SQL PostgreSQL**.

---

## 1. Prerequisites

- Docker 24+ & Docker Compose v2 (or Cloud Run + Managed Cloud SQL PostgreSQL 16)
- TLS-terminating reverse proxy (Nginx / Caddy / Cloud Load Balancer) enforcing HTTPS
- Strong CSPRNG secrets (`openssl rand -hex 32`) for `JWT_SECRET`, `QR_TOKEN_SECRET`, `OD_DOC_SIGNING_SECRET`, and `SQL_PASSWORD`
- Optional private GPU/CPU host for Ollama (`qwen2.5:7b-instruct`) reachable only over internal VPC / Docker bridge network (never expose port `11434` publicly)

---

## 2. Deployment Option A — Docker Compose (App + PostgreSQL + Private Ollama)

1. **Create `.env` from `.env.example`** (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
   Set mandatory production values:
   - `NODE_ENV=production`
   - `SQL_PASSWORD=<strong-32-char-password>`
   - `JWT_SECRET=<openssl rand -hex 32>`
   - `QR_TOKEN_SECRET=<openssl rand -hex 32>`
   - `OD_DOC_SIGNING_SECRET=<openssl rand -hex 32>`
   - `ENABLE_DEMO_SEED=false`
   - `ENABLE_DEV_MAILBOX=false`

2. **Build & launch the stack:**
   ```bash
   docker compose up -d --build
   ```
   - `postgres` initializes schema migrations `V1__init_studsrm_phase1.sql` through `V5__init_studsrm_phase5_intelligence.sql` on first boot.
   - `ollama` binds strictly to the private `studsrm-private` bridge network (zero host port published).
   - `app` runs as non-root user `studsrm` on port `3000`, serving both `/api/v1/*` and the compiled Vite SPA bundle (`dist/`).

3. **Pull the Ollama model inside the private container (optional):**
   ```bash
   docker compose exec ollama ollama pull qwen2.5:7b-instruct
   ```

4. **Verify Health Probes:**
   ```bash
   curl -fsS http://127.0.0.1:3000/api/v1/health
   # Expected: {"status":"UP","service":"studsrm-api","phases":[1,2,3,4,5],"timestamp":"..."}
   ```
   After signing in as `ADMIN` or `HOD`, verify live DB and Ollama telemetry via `GET /api/v1/health/database` and `GET /api/v1/health/ollama`.

---

## 3. Deployment Option B — Cloud Run + Managed Cloud SQL PostgreSQL

1. **Co-locate Cloud Run and Cloud SQL in the same region** (e.g., `asia-south1`) to minimize DB round-trip latency (~160 ms cross-region savings per query).
2. **Build container image** from root `Dockerfile` (multi-stage Alpine build; builds `dist/` via `npm run build` and runs `npx tsx server.ts` as non-root `studsrm` user).
3. **Configure Cloud Run service:**
   - Port: `3000`
   - Liveness / Startup Probe: `HTTP GET /api/v1/health`
   - Cloud SQL Connection: attach managed PostgreSQL instance (`SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` stored in Secret Manager)
   - Inject `JWT_SECRET`, `QR_TOKEN_SECRET`, `OD_DOC_SIGNING_SECRET` from Secret Manager
   - Set `NODE_ENV=production`, `ENABLE_DEMO_SEED=false`, `ENABLE_DEV_MAILBOX=false`
   - If running private Ollama on a GCE VM in the same VPC, attach a Serverless VPC Connector and set `OLLAMA_BASE_URL=http://<internal-ip>:11434`.

---

## 4. HTTPS, Reverse Proxy & Security Headers

- Terminate TLS 1.2/1.3 at the load balancer / Nginx reverse proxy (`X-Forwarded-Proto: https`).
- `server.ts` already sets `app.set('trust proxy', 1)` so rate limiters and audit logs record true client IPs, and production `studsrm_rt` cookies include `HttpOnly; Secure; SameSite=None; Partitioned`.
- Never expose PostgreSQL (`5432`) or Ollama (`11434`) to the public internet.

---

## 5. Logging, Monitoring & Rollback Plan

- **Health Endpoints:**
  - Public liveness: `GET /api/v1/health` (zero DB dependency, ~4ms)
  - Authenticated DB probe (`HOD`/`ADMIN`): `GET /api/v1/health/database`
  - Authenticated AI probe: `GET /api/v1/health/ollama` & `GET /api/v1/health/history`
- **Audit Logging:** Every authentication event, token-reuse alert, student/academic mutation, OD transition, Smart Query execution/denial, and report export is persisted to `audit_logs` and module-specific audit tables.
- **Zero-Downtime Rollback Procedure:**
  1. Pin container deployments by immutable image digest/tag (`studsrm:v2.0.x`).
  2. Never run destructive schema migrations (`DROP COLUMN` / `DROP TABLE`) in the same release as code changes; use expand-and-contract migrations only.
  3. On deployment regression, re-route traffic to the prior Cloud Run revision (`gcloud run services update-traffic`) or roll back image tag in `docker-compose.yml` (`docker compose up -d`).
  4. If a bad database write occurred, restore from Cloud SQL Point-in-Time Recovery (PITR) per `docs/BACKUP_RECOVERY.md`.
