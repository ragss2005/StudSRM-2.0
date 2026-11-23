# StudSRM 2.0 — REST API Inventory (Stage 5)

**Base Path:** `/api/v1`  
**OpenAPI Discovery:** `GET /api/v1/openapi.json` (version `2.0.0`)  
**Total Implemented Endpoints:** **218** across 14 route modules  
**Frontend-Backend Parity Audit:** All 193 frontend `apiFetch()` / `downloadAuthenticatedFile()` / `fetch('/api/v1/...')` call sites were statically matched against live Express route definitions — **0 broken or missing endpoints**.

---

## Global Conventions

- **Authentication:** `Authorization: Bearer <JWT>` (HS256, 15m default TTL) with automatic refresh via HttpOnly `studsrm_rt` cookie (`POST /api/v1/auth/refresh`, requiring `X-Requested-With: StudSRM`). Firebase ID tokens are also accepted for Google SSO exchange (`POST /api/v1/auth/firebase`).
- **Standard Error Responses:** JSON `{ "error": "...", "code"?: "..." }` using `400` (validation/malformed JSON), `401` (unauthenticated/expired), `403` (RBAC/IDOR/CSRF violation), `404` (not found), `409` (conflict/duplicate scan), `413` (upload size limit), `423` (locked account), `429` (rate limit), `500` (generic server error, no stack trace).
- **Rate Limits:** `authLimiter` (30 req / 15m on `/auth/login`, `/forgot-password`, `/reset-password`, `/verify-email`), `scanLimiter` (30 req / 5m on `/attendance/scan`), `smartQueryLimiter` (40 req / 10m on `/smart-query/execute`).

---

## 1. Authentication & Session (`src/server/routes/auth.ts` — 10 Endpoints)

| Method | Endpoint | Access / Role | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Public (rate-limited) | Institutional email + password login; issues JWT + rotated `studsrm_rt` cookie |
| `POST` | `/api/v1/auth/firebase` | Public | Exchanges Firebase Google Sign-In ID token for provisioned StudSRM session |
| `POST` | `/api/v1/auth/refresh` | Cookie + CSRF header | Rotates refresh token; revokes entire token family on reuse detection |
| `POST` | `/api/v1/auth/logout` | Cookie + CSRF header | Revokes current refresh token and clears cookie |
| `POST` | `/api/v1/auth/verify-email` | Public (rate-limited) | Verifies email token and activates student account with strong password |
| `POST` | `/api/v1/auth/forgot-password` | Public (rate-limited) | Creates hashed password reset token without leaking tokens in response |
| `POST` | `/api/v1/auth/reset-password` | Public (rate-limited) | Resets password using valid token and revokes all prior refresh sessions |
| `POST` | `/api/v1/auth/change-password` | Authenticated | Changes current user password after verifying old password |
| `GET` | `/api/v1/auth/me` | Authenticated | Returns verified user identity, roles, and class/mentor assignments |
| `GET` | `/api/v1/auth/dev-pending-verifications` | Opt-in Dev Only (`ENABLE_DEV_MAILBOX=true`) | Returns 404 by default; dev-only mailbox when explicitly enabled |

---

## 2. Student Directory, Custom Fields & Imports (22 Endpoints)

### Students (`src/server/routes/students.ts` — 8 Endpoints)
- `GET /api/v1/students` `[AUTHENTICATED]` — Role-scoped student directory with search, filters, sorting, pagination
- `GET /api/v1/students/search` `[AUTHENTICATED]` — Scoped quick search by register number, name, or email
- `GET /api/v1/students/export` `[ADMIN, HOD, MENTOR, FACULTY]` — Formula-sanitized CSV export
- `GET /api/v1/students/:id` `[AUTHENTICATED]` — IDOR-protected student profile + custom fields
- `POST /api/v1/students` `[ADMIN, MENTOR]` — Create student + `PENDING_VERIFICATION` account
- `PUT /api/v1/students/:id` `[AUTHENTICATED]` — Field-level role-scoped edits (students: contact fields only)
- `PATCH /api/v1/students/:id/status` `[ADMIN]` — Change account status (suspend/deactivate/activate)
- `GET /api/v1/students/:id/custom-fields` `[AUTHENTICATED]` — Scoped dynamic custom field values

### Dynamic Custom Fields (`src/server/routes/customFields.ts` — 5 Endpoints)
- `GET /api/v1/custom-fields` `[AUTHENTICATED]` — List custom field definitions
- `POST /api/v1/custom-fields` `[ADMIN, HOD, MENTOR]` — Create dynamic custom field
- `PUT /api/v1/custom-fields/:id` `[ADMIN, HOD, MENTOR]` — Edit custom field definition
- `PATCH /api/v1/custom-fields/:id/status` `[ADMIN, HOD]` — Non-destructive activate/deactivate
- `GET /api/v1/custom-fields/students/:studentId` `[AUTHENTICATED]` — Scoped student custom field values

