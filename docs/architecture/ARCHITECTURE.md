# StudSRM Phase 1 — System Architecture

## 1. Purpose & Phase Boundaries
StudSRM is an independent Student Data Management System for the Department of Computer Science & Engineering (CSE). It operates with zero dependency on external university ERP systems and establishes the authoritative student master database for future academic modules.

**Implemented in Phase 1:**
- Role-Based Access Control (RBAC) across `STUDENT`, `FACULTY`, `MENTOR`, `HOD`, and `ADMIN`
- Dual authentication: Email + Password (scrypt hashed, short-lived JWT + HttpOnly rotating refresh tokens) and Google Sign-In via Firebase Authentication
- Mandatory email verification & first-time password activation workflow (`PENDING_VERIFICATION` -> `ACTIVE`)
- Normalized 22-table PostgreSQL database via Drizzle ORM on Cloud SQL
- Transactional Excel/CSV Student Import Engine with template generation, header auto-mapping, row-level validation, duplicate handling, and controlled non-destructive rollback
- Dynamic Student Custom Fields (7 data types) integrated across Directory, Profile, and Import Template/Engine
- Academic Structure Governance (Departments, Programmes, Batches, Semesters, Sections, Faculty & Mentor allocations)
- Immutable Audit Trail for authentication, student mutations, imports, custom fields, and governance approvals

**Explicitly Deferred to Phases 2–5 (Integration-Ready Placeholders Only):**
- Phase 2: Attendance & Timetable
- Phase 3: Internal Assessments & CGPA Tracking
- Phase 4: On-Duty (OD), Leave & Mentor Approvals
- Phase 5: Placement Readiness & Analytics

## 2. Runtime Architecture
```
+-----------------------------------------------------------------------+
|                     React 19 + TypeScript SPA                         |
|   Vite + Tailwind CSS v4 + TanStack Query + React Router v7           |
|   In-memory JWT Access Token | Automatic /auth/refresh rotation       |
+----------------------------------+------------------------------------+
                                   | HTTPS / REST (/api/v1/*)
                                   v
+-----------------------------------------------------------------------+
|               Express REST API Server (server.ts, Port 3000)          |
|   Helmet | Rate Limiter | Cookie Parser | Auth & RBAC Middleware      |
|   Modules: auth, students, imports, customFields, academic, dashboards|
|   Pure Domain Core: src/utils/rbac.ts, src/utils/importEngine.ts      |
+--------------------+---------------------------------+----------------+
                     | Drizzle ORM (Parameterized SQL) | Firebase Admin SDK
                     v                                 v
      +------------------------------+      +---------------------------+
      | Cloud SQL PostgreSQL 16      |      | Firebase Authentication   |
      | 22 Normalized Tables + UUIDs |      | Google OAuth Verification |
      +------------------------------+      +---------------------------+
```

## 3. Authorization & IDOR Enforcement
Every API route validates both authentication and object-level authorization server-side:
- **STUDENT**: Hard-scoped to `student.user_id === req.auth.userId`. Requests for another student UUID return `403 Forbidden`. Cannot alter `register_number`, `institutional_email`, `batch_id`, `section_id`, or `academic_status`.
- **FACULTY**: Read-only access scoped to sections listed in `faculty_assignments` (and `mentor_assignments` if dual-roled).
- **MENTOR**: Read, create, update, and Excel/CSV import scoped strictly to `mentor_assignments`. Privileged identity changes are routed to HOD via `change_requests`.
- **HOD**: Department-wide CSE read oversight, data quality flags, mentor allocations, and change-request approval/rejection.
- **ADMIN**: Full platform governance, user/role administration, custom field lifecycle, import rollback, and system audit logs.
