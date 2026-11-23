# StudSRM 2.0 — Backend Audit Report (Stage 1)

**Audit Date:** 2026-11-23  
**Scope:** Full-stack backend integration, security hardening, database integrity, performance, and production readiness audit across Phases 1–5.  
**Repository Mode:** Stabilization & hardening of the existing live codebase (no destructive rewrites).

---

## 1. Architecture Verification (Intended vs. Actual Stack)

Per Part 2 of the stabilization brief, the repository was audited before modifying any architecture:

| Component | Target Reference Spec | Actual Implemented Repository | Status & Decision |
|---|---|---|---|
| **Frontend** | React + TypeScript + Vite | React 19.0.1 + TypeScript 7.0.2 + Vite 8.3.0 + Tailwind CSS v4 | **Matches** |
| **Backend** | Java 21 + Spring Boot 3 | **Node.js 22 + TypeScript + Express 4.21.2 (`server.ts`)** | **Differs — Preserved & Hardened** |
| **Database** | PostgreSQL (managed) | **Cloud SQL PostgreSQL 16 (`asia-south1`)** — 64 tables deployed | **Matches** |
| **ORM / Data Access** | Spring Data JPA / Hibernate | **Drizzle ORM 0.45.4 + `pg` 8.23.1** (`src/db/schema.ts`) | **Differs — Preserved** |
| **Migrations** | Flyway | Flyway SQL blueprints (`backend/src/main/resources/db/migration/V1..V5`) + Drizzle schema push | **Aligned** |
| **Authentication** | Spring Security + JWT | **JWT HS256 (`jsonwebtoken` 9.0.3) + HttpOnly rotated refresh cookies + Firebase Admin Google SSO + `scrypt` password hashing** | **Matches security model** |
| **AI Service** | Ollama (private) | **Server-side Ollama HTTP integration (`src/server/services/ollamaService.ts`) with validated `RULE_ENGINE` deterministic fallback** | **Matches** |
| **File Processing** | Apache POI / Commons CSV | **SheetJS (`xlsx` 0.18.5) + `pdfkit` 0.21.0 + `multer` 2.5.0** | **Functional (see Security Audit for `xlsx` advisory)** |
| **Deployment** | Docker + Cloud | Multi-stage `Dockerfile`, `docker-compose.yml`, Cloud Run / AI Studio runtime (`port 3000`) | **Hardened & Aligned** |

> **Architecture Decision Note:** Because all five phases (14 route modules, 218 REST endpoints, 64 PostgreSQL tables, and 33 domain-engine unit tests) are already fully implemented and operational in TypeScript + Express + Drizzle ORM, no rewrite to Java/Spring Boot was performed. Explicit user approval is required before initiating any cross-language migration to Java 21 + Spring Boot 3.

---

## 2. Backend Module & Route Inventory Summary

`server.ts` mounts 13 top-level Express routers (plus 1 sub-mounted academic import router `src/server/routes/academicImports.ts`) under `/api/v1`:

| Phase | Module File | Mount Prefix | Endpoint Count |
|---|---|---|---:|
| Phase 1 | `src/server/routes/auth.ts` | `/api/v1/auth` | 10 |
| Phase 1 | `src/server/routes/students.ts` | `/api/v1/students` | 8 |
| Phase 1 | `src/server/routes/customFields.ts` | `/api/v1/custom-fields` | 5 |
| Phase 1 | `src/server/routes/imports.ts` | `/api/v1/imports` | 9 |
| Phase 1 | `src/server/routes/academic.ts` | `/api/v1` | 29 |
| Phase 1–5 | `src/server/routes/dashboards.ts` | `/api/v1` | 11 |
| Phase 2 | `src/server/routes/attendance.ts` | `/api/v1/attendance` | 33 |
| Phase 3 | `src/server/routes/academics.ts` | `/api/v1/academics` | 32 |
| Phase 3 | `src/server/routes/academicImports.ts` | `/api/v1/academics` | 12 |
| Phase 4 | `src/server/routes/od.ts` | `/api/v1/od` | 23 |
| Phase 4 | `src/server/routes/studentServices.ts` | `/api/v1/student-services` | 13 |
| Phase 5 | `src/server/routes/smartQuery.ts` | `/api/v1/smart-query` | 8 |
| Phase 5 | `src/server/routes/analyticsPhase5.ts` | `/api/v1/analytics` | 12 |
| Phase 5 | `src/server/routes/reportsPhase5.ts` | `/api/v1` | 13 |
| **Total** | **14 Route Modules** | **`/api/v1/*`** | **218** |

---

## 3. Root-Cause Findings Identified & Repaired

