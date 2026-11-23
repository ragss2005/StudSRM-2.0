-- ============================================================================
-- StudSRM Phase 2 — Dynamic QR Attendance Management Migration (Flyway V2)
-- Extends Phase 1 schema without duplicating or altering existing tables.
-- ============================================================================

CREATE TABLE IF NOT EXISTS attendance_policies (
  id                                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id                       UUID NOT NULL UNIQUE REFERENCES departments(id) ON DELETE CASCADE,
  minimum_attendance_percentage       INTEGER NOT NULL DEFAULT 75,
  warning_threshold_percentage        INTEGER NOT NULL DEFAULT 80,
  qr_rotation_seconds                 INTEGER NOT NULL DEFAULT 20,
  qr_token_validity_seconds           INTEGER NOT NULL DEFAULT 25,
  default_attendance_window_minutes   INTEGER NOT NULL DEFAULT 5,
  late_attendance_enabled             BOOLEAN NOT NULL DEFAULT TRUE,
  late_threshold_minutes              INTEGER NOT NULL DEFAULT 10,
  mentor_correction_enabled           BOOLEAN NOT NULL DEFAULT TRUE,
  student_correction_request_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
  geofencing_enabled                  BOOLEAN NOT NULL DEFAULT FALSE,
  geofence_latitude                   TEXT,
  geofence_longitude                  TEXT,
  geofence_radius_meters              INTEGER NOT NULL DEFAULT 150,
  od_attendance_policy                TEXT NOT NULL DEFAULT 'COUNT_AS_PRESENT',
  excused_attendance_policy           TEXT NOT NULL DEFAULT 'EXCLUDE_FROM_DENOMINATOR',
  updated_by                          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_att_policy_min_pct CHECK (minimum_attendance_percentage BETWEEN 1 AND 100),
  CONSTRAINT chk_att_policy_qr_rot CHECK (qr_rotation_seconds BETWEEN 10 AND 300),
  CONSTRAINT chk_att_policy_qr_val CHECK (qr_token_validity_seconds >= qr_rotation_seconds)
);

CREATE INDEX IF NOT EXISTS idx_attendance_policies_dept ON attendance_policies (department_id);

CREATE TABLE IF NOT EXISTS class_sessions (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year             TEXT NOT NULL,
  semester_id               UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
  department_id             UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  programme_id              UUID NOT NULL REFERENCES programmes(id) ON DELETE RESTRICT,
  batch_id                  UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  section_id                UUID NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
  faculty_assignment_id     UUID REFERENCES faculty_assignments(id) ON DELETE SET NULL,
  subject_code              TEXT NOT NULL,
  subject_name              TEXT NOT NULL,
  faculty_id                UUID NOT NULL REFERENCES faculty(id) ON DELETE RESTRICT,
  session_date              TEXT NOT NULL,
  start_time                TEXT NOT NULL,
  end_time                  TEXT,
  expected_duration_minutes INTEGER NOT NULL DEFAULT 50,
  attendance_window_minutes INTEGER NOT NULL DEFAULT 5,
  status                    TEXT NOT NULL DEFAULT 'SCHEDULED',
  description               TEXT,
  started_at                TIMESTAMPTZ,
  expires_at                TIMESTAMPTZ,
  closed_at                 TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_class_session_status CHECK (
    status IN ('SCHEDULED', 'ACTIVE', 'CLOSED', 'CANCELLED', 'EXPIRED')
  )
);

CREATE INDEX IF NOT EXISTS idx_class_sessions_faculty ON class_sessions (faculty_id);
CREATE INDEX IF NOT EXISTS idx_class_sessions_class ON class_sessions (batch_id, section_id);
CREATE INDEX IF NOT EXISTS idx_class_sessions_subject ON class_sessions (subject_code);
CREATE INDEX IF NOT EXISTS idx_class_sessions_date ON class_sessions (session_date);
CREATE INDEX IF NOT EXISTS idx_class_sessions_status ON class_sessions (status);

