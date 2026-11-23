# StudSRM 2.0 — Database Integration Report (Stage 3)

**Database Engine:** Managed Cloud SQL PostgreSQL 16 (`asia-south1`)  
**ORM Layer:** Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`)  
**Migration Blueprints:** Flyway SQL scripts `V1`–`V5` (`backend/src/main/resources/db/migration/`)  
**Inspection Method:** Live read-only SQL queries executed directly against Cloud SQL (`information_schema`, `pg_stat_user_tables`, `pg_indexes`).

---

## 1. Live Database Health & Structural Summary

| Metric | Live Measured Value | Status |
|---|---:|---|
| Base Tables (`public` schema) | **64** | Verified |
| Foreign Key Constraints | **162** | Verified |
| Unique Constraints | **26** | Verified |
| Indexes (including PKs & composites) | **185** | Verified |
| Active Students | **11** | Verified |
| Distinct `register_number` Values | **11 / 11 (100% unique)** | Verified |
| Students Missing `user_id` Link | **0** | Verified |
| Orphan Student -> Batch / Section Links | **0 / 0** | Verified |
| Duplicate `(student_id, session_id)` Attendance Records | **0** | Verified |
| Orphan Records (Attendance / Marks / Results / OD / Services) | **0** | Verified |

---

## 2. Schema Inventory Across All Five Phases (64 Tables)

### Phase 1 — Identity, RBAC, Academic Structure & Imports (20 Tables)
| Table | Columns | FKs | Indexes | Live Rows |
|---|---:|---:|---:|---:|
| `departments` | 7 | 0 | 2 | 1 |
| `programmes` | 7 | 1 | 3 | 2 |
| `batches` | 7 | 1 | 3 | 2 |
| `semesters` | 8 | 1 | 3 | 4 |
| `sections` | 7 | 3 | 3 | 5 |
| `roles` | 4 | 0 | 2 | 5 |
| `users` | 11 | 0 | 4 | 17 |
| `user_roles` | 5 | 3 | 3 | 20 |
| `refresh_tokens` | 7 | 1 | 3 | 29 |
| `verification_tokens` | 8 | 1 | 3 | 3 |
| `students` | 21 | 5 | 7 | 11 |
| `faculty` | 11 | 2 | 5 | 4 |
| `mentor_assignments` | 9 | 5 | 3 | 3 |
| `faculty_assignments` | 12 | 6 | 2 | 5 |
| `student_custom_fields` | 17 | 4 | 3 | 5 |
| `student_custom_field_values` | 6 | 3 | 3 | 33 |
| `import_jobs` | 24 | 4 | 3 | 0 |
| `import_job_errors` | 8 | 1 | 2 | 0 |
| `change_requests` | 12 | 2 | 2 | 1 |
| `audit_logs` / `notifications` / `system_settings` | 12 / 10 / 7 | 1 / 1 / 1 | 3 / 3 / 2 | 34 / 13 / 5 |

### Phase 2 — Dynamic QR Attendance (8 Tables)
| Table | Columns | FKs | Indexes | Live Rows |
|---|---:|---:|---:|---:|
| `attendance_policies` | 20 | 2 | 3 | 1 |
| `class_sessions` | 23 | 7 | 6 | 6 |
| `attendance_enrollment_snapshots` | 5 | 2 | 4 | 30 |
| `attendance_qr_tokens` | 8 | 1 | 5 | 0 |
| `attendance_records` | 11 | 3 | 5 | 30 |
| `attendance_scan_events` | 8 | 2 | 5 | 0 |
| `attendance_correction_requests` | 12 | 4 | 4 | 0 |
| `attendance_audit_logs` | 13 | 4 | 4 | 1 |

### Phase 3 — Academic Performance, Internal Marks & SGPA/CGPA (12 Tables)
| Table | Columns | FKs | Indexes | Live Rows |
|---|---:|---:|---:|---:|
| `academic_policies` | 25 | 2 | 3 | 1 |
| `grade_scales` | 14 | 1 | 2 | 8 |
| `internal_assessments` | 24 | 8 | 4 | 5 |
| `internal_marks` | 13 | 4 | 4 | 25 |
| `internal_mark_import_jobs` | 24 | 5 | 3 | 0 |
| `internal_mark_import_errors` | 9 | 1 | 2 | 0 |
| `semester_results` | 28 | 7 | 4 | 40 |
| `semester_result_import_jobs` | 24 | 5 | 2 | 0 |
| `academic_import_errors` | 9 | 1 | 2 | 0 |
| `academic_calculation_snapshots` | 15 | 3 | 2 | 2 |
| `academic_discrepancy_requests` | 18 | 6 | 3 | 1 |
| `academic_record_audit_logs` | 13 | 2 | 3 | 1 |

### Phase 4 — OD Management & Student Services (14 Tables)
| Table | Columns | FKs | Indexes | Live Rows |
|---|---:|---:|---:|---:|
| `od_policies` | 21 | 2 | 2 | 1 |
| `od_categories` | 8 | 0 | 2 | 10 |
| `od_applications` | 32 | 7 | 4 | 3 |
| `od_application_subjects` | 10 | 1 | 2 | 9 |
| `od_approval_steps` | 14 | 3 | 2 | 9 |
| `od_approval_history` | 13 | 3 | 2 | 7 |
| `od_attachments` | 10 | 2 | 2 | 0 |
| `od_attendance_links` | 9 | 4 | 2 | 1 |
| `approval_notifications` | 9 | 2 | 2 | 0 |
| `student_service_categories` | 8 | 0 | 2 | 8 |
| `student_service_requests` | 15 | 4 | 3 | 2 |
| `student_service_documents` | 10 | 2 | 1 | 0 |
| `student_internships` | 23 | 3 | 2 | 2 |
| `student_certifications` | 18 | 3 | 2 | 3 |
| `student_service_audit_logs` | 12 | 1 | 1 | 0 |

### Phase 5 — AI Smart Query, Placement, Reports & Observability (7 Tables)
| Table | Columns | FKs | Indexes | Live Rows |
|---|---:|---:|---:|---:|
| `smart_query_history` | 12 | 1 | 3 | 9 |
| `placement_eligibility_criteria` | 17 | 3 | 2 | 2 |
| `scorecard_policies` | 10 | 2 | 2 | 1 |
| `generated_reports` | 15 | 1 | 3 | 3 |
| `user_dashboard_preferences` | 4 | 1 | 2 | 0 |
| `alert_dispatch_logs` | 5 | 1 | 3 | 5 |
| `ai_service_health_logs` | 7 | 0 | 2 | 7 |

---

## 3. Verified Unique Constraints & Identity Integrity

All 26 `UNIQUE` constraints enforced directly in PostgreSQL were verified:
- **Canonical Student Identity:** `students_register_number_unique` (`register_number`), `students_institutional_email_unique` (`institutional_email`), `students_user_id_unique` (`user_id`). Every downstream phase references `students.id` via FK (`attendance_records`, `internal_marks`, `semester_results`, `od_applications`, `student_internships`, `student_certifications`, `student_service_requests`, `student_custom_field_values`).
- **Duplicate Prevention:** Composite unique index on `(session_id, student_id)` in `attendance_records` guarantees atomic duplicate scan rejection (`409 ALREADY_RECORDED`) even under concurrent submissions; `alert_dispatch_logs_dedup_key_unique` suppresses duplicate smart notifications; `attendance_qr_tokens_token_id_unique` and `token_hash_unique` prevent QR token collisions.
- **Policy Singletons:** Per-department unique constraints on `academic_policies`, `attendance_policies`, `od_policies`, and `scorecard_policies`.

---

## 4. Migration Files & Connection Pool Configuration

- **Flyway SQL Blueprints (`backend/src/main/resources/db/migration/`):**
  - `V1__init_studsrm_phase1.sql`
  - `V2__init_studsrm_phase2_attendance.sql`
  - `V3__init_studsrm_phase3_academics.sql`
  - `V4__init_studsrm_phase4_od_services.sql`
  - `V5__init_studsrm_phase5_intelligence.sql`
- **Connection Pool (`src/db/index.ts`):** Uses `pg.Pool` with object-based configuration (`SQL_HOST`, optional `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, with `PG*` fallback when `SQL_*` is absent in Docker Compose), `max: 10`, `connectionTimeoutMillis: 15000`, and an idle-client error listener. `DATABASE_URL` is intentionally not used per Cloud SQL object-config guidelines.
- **Transaction Safety:** Refresh token rotation, email verification, password reset, student bulk imports, internal mark commits, semester result commits, and OD approval reconciliation run inside PostgreSQL transactions (`db.transaction(...)`).