| # | Severity | Area | Root Cause Found During Audit | Repair Applied | Verification |
|---:|---|---|---|---|---|
| 1 | **HIGH** | OD Document Signing (`src/server/routes/od.ts:62-65`) | Static hardcoded fallback secret `'studsrm-private-doc-signing-secret-v1'` enabled forged HMAC signed URLs whenever `OD_DOC_SIGNING_SECRET` and `JWT_ACCESS_SECRET` were unset. | Replaced static literal with CSPRNG ephemeral fallback (`crypto.randomBytes(32)`), aligned secret lookup with `OD_DOC_SIGNING_SECRET` -> `JWT_SECRET`, sanitized `Content-Disposition` filename, and added `X-Content-Type-Options: nosniff`. | Verified via live PoC (`403 Forbidden` on forged token). |
| 2 | **HIGH** | Student Services IDOR (`src/server/routes/studentServices.ts:390`) | `POST /student-services/requests/:id/documents` validated only `requireAuth` without verifying student ownership or mentor section assignment. | Added `canAccessServiceRequest()` check verifying owning student or authorized Mentor/HOD/Admin before accepting upload. | Verified via live PoC (`403 Forbidden` when Student 1 targets another student's request). |
| 3 | **HIGH** | Cross-Section Mentor Scope Bypass (`studentServices.ts`, `od.ts`) | Mentor role could review/verify service requests, internships, certifications, check OD eligibility by arbitrary `studentId`, or export OD/service reports outside assigned sections. | Added `canStaffManageStudentRecord()` in `studentServices.ts` (review, internship verify, certification verify, reports) and section-scope checks in `od.ts` (`POST /eligibility/check`, `GET /reports`). | Verified via live Mentor Section A vs. Section B tests (`403` + zero Section B leaks in reports). |
| 4 | **HIGH** | Cookie CSRF & Refresh Reuse (`src/server/routes/auth.ts`) | `POST /auth/refresh` and `POST /auth/logout` accepted `SameSite=None` cookies without validating `X-Requested-With: StudSRM`; replaying a revoked refresh token did not revoke the active token family. | Enforced `hasValidCsrfHeader()` on `/refresh` and `/logout`; implemented full family revocation + `REFRESH_TOKEN_REUSE_DETECTED` audit log on revoked-token replay. | Verified via live PoCs (`403` without header; `401` on both replayed & rotated tokens after replay). |
| 5 | **HIGH** | Dev Token Exposure (`src/server/routes/auth.ts`) | `POST /auth/forgot-password` returned `devResetToken` in unauthenticated responses when `NODE_ENV !== 'production'`; `GET /auth/dev-pending-verifications` was open whenever `NODE_ENV !== 'production'`. | Removed `devResetToken` from unauthenticated `/forgot-password` responses; gated `/dev-pending-verifications` behind explicit opt-in `ENABLE_DEV_MAILBOX === 'true'` in non-production. | Verified via live PoCs (`404` on `/dev-pending-verifications`, no token in `/forgot-password`). |
| 6 | **MEDIUM** | Global Error Handling & Rate Limits (`server.ts`) | Missing 4-argument Express error handler leaked raw HTML on malformed JSON or Multer size errors; `/auth/reset-password` and `/auth/verify-email` lacked `authLimiter`. | Added structured JSON global error handler (`400` malformed JSON, `413` payload/file too large, `500` safe generic message) and mounted `authLimiter` on `/reset-password` and `/verify-email`. | Verified via live PoC (`400 {"error":"Malformed JSON request body."}`). |
| 7 | **MEDIUM** | CSV Formula Injection (`src/server/routes/students.ts:188`) | `GET /students/export` escaped CSV quotes/newlines without neutralizing leading `=`, `+`, `-`, `@` formula prefixes. | Applied `sanitizeSpreadsheetCell()` inside `csvEscape` and added `X-Content-Type-Options: nosniff`. | Verified in code and unit-tested sanitizer (`academicEngine.test.ts`). |
| 8 | **MEDIUM** | HOD & Mentor Academic Analytics N+1 Latency (`src/server/routes/academics.ts:1667,1753`) | Sequential `for...of await buildStudentAcademicProfile()` caused **4,503 ms** p50 latency on `GET /academics/analytics/hod`. | Replaced sequential loops with bounded concurrent batching (`CONCURRENCY = 6`) and `Promise.all` for top-level queries. | Verified live benchmark: p50 dropped from **4,503.1 ms -> 1,204.7 ms (3.74x faster / -73.2%)**. |
| 9 | **MEDIUM** | Docker / Env / OpenAPI Drift (`Dockerfile`, `docker-compose.yml`, `.env.example`, `src/db/index.ts`, `dashboards.ts`, `ollamaService.ts`) | `Dockerfile` failed when `package-lock.json` was absent (`bun.lock` repo) and omitted `src/lib`; `docker-compose.yml` used mismatched env names (`PG*`, `QR_HMAC_SECRET`, `OLLAMA_TIMEOUT_MS`); `/openapi.json` still reported v1.0.0 Phase 1. | Fixed `Dockerfile` lockfile fallback & `src/lib` copy; aligned `SQL_*`, `QR_TOKEN_SECRET`, `OD_DOC_SIGNING_SECRET`, `OLLAMA_*` across `docker-compose.yml`, `.env.example`, and `src/db/index.ts`; added URL scheme check in `ollamaService.ts`; updated `/openapi.json` to v2.0.0. | Verified via TypeScript build, live `/openapi.json`, and server restart. |

---

## 4. Build, Lint, Database & Runtime Status

- **TypeScript / Vite Production Build (`compile_applet` / `npm run build`):** PASS
- **Typecheck (`lint_applet` / `tsc --noEmit`):** PASS
- **Unit Tests (`npx tsx --test src/utils/*.test.ts`):** 33 / 33 PASS (1.09s)
- **Live API + Security + Concurrency Integration Suite:** 20 / 20 PASS
- **Playwright Headless Chromium E2E (Scenarios A–E):** PASS with `0` console/page errors
- **Live PostgreSQL Schema Integrity:** 64 tables, 162 foreign keys, 26 unique constraints, 185 indexes, `0` orphan/duplicate records
- **Ollama AI Status in Sandbox:** `DOWN` (not running locally in container); graceful fallback to validated `RULE_ENGINE` verified (`18ms` health check, zero disruption to core modules).
