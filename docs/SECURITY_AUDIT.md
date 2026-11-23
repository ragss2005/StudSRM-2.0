# StudSRM 2.0 — Comprehensive Security Audit Report (Stage 9)

**Audit Date:** 2026-11-23  
**Scope:** Threat modeling, static code inspection across all 14 backend route modules + services + frontend API client, `bun audit` dependency scan, live cross-role/IDOR/CSRF/injection PoC verification, and same-turn remediation.

---

## 1. Executive Summary

| Severity | Found | Fixed in Code | Remaining / Advisory |
|---|---:|---:|---|
| **CRITICAL** | 0 | 0 | 0 |
| **HIGH** | 5 | **5** | 0 (see dependency note below) |
| **MEDIUM** | 3 | **3** | 0 |
| **LOW / INFORMATIONAL** | 2 | 1 | 1 (upstream transitive/library advisories documented) |

All **5 HIGH** and **3 MEDIUM** application-code findings discovered during the audit were remediated immediately and verified via live Proof-of-Concept (PoC) HTTP requests against the running server.

---

## 2. Remediated Application Vulnerabilities (Verified Fixed)

### [HIGH-01] Hardcoded Fallback Secret for Private OD Document Signed URLs
- **Location:** `src/server/routes/od.ts:62-66` (pre-fix)
- **Vulnerability:** `DOC_TOKEN_SECRET` fell back to the hardcoded literal `'studsrm-private-doc-signing-secret-v1'` when `OD_DOC_SIGNING_SECRET` and `JWT_ACCESS_SECRET` were unset. Because `GET /api/v1/od/documents/:docId/download?token=...` bypasses JWT authentication when a valid signed token is supplied, an attacker knowing a document UUID could forge valid HMAC tokens offline and download any student's private OD attachment.
- **Remediation:** Replaced static literal with a per-process CSPRNG ephemeral fallback (`crypto.randomBytes(32).toString('hex')`), unified secret lookup (`OD_DOC_SIGNING_SECRET` -> `JWT_SECRET`), sanitized `Content-Disposition` filename (`attachment`), and added `X-Content-Type-Options: nosniff`.
- **Live PoC Verification:** Submitting a freshly forged HMAC-SHA256 token signed with `'studsrm-private-doc-signing-secret-v1'` to `GET /api/v1/od/documents/00000000-0000-0000-0000-000000000001/download` returned **`403 Forbidden`**.

### [HIGH-02] Missing Ownership & Scope Check on Service Request Document Uploads (IDOR)
- **Location:** `src/server/routes/studentServices.ts:390-436` (pre-fix)
- **Vulnerability:** `POST /api/v1/student-services/requests/:id/documents` required authentication (`requireAuth`) but did not verify that the caller owned the target service request or held staff authority over that student's section, enabling cross-student attachment injection.
- **Remediation:** Added `canAccessServiceRequest(ctx, sr.studentId)` enforcing strict student ownership or authorized Mentor (assigned section) / HOD / Admin access.
- **Live PoC Verification:** Student 1 (`RA2411003050218`) uploading a PDF to another student's service request returned **`403 Forbidden`**.

### [HIGH-03] Cross-Section Mentor Scope Bypass in Student Services & OD Modules
- **Location:** `src/server/routes/studentServices.ts` (`PATCH /requests/:id/review`, `POST /internships/:id/verify`, `POST /certifications/:id/verify`, `GET /reports`) & `src/server/routes/od.ts` (`POST /eligibility/check`, `GET /reports`)
- **Vulnerability:** Mentors were restricted to their assigned sections on read overviews, but mutation endpoints and CSV/XLSX report exports lacked section-membership enforcement, allowing a Mentor assigned to Section A to check eligibility, export reports, or verify/review records of Section B students.
- **Remediation:** Added `canStaffManageStudentRecord()` across all Student Services review/verify/export routes and section-scope checks on `POST /od/eligibility/check` and `GET /od/reports`.
- **Live PoC Verification:** Mentor A (`mentor.cse@studsrm.edu`) calling `POST /api/v1/od/eligibility/check` with a Section B `studentId` returned **`403 Forbidden`**; `GET /api/v1/od/reports?format=json` returned **0 Section B records**.

### [HIGH-04] Missing CSRF Guard on Cookie-Authenticated Auth Endpoints & Missing Token Family Revocation
- **Location:** `src/server/routes/auth.ts:253-329` (pre-fix)
- **Vulnerability:** Because production refresh cookies use `SameSite=None; Secure; Partitioned` for embedded HTTPS compatibility, `POST /api/v1/auth/refresh` and `POST /api/v1/auth/logout` were exposed to cross-site request forgery if custom headers were not enforced. Additionally, replaying a previously rotated/revoked refresh token rejected the request without revoking the user's active token family.
- **Remediation:** Enforced `X-Requested-With: StudSRM` verification (`hasValidCsrfHeader`) on `/auth/refresh` and `/auth/logout`; implemented full user token-family revocation + `REFRESH_TOKEN_REUSE_DETECTED` audit logging when a revoked refresh token is replayed.
- **Live PoC Verification:** `POST /api/v1/auth/refresh` with valid cookie but missing `X-Requested-With` returned **`403 Forbidden`**; replaying a rotated cookie returned **`401 Unauthorized`** AND immediately invalidated the newer rotated cookie (`401 Unauthorized`).

