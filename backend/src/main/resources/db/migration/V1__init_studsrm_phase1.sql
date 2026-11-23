-- ============================================================================
-- StudSRM Phase 1 — Initial PostgreSQL Flyway Migration
-- Department of Computer Science & Engineering (CSE)
-- Independent Academic Student Data Management System
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Authentication & RBAC
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email               VARCHAR(255) NOT NULL,
  password_hash       TEXT,
  account_status      VARCHAR(32) NOT NULL DEFAULT 'PENDING_VERIFICATION',
  email_verified      BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified_at   TIMESTAMPTZ,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at       TIMESTAMPTZ,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until        TIMESTAMPTZ,
  firebase_uid        VARCHAR(128),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_account_status CHECK (
    account_status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'LOCKED', 'DEACTIVATED')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_status ON users (account_status);
CREATE INDEX IF NOT EXISTS idx_users_firebase_uid ON users (firebase_uid);

CREATE TABLE IF NOT EXISTS roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        VARCHAR(32) NOT NULL,
  name        VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_code ON roles (code);

CREATE TABLE IF NOT EXISTS user_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id     UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_roles_pair ON user_roles (user_id, role_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles (user_id);

CREATE TABLE IF NOT EXISTS verification_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_type  VARCHAR(32) NOT NULL,
  token_hash  VARCHAR(128) NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_verification_token_type CHECK (
    token_type IN ('EMAIL_VERIFICATION', 'PASSWORD_RESET')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_verification_token_hash ON verification_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_verification_tokens_user ON verification_tokens (user_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash          VARCHAR(128) NOT NULL,
  user_agent          TEXT,
  ip_address          VARCHAR(64),
  expires_at          TIMESTAMPTZ NOT NULL,
  revoked_at          TIMESTAMPTZ,
  replaced_by_token_id UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_refresh_token_hash ON refresh_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id);

-- ----------------------------------------------------------------------------
-- 2. Academic Structure Governance
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS departments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        VARCHAR(32) NOT NULL,
  name        VARCHAR(180) NOT NULL,
  description TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_departments_code ON departments (code);

CREATE TABLE IF NOT EXISTS programmes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id  UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  code           VARCHAR(32) NOT NULL,
  name           VARCHAR(180) NOT NULL,
  degree_level   VARCHAR(48) NOT NULL DEFAULT 'B.Tech',
  duration_years INTEGER NOT NULL DEFAULT 4,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_programmes_code ON programmes (code);
CREATE INDEX IF NOT EXISTS idx_programmes_dept ON programmes (department_id);

CREATE TABLE IF NOT EXISTS batches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  programme_id  UUID NOT NULL REFERENCES programmes(id) ON DELETE RESTRICT,
  label         VARCHAR(32) NOT NULL,
  start_year    INTEGER NOT NULL,
  end_year      INTEGER NOT NULL,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_batches_prog_label ON batches (programme_id, label);
CREATE INDEX IF NOT EXISTS idx_batches_dept ON batches (department_id);

CREATE TABLE IF NOT EXISTS semesters (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id        UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  semester_number INTEGER NOT NULL,
  academic_year   VARCHAR(32) NOT NULL,
  is_current      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_semester_number CHECK (semester_number BETWEEN 1 AND 12)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_semesters_batch_num ON semesters (batch_id, semester_number);

CREATE TABLE IF NOT EXISTS sections (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id      UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  semester_id   UUID REFERENCES semesters(id) ON DELETE SET NULL,
  name          VARCHAR(32) NOT NULL,
  room_number   VARCHAR(64),
  max_capacity  INTEGER NOT NULL DEFAULT 65,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sections_batch_name ON sections (batch_id, name);
CREATE INDEX IF NOT EXISTS idx_sections_batch ON sections (batch_id);

-- ----------------------------------------------------------------------------
-- 3. Faculty & Class Mentor Allocations
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS faculty (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id  UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  employee_code  VARCHAR(48) NOT NULL,
  full_name      VARCHAR(180) NOT NULL,
  designation    VARCHAR(120) NOT NULL,
  specialization VARCHAR(180),
  phone          VARCHAR(32),
  office_room    VARCHAR(64),
  is_hod         BOOLEAN NOT NULL DEFAULT FALSE,
  status         VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_faculty_user ON faculty (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_faculty_emp_code ON faculty (employee_code);
CREATE INDEX IF NOT EXISTS idx_faculty_dept ON faculty (department_id);

CREATE TABLE IF NOT EXISTS mentor_assignments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id  UUID NOT NULL REFERENCES faculty(id) ON DELETE CASCADE,
  batch_id    UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  section_id  UUID NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  is_primary  BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mentor_faculty_section ON mentor_assignments (faculty_id, section_id);
CREATE INDEX IF NOT EXISTS idx_mentor_section ON mentor_assignments (section_id);

CREATE TABLE IF NOT EXISTS faculty_assignments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id  UUID NOT NULL REFERENCES faculty(id) ON DELETE CASCADE,
  batch_id    UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  section_id  UUID NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  course_code VARCHAR(32),
  course_name VARCHAR(180),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_faculty_assign_fac ON faculty_assignments (faculty_id);
CREATE INDEX IF NOT EXISTS idx_faculty_assign_sec ON faculty_assignments (section_id);

-- ----------------------------------------------------------------------------
-- 4. Core Student Master Records & Import Engine
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS import_jobs (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploaded_by          UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  department_id        UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  batch_id             UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  section_id           UUID NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
  file_name            VARCHAR(255) NOT NULL,
  file_size_bytes      INTEGER NOT NULL,
  mime_type            VARCHAR(128) NOT NULL,
  status               VARCHAR(32) NOT NULL DEFAULT 'UPLOADED',
  total_rows           INTEGER NOT NULL DEFAULT 0,
  valid_rows           INTEGER NOT NULL DEFAULT 0,
  created_rows         INTEGER NOT NULL DEFAULT 0,
  updated_rows         INTEGER NOT NULL DEFAULT 0,
  skipped_rows         INTEGER NOT NULL DEFAULT 0,
  rejected_rows        INTEGER NOT NULL DEFAULT 0,
  duplicate_strategy   VARCHAR(32) NOT NULL DEFAULT 'SKIP',
  column_mapping       JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_headers          JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_rows             JSONB NOT NULL DEFAULT '[]'::jsonb,
  preview_summary      JSONB,
  created_student_ids  JSONB NOT NULL DEFAULT '[]'::jsonb,
  committed_at         TIMESTAMPTZ,
  rolled_back_at       TIMESTAMPTZ,
  rolled_back_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_import_status CHECK (
    status IN ('UPLOADED', 'MAPPED', 'PREVIEWED', 'COMMITTED', 'FAILED', 'CANCELLED', 'ROLLED_BACK')
  )
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_uploader ON import_jobs (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_import_jobs_section ON import_jobs (section_id);
CREATE INDEX IF NOT EXISTS idx_import_jobs_status ON import_jobs (status);

CREATE TABLE IF NOT EXISTS students (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  register_number       VARCHAR(32) NOT NULL,
  university_student_id VARCHAR(64),
  full_name             VARCHAR(180) NOT NULL,
  institutional_email   VARCHAR(255) NOT NULL,
  personal_email        VARCHAR(255),
  phone                 VARCHAR(32),
  alternate_phone       VARCHAR(32),
  date_of_birth         VARCHAR(32),
  gender                VARCHAR(32),
  department_id         UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  programme_id          UUID NOT NULL REFERENCES programmes(id) ON DELETE RESTRICT,
  batch_id              UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  semester_id           UUID REFERENCES semesters(id) ON DELETE SET NULL,
  section_id            UUID NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
  mentor_faculty_id     UUID REFERENCES faculty(id) ON DELETE SET NULL,
  guardian_name         VARCHAR(180),
  guardian_relation     VARCHAR(64),
  guardian_phone        VARCHAR(32),
  guardian_email        VARCHAR(255),
  address_line1         VARCHAR(255),
  address_line2         VARCHAR(255),
  city                  VARCHAR(120),
  state                 VARCHAR(120),
  postal_code           VARCHAR(24),
  country               VARCHAR(80) DEFAULT 'India',
  academic_status       VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
  import_job_id         UUID REFERENCES import_jobs(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_students_academic_status CHECK (
    academic_status IN ('ACTIVE', 'ON_LEAVE', 'DETAINED', 'GRADUATED', 'WITHDRAWN', 'TRANSFERRED')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_register_number ON students (register_number);
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_user ON students (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_inst_email ON students (LOWER(institutional_email));
CREATE INDEX IF NOT EXISTS idx_students_full_name ON students (full_name);
CREATE INDEX IF NOT EXISTS idx_students_dept_batch_sec ON students (department_id, batch_id, section_id);
CREATE INDEX IF NOT EXISTS idx_students_mentor ON students (mentor_faculty_id);
CREATE INDEX IF NOT EXISTS idx_students_status ON students (academic_status);
CREATE INDEX IF NOT EXISTS idx_students_import_job ON students (import_job_id);

CREATE TABLE IF NOT EXISTS import_job_errors (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_job_id   UUID NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  row_number      INTEGER NOT NULL,
  register_number VARCHAR(64),
  field_name      VARCHAR(120),
  error_code      VARCHAR(64) NOT NULL,
  error_message   TEXT NOT NULL,
  raw_row_data    JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_import_errors_job ON import_job_errors (import_job_id);

-- ----------------------------------------------------------------------------
-- 5. Dynamic Student Custom Fields
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS student_custom_fields (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  field_key           VARCHAR(64) NOT NULL,
  label               VARCHAR(140) NOT NULL,
  field_type          VARCHAR(32) NOT NULL,
  description         TEXT,
  is_required         BOOLEAN NOT NULL DEFAULT FALSE,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  show_in_directory   BOOLEAN NOT NULL DEFAULT FALSE,
  include_in_import   BOOLEAN NOT NULL DEFAULT TRUE,
  editable_by_student BOOLEAN NOT NULL DEFAULT FALSE,
  editable_by_mentor  BOOLEAN NOT NULL DEFAULT TRUE,
  options             JSONB NOT NULL DEFAULT '[]'::jsonb,
  validation_regex    VARCHAR(255),
  display_order       INTEGER NOT NULL DEFAULT 100,
  created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_custom_field_type CHECK (
    field_type IN ('TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'DROPDOWN', 'EMAIL', 'PHONE')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_custom_fields_key ON student_custom_fields (field_key);

CREATE TABLE IF NOT EXISTS student_custom_field_values (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  custom_field_id UUID NOT NULL REFERENCES student_custom_fields(id) ON DELETE RESTRICT,
  value_text      TEXT,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_custom_val ON student_custom_field_values (student_id, custom_field_id);
CREATE INDEX IF NOT EXISTS idx_custom_val_student ON student_custom_field_values (student_id);
CREATE INDEX IF NOT EXISTS idx_custom_val_field ON student_custom_field_values (custom_field_id);

-- ----------------------------------------------------------------------------
-- 6. Audit Logging, Governance Requests, Notifications & Settings
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS audit_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email  VARCHAR(255),
  actor_role   VARCHAR(32),
  action       VARCHAR(64) NOT NULL,
  entity_type  VARCHAR(64) NOT NULL,
  entity_id    VARCHAR(128),
  summary      TEXT NOT NULL,
  before_state JSONB,
  after_state  JSONB,
  ip_address   VARCHAR(64),
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS change_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id     UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  requested_by   UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_type   VARCHAR(64) NOT NULL,
  payload        JSONB NOT NULL,
  reason         TEXT NOT NULL,
  status         VARCHAR(32) NOT NULL DEFAULT 'PENDING',
  reviewed_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at    TIMESTAMPTZ,
  decision_notes TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_change_request_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED'))
);

CREATE INDEX IF NOT EXISTS idx_change_req_student ON change_requests (student_id);
CREATE INDEX IF NOT EXISTS idx_change_req_status ON change_requests (status);

CREATE TABLE IF NOT EXISTS notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      VARCHAR(180) NOT NULL,
  message    TEXT NOT NULL,
  category   VARCHAR(48) NOT NULL DEFAULT 'SYSTEM',
  link_path  VARCHAR(255),
  is_read    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id);

CREATE TABLE IF NOT EXISTS system_settings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key VARCHAR(120) NOT NULL,
  value_json  JSONB NOT NULL,
  description TEXT,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_system_settings_key ON system_settings (setting_key);

-- Seed canonical Phase 1 RBAC roles
INSERT INTO roles (code, name, description) VALUES
  ('STUDENT', 'Student', 'Self-service read access to own profile and controlled contact updates.'),
  ('FACULTY', 'Faculty', 'Scoped academic directory read access for assigned CSE classes.'),
  ('MENTOR', 'Class Mentor', 'Assigned class student management, Excel/CSV import, and profile editing.'),
  ('HOD', 'Head of Department', 'Department-wide CSE oversight, analytics, and privileged change approval.'),
  ('ADMIN', 'System Administrator', 'Full governance over academic structure, users, custom fields, and audits.')
ON CONFLICT (code) DO NOTHING;