CREATE TABLE IF NOT EXISTS attendance_enrollment_snapshots (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id         UUID NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  student_id         UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  eligibility_status TEXT NOT NULL DEFAULT 'ELIGIBLE',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_enrollment_snapshot_session_student
  ON attendance_enrollment_snapshots (session_id, student_id);
CREATE INDEX IF NOT EXISTS idx_enrollment_snapshot_session ON attendance_enrollment_snapshots (session_id);
CREATE INDEX IF NOT EXISTS idx_enrollment_snapshot_student ON attendance_enrollment_snapshots (student_id);

CREATE TABLE IF NOT EXISTS attendance_qr_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  token_id   TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  issued_at  TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qr_tokens_session ON attendance_qr_tokens (session_id);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_expires ON attendance_qr_tokens (expires_at);

CREATE TABLE IF NOT EXISTS attendance_records (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id        UUID NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  student_id        UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status            TEXT NOT NULL DEFAULT 'PRESENT',
  attendance_source TEXT NOT NULL DEFAULT 'QR_SCAN',
  marked_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  marked_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  token_id          TEXT,
  device_metadata   JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_attendance_status CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'OD', 'EXCUSED')),
  CONSTRAINT chk_attendance_source CHECK (attendance_source IN ('QR_SCAN', 'MANUAL', 'AUTHORIZED_IMPORT', 'ADMIN_CORRECTION'))
);

-- Critical database-level duplicate attendance prevention under concurrent scans
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_session_student
  ON attendance_records (session_id, student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_session ON attendance_records (session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_student ON attendance_records (student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_status ON attendance_records (status);

CREATE TABLE IF NOT EXISTS attendance_audit_logs (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_record_id UUID REFERENCES attendance_records(id) ON DELETE SET NULL,
  session_id           UUID NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  student_id           UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  action               TEXT NOT NULL,
  previous_status      TEXT,
  new_status           TEXT NOT NULL,
  reason               TEXT NOT NULL,
  performed_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  performed_by_email   TEXT NOT NULL,
  performed_by_role    TEXT NOT NULL,
  performed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata             JSONB
);

CREATE INDEX IF NOT EXISTS idx_attendance_audit_session ON attendance_audit_logs (session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_audit_student ON attendance_audit_logs (student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_audit_time ON attendance_audit_logs (performed_at DESC);

CREATE TABLE IF NOT EXISTS attendance_scan_events (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       UUID REFERENCES class_sessions(id) ON DELETE SET NULL,
  student_id       UUID REFERENCES students(id) ON DELETE SET NULL,
  token_id         TEXT,
  result           TEXT NOT NULL,
  failure_reason   TEXT,
  scanned_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  request_metadata JSONB
);

CREATE INDEX IF NOT EXISTS idx_scan_events_session ON attendance_scan_events (session_id);
CREATE INDEX IF NOT EXISTS idx_scan_events_student ON attendance_scan_events (student_id);
CREATE INDEX IF NOT EXISTS idx_scan_events_result ON attendance_scan_events (result);
CREATE INDEX IF NOT EXISTS idx_scan_events_time ON attendance_scan_events (scanned_at DESC);

CREATE TABLE IF NOT EXISTS attendance_correction_requests (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       UUID NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  student_id       UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  requested_by     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  current_status   TEXT NOT NULL,
  requested_status TEXT NOT NULL,
  reason           TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'PENDING',
  reviewed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  review_notes     TEXT,
  reviewed_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_att_corr_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED'))
);

CREATE INDEX IF NOT EXISTS idx_att_corr_req_student ON attendance_correction_requests (student_id);
CREATE INDEX IF NOT EXISTS idx_att_corr_req_session ON attendance_correction_requests (session_id);
CREATE INDEX IF NOT EXISTS idx_att_corr_req_status ON attendance_correction_requests (status);
