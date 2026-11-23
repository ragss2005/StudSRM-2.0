# StudSRM 2.0 — Production Acceptance Checklist (Part 18)

**Sign-Off Assessment Date:** 2026-11-23  
**Overall Readiness Verdict:** **READY FOR STAGING / PRODUCTION DEPLOYMENT** *(pending standard external ops secrets & optional Ollama host provisioning listed in Section 2).*

---

## 1. Verified Engineering & Security Acceptance Gates

- [x] **Backend starts cleanly in production mode:** Verified via `npm run build` (`compile_applet`), `tsc --noEmit` (`lint_applet`), and live server restart on port `3000`.
- [x] **Database migrations & live schema verified:** 64 PostgreSQL tables, 162 FKs, 26 unique constraints, 185 indexes, `0` orphan or duplicate records in Cloud SQL (`asia-south1`); Flyway SQL scripts `V1`–`V5` present.
- [x] **Authentication & RBAC verified for all 5 roles:** `STUDENT`, `FACULTY`, `MENTOR`, `HOD`, and `ADMIN` verified via API and Playwright Chromium.
- [x] **Student identity (`register_number`) consistent across all modules:** Enforced via `UNIQUE` constraint and FK references across Phases 1–5.
- [x] **Dynamic QR attendance verified with multi-student concurrent scans:** Two enrolled students scanned the same live HMAC QR token in parallel (`201`, `201`); duplicate rejected (`409`); tampered payload rejected (`400`).
- [x] **Internal marks, semester results, SGPA & CGPA verified:** 33/33 domain unit tests + live analytics across all 5 roles pass; HOD & Mentor analytics N+1 bottleneck optimized 3.74x.
- [x] **OD subject-wise eligibility & multi-stage workflow verified:** Live Phase 2 attendance check (`75%` per-subject rule), exception workflow, non-destructive `PRESENT` preservation, and Mentor section scoping verified.
- [x] **Internships, certifications, globalisation & service requests verified:** Ownership & Mentor section checks enforced on uploads, reviews, verifications, and report exports.
- [x] **Smart Query validated & protected against SQL/prompt injection:** Strict allowlisted DSL, zero AI SQL execution, zero raw PII sent to Ollama, `400 QUERY_BLOCKED` verified on injection payloads.
- [x] **Ollama failure gracefully degrades without breaking core workflows:** Verified `18ms` fast-fail to `RULE_ENGINE` fallback and `ai_service_health_logs` telemetry when Ollama is unreachable.
- [x] **Analytics & Placement dashboards verified:** Live charts and tabular views verified in Playwright and API tests with zero fabricated metrics.
- [x] **PDF, XLSX & CSV report generation verified:** Live valid `%PDF-` binary, XLSX, and formula-sanitized CSV exports + download IDOR (`403`) verified.
- [x] **All critical & high security vulnerabilities resolved:** 5/5 HIGH and 3/3 MEDIUM code findings fixed and PoC-verified (see `docs/SECURITY_AUDIT.md`).
- [x] **Zero hardcoded secrets & dev token leaks closed:** Static OD signing secret removed; `/forgot-password` no longer leaks reset tokens; `/dev-pending-verifications` disabled by default (`404`).
- [x] **Deployment, Environment & Backup documentation complete:** All 11 operational & audit reports generated in `docs/`.

---

## 2. Pre-Go-Live External Operations Checklist (Deployment Owner Actions)

Before exposing StudSRM 2.0 to production campus users, the infrastructure operator must complete these environment-specific steps:

- [ ] **Inject Production Secrets via Secret Manager:** Set unique 32+ byte random values for `JWT_SECRET`, `QR_TOKEN_SECRET`, `OD_DOC_SIGNING_SECRET`, and strong `SQL_PASSWORD`.
- [ ] **Enforce Production Flags:** Set `NODE_ENV=production`, `ENABLE_DEMO_SEED=false`, `ENABLE_DEV_MAILBOX=false`.
- [ ] **Co-Locate Compute & Cloud SQL Region:** Deploy production Cloud Run / VM in `asia-south1` alongside Cloud SQL to eliminate cross-region RTT (~160 ms/query savings).
- [ ] **Configure Production SMTP:** Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` for real email verification & password recovery delivery.
- [ ] **Enable Automated Cloud SQL Backups + 7-Day PITR** and run initial restore drill per `docs/BACKUP_RECOVERY.md`.
- [ ] **Optional Private Ollama Host:** Deploy `ollama/ollama` on an internal VPC host (`qwen2.5:7b-instruct`, port `11434` firewalled from internet) and set `OLLAMA_BASE_URL` if LLM-assisted Smart Query planning is desired alongside the verified `RULE_ENGINE`.
- [ ] **Planned Maintenance Dependency Upgrade:** Replace `xlsx@0.18.5` with `exceljs` in the next scheduled release to clear the legacy SheetJS npm advisory.
- [ ] **Architecture Approval Gate (Part 2):** Confirm whether to continue in production on the verified, hardened **TypeScript / Express / Drizzle** backend or explicitly authorize a separate future migration project to **Java 21 + Spring Boot 3**.
