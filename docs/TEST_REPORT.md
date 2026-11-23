# StudSRM 2.0 — Automated Test & Verification Report (Stage 8)

**Execution Date:** 2026-11-23  
**Build Gate:** `npm run build` (`compile_applet`) PASS · `tsc --noEmit` (`lint_applet`) PASS

---

## 1. Test Suite Summary

| Test Layer | Runner / Tool | Cases Executed | Passed | Failed | Duration |
|---|---|---:|---:|---:|---:|
| **Domain Engine Unit Tests** | `node:test` (`npx tsx --test src/utils/*.test.ts`) | 33 | **33** | 0 | 1.09 s |
| **Live API Integration & Cross-Role Security PoCs** | Live HTTP against `http://127.0.0.1:3000` + Cloud SQL | 20 | **20** | 0 | ~24 s |
| **Live Phase 2 Concurrent QR Attendance Verification** | Parallel `Promise.all` scan + dup + tamper + cancel | 6 assertions | **6** | 0 | ~3 s |
| **Playwright Headless E2E (Scenarios A–E)** | `playwright-cli` Chromium (`1440x900`) | 5 role journeys | **5** | 0 | ~75 s |

---

## 2. Domain Engine Unit Tests (33 / 33 PASS)

| Test File | Tests | Covered Business Logic |
|---|---:|---|
| `src/utils/academicEngine.test.ts` | 6 | Mark bounds validation, missing-vs-zero weighted internal averages, grade scale mapping, SGPA/CGPA credit & backlog & repeat calculation, formula sanitization, academic risk classification |
| `src/utils/attendanceEngine.test.ts` | 5 | Signed minimal QR payload (zero PII), tamper/wrong-secret/foreign-QR rejection, cancelled-session exclusion & OD reconciliation, shortage recovery math, geofence Haversine math |
| `src/utils/importEngine.test.ts` | 3 | Register number normalization & email convention, smart column auto-mapping with custom fields, duplicate & mentor class isolation validation |
| `src/utils/odWorkflowEngine.test.ts` | 5 | Date/time/overlap validation, subject-wise 75% eligibility (not overall average), Mentor->HOD->Final state machine, non-destructive PRESENT preservation on OD approval, signed private document tokens |
| `src/utils/phase5AnalyticsEngine.test.ts` | 4 | Attendance intelligence projections, placement criteria evaluation, weighted development scorecard, Phase 5 critical risk classification |
| `src/utils/rbac.test.ts` | 5 | Student IDOR isolation, Mentor section isolation, HOD read-only department visibility, Admin full governance, password complexity rules |
| `src/utils/smartQueryEngine.test.ts` | 5 | SQL & prompt injection blocking, natural-language deterministic planning (CGPA, internships, attendance, certifications, OD, globalisation, section comparisons), unsupported-question flagging, DSL plan validator |

---

## 3. Live API Integration, Security & Concurrency Tests (20 / 20 PASS)

1. **Multi-Role Authentication:** `ADMIN`, `HOD`, `MENTOR`, `FACULTY`, `STUDENT` #1 (`RA2411003050218`), `STUDENT` #2 (`RA2411003050219`) all authenticated (`200 OK`).
2. **CSRF Defense (`Sec PoC #1`):** `POST /api/v1/auth/refresh` without `X-Requested-With: StudSRM` rejected with `403`.
3. **Refresh Rotation & Replay Revocation (`Sec PoC #2`):** Valid refresh rotated cookie (`200`); replaying prior cookie returned `401` and revoked the newer rotated cookie (`401`).
4. **Dev Token Hardening (`Sec PoC #3 & #4`):** `GET /api/v1/auth/dev-pending-verifications` returned `404`; `POST /api/v1/auth/forgot-password` returned only `{ "message": "..." }` (zero token leak).
5. **Global JSON Error Handler (`Sec PoC #5`):** Malformed `{bad json` returned clean `400 {"error":"Malformed JSON request body."}`.
6. **OD Signed URL Forgery Blocked (`Sec PoC #6`):** Token signed with legacy static fallback secret rejected with `403`.
7. **Student-to-Student IDOR Blocked:** Student 1 targeting Student 2 returned `403` across `/students/:id`, `/custom-fields/students/:id`, `/academics/calculations/student/:id`, and `/analytics/student-profile/:id`.
8. **Mentor Section Isolation:** Mentor A blocked (`403`) on Section B attendance detail & OD eligibility check; `0` Section B records returned in Student Directory and OD Reports.
9. **Service Request Upload IDOR Blocked (`Sec PoC #7`):** Student 1 uploading a PDF to another student's service request rejected with `403`.
10. **Faculty Privilege Boundary:** Faculty blocked (`403`) on `/dashboard/admin`, `/audit-logs`, and `/academics/analytics/hod`.
11. **Phase 1 Dashboards:** All 5 role dashboards returned `200`.
12. **Phase 2 Live Concurrent QR Attendance:** Session created (`201`), rotating QR issued (`200`), 2 students scanned concurrently (`201`, `201`), duplicate scan rejected (`409 ALREADY_RECORDED`), tampered payload rejected (`400 INVALID_SIGNATURE`), test session cleanly cancelled (`200`).
13. **Phase 2 Student Analytics:** `/attendance/my-summary` (`83.3%`), `/my-subjects`, `/my-records` all returned `200`.
14. **Phase 3 Academic Analytics:** All 5 role academic analytics endpoints returned `200`; Student 1 CGPA `9.5` verified.
15. **Phase 4 OD & Student Services:** Live subject-wise eligibility (`EXCEPTION_REQUIRED`), student overview, mentor approval queue (`1` pending), and Student Services overviews all returned `200`.
16. **Phase 5 Smart Query Security & Scope:** SQL injection (`400`), prompt override (`400`), Student self-scoped query (`1` row), HOD query (`3` rows via `RULE_ENGINE`).
17. **Phase 5 Analytics, Placement & Health:** All 12 endpoints + `/openapi.json` (`v2.0.0`) returned `200`; Ollama unreachable reported cleanly as `DOWN` in `18ms`.
18. **Phase 5 Reports & Download IDOR:** Live `PDF` (`3,525B`, verified `%PDF-` magic header), `XLSX`, and `CSV` generated (`201`); Student 1 blocked (`403`) from downloading HOD's PDF.

---

## 4. Playwright End-to-End Browser Verification (Scenarios A–E)

Executed in headless Chromium (`1440x900`) against live `http://127.0.0.1:3000`:

| Scenario | Role Account | Verified Browser Journeys & Visual Checks | Console / Page Errors | Result |
|---|---|---|---|---|
| **A — Student** | `ra2411003050218ist@gmail.com` | Login -> `/student` portal (`RA2411003050218` identity & custom fields rendered) -> `/student/attendance` -> `/student/od` | `0` | **PASS** |
| **B — Faculty** | `faculty.cse@studsrm.edu` | Login -> `/faculty` -> `/faculty/attendance` (3 assigned subjects, 4 completed sessions, cancelled test session accurately displayed) | `0` | **PASS** |
| **C — Mentor** | `mentor.cse@studsrm.edu` | Login -> `/mentor` -> `/students` (Section A mentee directory loaded cleanly) | `0` | **PASS** |
| **D — HOD** | `hod.cse@studsrm.edu` | Login -> `/hod` -> `/analytics` (CGPA distribution chart, section comparison table, KPIs rendered cleanly) -> `/smart-query` | `0` | **PASS** |
| **E — Admin** | `admin.cse@studsrm.edu` | Login -> `/admin` (Control Center KPIs, live audit log stream showing login/QR events) -> `/reports` | `0` | **PASS** |
