# StudSRM 2.0 — Environment Variables Reference (Stage 11)

Every environment variable below was verified directly against `process.env.*` references in `server.ts` and `src/`. **No secret values are stored in this repository.**

---

## 1. Core Server & Database Configuration

| Variable | Required | Default | Read In | Description |
|---|---|---|---|---|
| `NODE_ENV` | Prod: **Yes** | `development` | `server.ts`, `auth.ts`, `seed.ts`, `imports.ts`, `students.ts` | Must be `production` in staging/prod (enables `Secure` cookies, static `dist/` serving, disables dev shortcuts). |
| `PORT` | No | `3000` | `server.ts` | HTTP listen port (`3000` required for container/Cloud Run). |
| `APP_URL` | Prod: Recommended | `http://localhost:3000` | `.env.example` | Canonical public URL of the deployed app. |
| `SQL_HOST` | **Yes** | *(or `PGHOST`)* | `src/db/index.ts`, `src/db/drizzle.config.ts` | PostgreSQL / Cloud SQL host or Unix socket path. |
| `SQL_PORT` | No | `5432` *(or `PGPORT`)* | `src/db/index.ts` | PostgreSQL TCP port. |
| `SQL_DB_NAME` | **Yes** | *(or `PGDATABASE`)* | `src/db/index.ts`, `src/db/drizzle.config.ts` | PostgreSQL database name. |
| `SQL_USER` | **Yes** | *(or `PGUSER`)* | `src/db/index.ts` | Application least-privilege PostgreSQL username. |
| `SQL_PASSWORD` | **Yes** | *(or `PGPASSWORD`)* | `src/db/index.ts` | Application PostgreSQL password (inject via Secret Manager). |
| `SQL_ADMIN_USER` | Migrations only | — | `src/db/drizzle.config.ts` | Admin DB user for schema push/migrations only. |
| `SQL_ADMIN_PASSWORD` | Migrations only | — | `src/db/drizzle.config.ts` | Admin DB password for schema push/migrations only. |

---

## 2. Authentication, Signing Secrets & Seeding Controls

| Variable | Required | Default | Read In | Description |
|---|---|---|---|---|
| `JWT_SECRET` | Prod: **Yes** (32+ chars) | Ephemeral CSPRNG (dev) | `src/server/crypto.ts`, `attendance.ts`, `od.ts` | HS256 signing key for short-lived access JWTs. Must be set persistently in production so sessions survive restarts. |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` | `src/server/crypto.ts` | Access token lifetime (e.g., `15m`). |
| `JWT_REFRESH_EXPIRES_DAYS` | No | `7` | `src/server/routes/auth.ts` | Rotated HttpOnly refresh cookie lifetime in days. |
| `QR_TOKEN_SECRET` | Prod: **Yes** (32+ chars) | Derived from `JWT_SECRET` / CSPRNG | `src/server/routes/attendance.ts` | Dedicated HMAC-SHA256 signing key for rotating attendance QR tokens. |
| `OD_DOC_SIGNING_SECRET` | Prod: **Yes** (32+ chars) | Derived from `JWT_SECRET` / CSPRNG | `src/server/routes/od.ts` | Dedicated HMAC-SHA256 signing key for short-lived private OD document download links. |
| `ENABLE_DEMO_SEED` | Prod: **`false`** | `false` in prod, `true` in dev | `src/server/seed.ts` | Controls whether demo accounts/records are auto-seeded on first request. **Must be `false` in production.** |
| `ENABLE_DEV_MAILBOX` | Prod: **`false`** | `false` | `src/server/routes/auth.ts` | Explicitly gates `/api/v1/auth/dev-pending-verifications` in non-production only. **Must be `false` in staging & production.** |
| `DEMO_ACCOUNT_PASSWORD` | Dev only | Built-in dev seed password | `src/server/seed.ts` | Optional override for seeded demo accounts when `ENABLE_DEMO_SEED=true`. |

---

## 3. Domain Policy, Rate Limits & File Import Controls

| Variable | Default | Read In | Description |
|---|---|---|---|
| `QR_ROTATION_INTERVAL_SECONDS` | `20` | `seed.ts`, `attendanceEngine.ts` | Default QR code rotation interval (seconds). |
| `QR_TOKEN_VALIDITY_SECONDS` | `25` | `seed.ts`, `attendanceEngine.ts` | Server-enforced token validity window (seconds). |
| `ATTENDANCE_DEFAULT_WINDOW_MINUTES` | `5` | `seed.ts`, `attendanceEngine.ts` | Default open attendance window for new class sessions. |
| `ATTENDANCE_SCAN_RATE_LIMIT` | `30` | `server.ts` | Max QR scan requests per IP per 5-minute window (min 15). |
| `ACADEMIC_IMPORT_MAX_FILE_SIZE_MB` | `15` | `academicImports.ts` | Maximum uploaded XLSX/CSV size for marks & semester results (MB). |
| `ACADEMIC_IMPORT_MAX_ROWS` | `10000` | `academicImports.ts` | Maximum parsed rows per academic import job. |
| `OD_DOC_MAX_FILE_SIZE_MB` | `10` | `src/server/routes/od.ts` | Maximum private supporting document size (MB, clamped 2–20). |
| `SMART_QUERY_RATE_LIMIT` | `40` | `server.ts` | Max Smart Query executions per IP per 10-minute window. |
| `REPORT_RETENTION_DAYS` | `7` | `reportsPhase5.ts` | Retention window before generated reports expire. |

---

## 4. Ollama AI Integration & SMTP Configuration

| Variable | Default | Read In | Description |
|---|---|---|---|
| `OLLAMA_ENABLED` | `true` | `ollamaService.ts` | Set `false` to bypass Ollama probes and run strictly on the deterministic `RULE_ENGINE`. |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | `ollamaService.ts` | Private `http://` or `https://` base URL of the Ollama server (protocol-validated). |
| `OLLAMA_MODEL` | `qwen2.5:7b-instruct` | `ollamaService.ts` | Target instruction model for structured JSON query planning. |
| `OLLAMA_TIMEOUT` | `60000` | `ollamaService.ts` | Max inference request timeout in ms (clamped 5,000–120,000). |
| `OLLAMA_CONNECT_TIMEOUT` | `2500` | `ollamaService.ts` | Fast reachability probe timeout in ms (clamped 800–15,000). |
| `OLLAMA_MAX_RETRIES` | `1` | `ollamaService.ts` | Max retries before clean fallback to `RULE_ENGINE` (clamped 0–3). |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | *(optional)* | `.env.example` | Production transactional SMTP credentials for verification & password reset emails. |