### Student Excel/CSV Import Engine (`src/server/routes/imports.ts` — 9 Endpoints)
- `GET /api/v1/imports/templates/students` `[ADMIN, MENTOR, HOD]` — Download XLSX/CSV template with active custom fields
- `POST /api/v1/imports/students/upload` `[ADMIN, MENTOR]` — Parse XLSX/CSV, auto-map columns, validate rows
- `POST /api/v1/imports/students/:jobId/mapping` `[ADMIN, MENTOR]` — Override column mapping & re-validate
- `GET /api/v1/imports/students/:jobId/preview` `[ADMIN, MENTOR, HOD]` — Inspect validated preview rows & errors
- `POST /api/v1/imports/students/:jobId/confirm` `[ADMIN, MENTOR]` — Transactional commit of valid rows
- `POST /api/v1/imports/students/:jobId/cancel` `[ADMIN, MENTOR]` — Cancel pending import job
- `POST /api/v1/imports/students/:jobId/rollback` `[ADMIN, HOD]` — Non-destructive rollback of unverified imported accounts
- `GET /api/v1/imports/history` `[ADMIN, HOD, MENTOR]` — Scoped import job history
- `GET /api/v1/imports/:jobId/errors` `[ADMIN, HOD, MENTOR]` — Row-level error report (JSON/CSV)

---

## 3. Academic Structure, Users & Governance (`src/server/routes/academic.ts` — 29 Endpoints)

- `GET/POST /api/v1/departments`, `GET/POST /api/v1/programmes`, `GET/POST /api/v1/batches`, `GET/POST /api/v1/semesters`, `GET/POST /api/v1/sections` (`GET` authenticated, `POST` `[ADMIN]`)
- `GET/POST/PUT /api/v1/faculty`, `GET /api/v1/faculty/:id` (Staff read, `[ADMIN]` create)
- `GET/POST/DELETE /api/v1/mentors/assignments`, `GET/POST/DELETE /api/v1/faculty/assignments` (`[ADMIN]` write)
- `GET/POST /api/v1/users`, `PATCH /api/v1/users/:id/status`, `PUT /api/v1/users/:id/roles` (`[ADMIN]`)
- `GET/POST /api/v1/change-requests`, `PATCH /api/v1/change-requests/:id` (`[MENTOR, HOD, ADMIN]` create, `[HOD, ADMIN]` approve/reject)
- `GET/PUT /api/v1/settings` (`[ADMIN, HOD]`)

---

## 4. Phase 2 — Dynamic QR Attendance (`src/server/routes/attendance.ts` — 33 Endpoints)

- **Faculty Sessions & Rotating QR:** `GET /assignments`, `POST /sessions`, `GET /sessions`, `GET /sessions/:sessionId`, `GET /sessions/:sessionId/records`, `GET /sessions/:sessionId/summary`, `POST /sessions/:sessionId/start`, `POST /sessions/:sessionId/close`, `POST /sessions/:sessionId/cancel`, `POST /sessions/:sessionId/qr-token`, `GET /sessions/:sessionId/qr-status`, `GET /sessions/:sessionId/stream` (SSE live updates) `[FACULTY, MENTOR, HOD, ADMIN]`
- **Student QR Scanning & Analytics:** `POST /scan` `[STUDENT]` (rate-limited, HMAC + server-time + enrollment + unique DB constraint), `GET /my-summary`, `GET /my-subjects`, `GET /my-records` `[STUDENT]`
- **Manual Adjustments & Corrections:** `POST /records/manual`, `PATCH /records/:recordId` `[FACULTY, MENTOR, ADMIN]`, `GET /correction-requests` `[ALL]`, `POST /correction-requests` `[STUDENT]`, `PATCH /correction-requests/:id` `[FACULTY, MENTOR, HOD, ADMIN]`
- **Role Dashboards, Policies & Reports:** `GET /faculty/overview`, `GET /mentor/overview`, `GET /mentor/students`, `GET /mentor/shortage`, `GET /mentor/student/:studentId` (section-scoped), `GET /hod/overview`, `GET /hod/department-summary`, `GET /admin/overview`, `GET/PUT /admin/policies`, `GET /admin/audit-logs`, `GET /reports/export`

---

## 5. Phase 3 — Academic Performance (`academics.ts` + `academicImports.ts` — 44 Endpoints)

