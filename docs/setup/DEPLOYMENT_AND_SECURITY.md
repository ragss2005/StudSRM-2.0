# StudSRM Phase 1 — Deployment, Security & Operations Guide

## 1. Environment Variables
Configure secrets strictly via environment variables (never committed to source control; see `.env.example`):
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` — Runtime PostgreSQL credentials
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Migration-only credentials for Drizzle Kit / Flyway
- `JWT_SECRET` — Minimum 32-byte high-entropy secret for HS256 access tokens
- `APP_URL` — Public HTTPS origin for verification links and CORS
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — Production email delivery (optional in development)

## 2. Local Development & Verification
```bash
# Install dependencies
npm install

# Run unit tests (RBAC & Import Engine pure logic)
npm test

# Type-check & build production bundle
npm run lint
npm run build

# Start unified Express + Vite full-stack server on port 3000
npm run dev
```

## 3. Production Deployment (Docker / Cloud Run + Cloud SQL)
1. Provision managed PostgreSQL 16 (Cloud SQL or Supabase) with private networking and TLS enforced.
2. Apply `/backend/src/main/resources/db/migration/V1__init_studsrm_phase1.sql` or Drizzle schema push.
3. Build and deploy `/infrastructure/docker/Dockerfile.backend` with Cloud SQL Auth Proxy / Unix socket mount and Secret Manager environment bindings.
4. Configure automated daily Cloud SQL point-in-time recovery (PITR) backups with 30-day retention and monthly restore drills.

## 4. Security Controls Implemented
- **Password Security**: Server-side `crypto.scryptSync` with 16-byte random salt per password and timing-safe comparison; minimum 8 chars with uppercase, lowercase, digit, and special character.
- **Token Hygiene**: Short-lived access tokens kept strictly in browser memory (zero `localStorage` / `sessionStorage` credential storage). Refresh tokens stored as SHA-256 hashes in PostgreSQL and transmitted exclusively via `HttpOnly`, `SameSite=Lax` cookies with rotation on every refresh.
- **Account Lockout & Rate Limiting**: 5 consecutive failed logins trigger a 15-minute lockout (`locked_until`), backed by `express-rate-limit` on `/api/v1/auth/*`.
- **File Upload Validation**: Excel/CSV uploads enforce a 5 MB ceiling, strict extension & MIME validation, memory-only parsing via SheetJS, and transactional database commits.
- **Audit Redaction**: Every sensitive mutation logs actor, role, IP, and before/after snapshots with credential fields redacted.
