# StudSRM 2.0 — Phase 5 Handover & Production Deployment Guide

## 1. Runtime & Architecture Transparency
StudSRM 2.0 delivers Phases 1 through 5 as a live full-stack institutional web platform:
- **Live Running Stack**: React 19 + TypeScript + Vite + Tailwind CSS v4 frontend served alongside an Express/TypeScript REST API (`server.ts`) and Drizzle ORM connected to managed **PostgreSQL** (`64` normalized tables across Phases 1–5).
- **SQL Migration Artifacts**: Complete Flyway-compatible SQL migrations (`V1` through `V5`) are maintained under `backend/src/main/resources/db/migration/` to support direct migration or future Spring Boot porting.

---

## 2. Ollama Local LLM Integration & Smart Query Architecture

### 2.1 Zero-Trust Query Execution Pipeline
StudSRM **never** allows an LLM to generate or execute raw SQL against PostgreSQL. Every natural-language prompt sent to `POST /api/v1/smart-query/execute` traverses five strict gates:
1. **Prompt & SQL Injection Guard** (`src/utils/smartQueryEngine.ts`): Rejects SQL DML/DDL tokens (`DROP`, `DELETE`, `UPDATE`, `INSERT`, `UNION`, `pg_catalog`, `--`, `;`) and jailbreak/system-prompt override phrases with `400 QUERY_BLOCKED` and writes a permanent audit record.
2. **Structured Query Plan Generation**:
   - When Ollama (`OLLAMA_BASE_URL`) is reachable, `src/server/services/ollamaService.ts` sends a schema-constrained prompt (with **zero student PII**) to `/api/chat` (`temperature: 0`, `format: "json"`, bounded timeout `OLLAMA_TIMEOUT_MS`).
   - Every response is validated strictly against a **Zod allowlist** (`structuredQueryPlanSchema`) permitting only known intents (`LIST_STUDENTS`, `COUNT_STUDENTS`, `COMPARE_SECTIONS`, `COMPARE_BATCHES`, `PLACEMENT_ELIGIBILITY`, `ACADEMIC_RISK`, `ATTENDANCE_SHORTAGE`, `UNSUPPORTED`), allowlisted fields, and safe comparison operators.
   - When Ollama is offline or unavailable, StudSRM transparently degrades to the validated **Deterministic NLU Planner (`RULE_ENGINE`)** so queries execute with 100% PostgreSQL accuracy and zero downtime.
3. **Server-Side Row-Level Authorization** (`src/server/services/studentDatasetService.ts`): Every record is pre-filtered by `canReadStudentRecord(authUser, student)` before query filters run:
   - `STUDENT`: Own record only (zero cross-student visibility).
   - `FACULTY`: Only students in assigned sections/subjects.
   - `MENTOR`: Only students in assigned mentor sections.
   - `HOD` / `ADMIN`: Department / institutional scope.
4. **Database-Grounded Execution**: All counts, averages, comparisons, and student rows come strictly from live PostgreSQL tables (`students`, `attendance_records`, `internal_mark_records`, `semester_results`, `student_internships`, `student_certifications`, `od_applications`, `placement_eligibility_criteria`).
5. **Zero-PII Explanation & Audit Logging**: Only anonymized aggregate metrics (total matched, applied filter labels, intent) are summarized; every query (succeeded, unsupported, or blocked) is logged in `smart_query_history` and `audit_logs`.

### 2.2 Setting Up Ollama in Production
```bash
# Start full stack (App + PostgreSQL + Private Ollama)
docker compose up -d --build

# Pull recommended structured-output model on the private Ollama container
docker compose exec ollama ollama pull qwen2.5:7b-instruct

# Verify live Ollama health from StudSRM Admin Insights (/admin/insights)
# or via authenticated API: GET /api/v1/health/ollama
```
Keep Ollama strictly on the private internal Docker network (`studsrm-private`) — never publish port `11434` to the public internet.

---

## 3. Phase 5 REST API Reference (`/api/v1`)