- **Assessments & Internal Marks (CLA-1, CLA-2, Tasks 1–3):** `GET/POST/PUT /assessments`, `GET/DELETE /assessments/:assessmentId`, `GET /internal-marks`, `GET /internal-marks/student/:studentId`, `POST /internal-marks`, `POST /internal-marks/submit`, `POST /internal-marks/:markId/correct`
- **Semester Results, Grade Scales & Policies:** `GET/POST /semester-results`, `GET /semester-results/student/:studentId`, `POST /semester-results/:resultId/correct`, `GET/POST/PUT /grading-scales`, `GET/PUT /policies`
- **SGPA/CGPA Calculations & Analytics:** `GET /calculations/student/:studentId`, `POST /calculations/student/:studentId/recalculate`, `GET /calculations/student/:studentId/history`, `GET /analytics/{student,faculty,mentor,hod,admin}`
- **Discrepancies, Exports & Audit:** `POST /discrepancies`, `GET /discrepancies/my-requests`, `GET /discrepancies/assigned`, `PATCH /discrepancies/:requestId/review`, `GET /reports/export`, `GET /audit-logs`
- **Bulk Import Pipelines (`academicImports.ts` — 12 Endpoints):** `/internal-marks/template`, `/internal-marks/import/{preview,confirm,history,:jobId,:jobId/errors}` `[FACULTY, MENTOR, HOD, ADMIN]`; `/semester-results/template`, `/semester-results/import/{preview,confirm,history,:jobId,:jobId/errors}` `[HOD, ADMIN]`

---

## 6. Phase 4 — OD Management & Student Services (36 Endpoints)

### OD Management (`src/server/routes/od.ts` — 23 Endpoints)
- `POST /eligibility/check` `[AUTHENTICATED]` (student self-only; mentor section-scoped; HOD/Admin dept-wide)
- `POST /applications` `[STUDENT]`, `GET /applications/my` `[STUDENT]`, `GET /applications/:id` `[AUTHENTICATED]`, `POST /applications/:id/cancel` `[STUDENT, ADMIN]`
- `POST /applications/:id/documents` `[AUTHENTICATED]`, `GET /documents/:docId/signed-url` `[AUTHENTICATED]`, `GET /documents/:docId/download` `[SIGNED_TOKEN or AUTHENTICATED]`
- `GET /approvals/pending`, `POST /approvals/:applicationId/{approve,reject,request-information}` `[MENTOR, HOD, ADMIN]`, `POST /approvals/:applicationId/respond` `[STUDENT]`
- `POST /applications/:id/reconcile` `[HOD, ADMIN]`, `GET /student/overview` `[STUDENT]`, `GET /staff/overview` `[STAFF]`
- `GET/PUT /policies`, `GET/POST/PUT /categories`, `GET /reports` (mentor section-scoped), `GET /audit-logs` `[HOD, ADMIN]`

### Student Services, Internships & Certifications (`src/server/routes/studentServices.ts` — 13 Endpoints)
- `GET /overview` `[AUTHENTICATED]`, `GET/POST/PUT /categories`
- `POST /requests` `[STUDENT]`, `PATCH /requests/:id/review` `[MENTOR(scoped), HOD, ADMIN]`, `POST /requests/:id/documents` `[OWNER / SCOPED STAFF]`
- `POST /internships` `[STUDENT]`, `POST /internships/:id/verify` `[MENTOR(scoped), HOD, ADMIN]`
- `POST /certifications` `[STUDENT]`, `POST /certifications/:id/verify` `[MENTOR(scoped), HOD, ADMIN]`
- `GET /reports` `[MENTOR(scoped), HOD, ADMIN]`, `GET /audit-logs` `[HOD, ADMIN]`

---

## 7. Phase 5 — Smart Query, Analytics, Reports, Dashboards & Health (44 Endpoints)

- **Smart Query (`smartQuery.ts` — 8 Endpoints):** `GET /health`, `GET /suggestions`, `POST /execute` (rate-limited), `POST /export`, `GET /history`, `GET /history/:id`, `DELETE /history/:id`, `DELETE /history` — all `[AUTHENTICATED]` with strict role-scoped dataset loading.
- **Analytics & Placement (`analyticsPhase5.ts` — 12 Endpoints):** `GET /{overview,academic,attendance,internships,certifications,placement,academic-risk}` `[STAFF]`, `PUT /scorecard-policy`, `POST /placement/criteria`, `DELETE /placement/criteria/:id`, `GET /admin-insights` `[HOD, ADMIN]`, `GET /student-profile/:studentId` `[AUTHENTICATED + SCOPE]`.
- **Reports, Alerts, Preferences & Health (`reportsPhase5.ts` — 13 Endpoints):** `GET /reports/catalog`, `POST /reports/generate`, `GET /reports`, `GET /reports/:id`, `GET /reports/:id/download` (owner or HOD/Admin only), `GET /notifications/unread-count`, `PATCH /notifications/read-all`, `POST /notifications/scan-alerts`, `GET/PUT /dashboard/preferences`, `GET /health/ollama`, `GET /health/database`, `GET /health/history`.
- **Core Dashboards, Audit & Discovery (`dashboards.ts` — 11 Endpoints):** `GET /dashboard/{student,faculty,mentor,hod,admin}`, `GET /audit-logs`, `GET /audit-logs/:id`, `GET /notifications`, `PATCH /notifications/:id/read`, `GET /health` `[PUBLIC]`, `GET /openapi.json` `[PUBLIC]`.