### [HIGH-05] Unauthenticated Exposure of Password Reset & Verification Tokens When `NODE_ENV !== 'production'`
- **Location:** `src/server/routes/auth.ts:435-461, 594` (pre-fix)
- **Vulnerability:** `POST /api/v1/auth/forgot-password` returned `devResetToken` directly in the unauthenticated JSON response whenever `NODE_ENV !== 'production'`, enabling instant takeover of any account (including `ADMIN`/`HOD`) in staging or misconfigured deployments. `GET /api/v1/auth/dev-pending-verifications` was also open by default whenever `NODE_ENV` was unset.
- **Remediation:** Permanently removed `devResetToken` from `/auth/forgot-password` responses (never storing or returning plaintext reset tokens) and gated `/auth/dev-pending-verifications` behind explicit opt-in `ENABLE_DEV_MAILBOX === 'true'` (non-production only).
- **Live PoC Verification:** `GET /api/v1/auth/dev-pending-verifications` returned **`404 Not Found`**; `POST /api/v1/auth/forgot-password` returned only `{"message": "..."}` with zero token fields.

### [MEDIUM-01] Missing Global Express Error Handler & Rate Limits on Recovery Endpoints
- **Location:** `server.ts:95-117`
- **Remediation:** Added a 4-argument Express error handler returning structured JSON (`400` malformed JSON, `413` oversized upload, `500` generic message without stack traces) and applied `authLimiter` to `/auth/reset-password` and `/auth/verify-email`.
- **Live PoC Verification:** Sending `{bad json` to `POST /api/v1/auth/login` returned **`400 {"error":"Malformed JSON request body."}`**.

### [MEDIUM-02] CSV Formula Injection in Student Directory Export
- **Location:** `src/server/routes/students.ts:188-226`
- **Remediation:** Wrapped every exported field in `sanitizeSpreadsheetCell()` (prefixing leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`) and added `X-Content-Type-Options: nosniff`.

### [MEDIUM-03] Ollama Base URL Protocol Validation
- **Location:** `src/server/services/ollamaService.ts:19-31`
- **Remediation:** Validated `OLLAMA_BASE_URL` strictly against `http:` / `https:` URL schemes before issuing outbound requests.

---

## 3. Dependency Vulnerability Scan (`bun audit`)

Executed read-only `bun audit` against `bun.lock`:

| Package | Advisory Severity | Path / Context | Assessment & Mitigation Plan |
|---|---|---|---|
| `xlsx@0.18.5` | High (Prototype Pollution, ReDoS) | Direct dependency (`imports.ts`, `academicImports.ts`, `reportGeneratorService.ts`) | **Known npm registry limitation:** SheetJS ceased publishing `xlsx` > `0.18.5` on public npm. Mitigated in code via strict file-size caps (`10–15 MB`), MIME/extension allowlists, staff-only upload RBAC (`ADMIN`/`MENTOR`/`FACULTY`/`HOD`), and formula sanitization. **Production recommendation:** Migrate Excel I/O to `exceljs` in the next maintenance release. |
| `@grpc/grpc-js@1.9.16` | High / Low (transitive) | `firebase` / `firebase-admin` -> `@google-cloud/firestore` | Transitive dependency inside Firebase SDK (Firestore is not used; only Firebase Auth ID token verification is used). Upgrade `firebase` / `firebase-admin` when upstream bumps `@grpc/grpc-js >= 1.13.6`. |
| `esbuild@0.18.20 / 0.25.12` | Moderate (dev-only) | `drizzle-kit` / `vite` / `tsx` | Dev server only — not shipped in production runtime container (`dist/` static bundle). |

---

## 4. Verified Baseline Security Controls

- **Zero Raw SQL / AI SQL Execution:** All database access uses parameterized Drizzle ORM queries (`0` occurrences of `sql.raw`). Smart Query compiles to a strict allowlisted JSON DSL (`SMART_QUERY_ALLOWED_FIELDS`) and never executes AI-generated SQL.
- **Zero PII Sent to Ollama:** `ollamaService.ts` sends only the question + allowlisted schema metadata for planning, and aggregate counts only for explanation.
- **Password Storage:** `crypto.scryptSync` with 16-byte random salt and `crypto.timingSafeEqual` comparison; 5-strike 15-minute account lockout (`423 Locked`).
- **Token Storage (Frontend):** Access token stored strictly in JS memory (`src/services/api.ts`), never `localStorage` or `sessionStorage`.
- **XSS Prevention:** Zero uses of `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `child_process` across `src/`.
- **QR Attendance Anti-Spoofing:** HMAC-SHA256 signed rotating tokens, server-side expiry check, enrollment snapshot verification, unique `(session_id, student_id)` constraint, student identity derived strictly from verified JWT.