| Endpoint | Method | Allowed Roles | Description |
| --- | --- | --- | --- |
| `/smart-query/execute` | `POST` | All authenticated | Validate, plan, scope-enforce, and execute natural-language query |
| `/smart-query/export` | `POST` | All authenticated | Export Smart Query results as formula-safe CSV or XLSX |
| `/smart-query/history` | `GET` | All authenticated | Paginated user query history |
| `/smart-query/history/:id` | `DELETE` | Owner / Admin | Remove a saved history item |
| `/smart-query/suggestions` | `GET` | All authenticated | Role-tailored sample prompts |
| `/smart-query/health` | `GET` | All authenticated | Live Ollama availability & model status |
| `/analytics/overview` | `GET` | Faculty, Mentor, HOD, Admin | Scoped department KPIs and filter facets |
| `/analytics/academic` | `GET` | Faculty, Mentor, HOD, Admin | CGPA distribution, CLA/Task averages, failure rates, top/support lists |
| `/analytics/attendance` | `GET` | Faculty, Mentor, HOD, Admin | Shortage/recovery math, subject-wise stats, daily/monthly trends |
| `/analytics/internships` | `GET` | Faculty, Mentor, HOD, Admin | Company, domain, duration breakdowns & unverified counts |
| `/analytics/certifications` | `GET` | Faculty, Mentor, HOD, Admin | Provider/category analytics & Student Development Scorecards |
| `/analytics/scorecard-policy` | `PUT` | HOD, Admin | Update 4-pillar scorecard weights (validated sum = 100) |
| `/analytics/placement` | `GET` | Faculty, Mentor, HOD, Admin | Evaluate authorized students against configured criteria |
| `/analytics/placement/criteria` | `POST` | HOD, Admin | Create new company/tier placement eligibility rule |
| `/analytics/placement/criteria/:id` | `DELETE` | HOD, Admin | Non-destructively deactivate placement rule |
| `/analytics/academic-risk` | `GET` | Faculty, Mentor, HOD, Admin | Explainable LOW / MODERATE / HIGH / CRITICAL support indicators |
| `/analytics/student-profile/:studentId` | `GET` | Authorized scope | Unified cross-phase student performance profile |
| `/analytics/admin-insights` | `GET` | HOD, Admin | Operational queue totals + 7 automated Data Quality checks |
| `/reports/catalog` | `GET` | All authenticated | Catalog of 14 official institutional report templates |
| `/reports/generate` | `POST` | All authenticated | Generate role-scoped PDF, XLSX, or CSV report and persist archive |
| `/reports` | `GET` | All authenticated | List archived reports (HOD/Admin see all; others see own) |
| `/reports/:id/download` | `GET` | Owner / HOD / Admin | Authenticated binary download with `X-Content-Type-Options: nosniff` |
| `/notifications/unread-count` | `GET` | All authenticated | Unread notification counter |
| `/notifications/read-all` | `PATCH` | All authenticated | Mark all user notifications read |
| `/notifications/scan-alerts` | `POST` | Mentor, HOD, Admin | Run 24h duplicate-suppressed attendance, risk & verification alert scan |
| `/dashboard/preferences` | `GET` / `PUT` | All authenticated | Persist per-user widget preferences |
| `/health/database` | `GET` | HOD, Admin | Live PostgreSQL connectivity & query latency check |
| `/health/ollama` | `GET` | All authenticated | Live Ollama `/api/tags` check persisted to `ai_service_health_logs` |
| `/health/history` | `GET` | HOD, Admin | Recent AI service health check telemetry |

---

## 4. Environment Variables (`.env.example`)
- `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`: PostgreSQL connection parameters (object-based connection config).
- `JWT_SECRET`: 32+ character signing secret for JWT access tokens.
- `QR_HMAC_SECRET`: 32+ character HMAC secret for rotating QR attendance tokens.
- `OLLAMA_BASE_URL`: Internal Ollama endpoint (default `http://127.0.0.1:11434`, Docker `http://ollama:11434`).
- `OLLAMA_MODEL`: Model name (default `qwen2.5:7b-instruct`).
- `OLLAMA_TIMEOUT_MS`: Per-request timeout in milliseconds (default `15000`).
- `OLLAMA_MAX_RETRIES`: Bounded retry count (default `1`).
- `SMART_QUERY_RATE_LIMIT`: Max Smart Query executions per user/IP per 15-minute window (default `30`).
- `REPORT_RETENTION_DAYS`: Archived report retention window in days (default `7`).
- `ENABLE_DEMO_SEED`: Keep `false` in production so demo credentials are never auto-provisioned.

---

## 5. Security, Backup & Production Launch Checklist
- **Security Controls**: Helmet security headers, HttpOnly `SameSite=Lax` refresh cookies, bcrypt/scrypt password hashing, strict RBAC + IDOR checks on every route, Zod input validation, rate limiting on auth & Smart Query routes, formula-injection sanitization (`'=`, `'+`, `'-`, `'@`) on all CSV/XLSX exports, immutable audit logs.
- **Database Backup & Recovery**:
  - Daily automated `pg_dump --format=custom --no-owner` snapshot encrypted at rest with 30-day retention.
  - Quarterly restore drill verified against a staging PostgreSQL instance before academic term transitions.
- **Known Limitations**:
  - In environments without an active Ollama daemon (such as lightweight serverless sandboxes), Smart Query uses the deterministic NLU planner; complex free-form phrasing benefits from running `qwen2.5:7b-instruct` via the provided `docker-compose.yml`.
  - PDF/XLSX/CSV report archives are stored in PostgreSQL (`generated_reports.content_base64`) for portability; high-volume multi-department deployments should offload binary storage to GCS/S3 with signed URLs.
- **Pre-Launch Checklist**:
  1. Set unique `JWT_SECRET` and `QR_HMAC_SECRET` (>= 32 bytes) and `ENABLE_DEMO_SEED=false`.
  2. Configure TLS termination (HTTPS) at the reverse proxy/load balancer.
  3. Pull `qwen2.5:7b-instruct` on the private Ollama container and verify `GET /api/v1/health/ollama`.
  4. Verify automated PostgreSQL backups and alert retention policies.
  5. Configure real department `attendance_policies`, `academic_policies`, `grade_scales`, `od_policies`, `scorecard_policies`, and `placement_eligibility_criteria`.
