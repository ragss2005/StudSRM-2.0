-- StudSRM Phase 3: Academic Performance, Internal Marks & Semester Results Management
-- Flyway Migration V3 (extends Phase 1 and Phase 2 PostgreSQL schema without duplicating core entities)

CREATE TABLE IF NOT EXISTS academic_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    department_id UUID NOT NULL UNIQUE REFERENCES departments(id) ON DELETE CASCADE,
    regulation_code TEXT NOT NULL DEFAULT 'SRM-BTECH-R2021',
    is_configured BOOLEAN NOT NULL DEFAULT TRUE,
    sgpa_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    cgpa_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    cgpa_method TEXT NOT NULL DEFAULT 'DIRECT_COURSE_WEIGHTED',
    failed_subject_policy TEXT NOT NULL DEFAULT 'INCLUDE_IN_DENOMINATOR',
    repeat_subject_policy TEXT NOT NULL DEFAULT 'LATEST_ATTEMPT',
    absent_internal_policy TEXT NOT NULL DEFAULT 'TREAT_AS_ZERO',
    rounding_decimals INTEGER NOT NULL DEFAULT 2,
    calculation_version INTEGER NOT NULL DEFAULT 1,
    internal_marks_approval_required BOOLEAN NOT NULL DEFAULT TRUE,
    internal_marks_allow_post_pub_correction BOOLEAN NOT NULL DEFAULT TRUE,
    semester_results_approval_required BOOLEAN NOT NULL DEFAULT TRUE,
    semester_results_allow_post_pub_correction BOOLEAN NOT NULL DEFAULT TRUE,
    mentor_internal_correction_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    student_discrepancy_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    low_internal_threshold_pct INTEGER NOT NULL DEFAULT 50,
    low_cgpa_threshold DOUBLE PRECISION NOT NULL DEFAULT 6.5,
    sgpa_drop_alert_delta DOUBLE PRECISION NOT NULL DEFAULT 0.75,
    fail_count_high_risk INTEGER NOT NULL DEFAULT 2,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS internal_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    programme_id UUID NOT NULL REFERENCES programmes(id) ON DELETE RESTRICT,
    batch_id UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
    section_id UUID NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
    faculty_assignment_id UUID REFERENCES faculty_assignments(id) ON DELETE SET NULL,
    academic_year TEXT NOT NULL,
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    assessment_code TEXT NOT NULL,
    assessment_name TEXT NOT NULL,
    assessment_type TEXT NOT NULL DEFAULT 'CLA',
    max_marks DOUBLE PRECISION NOT NULL,
    weightage DOUBLE PRECISION NOT NULL,
    assessment_date TEXT,
    publication_status TEXT NOT NULL DEFAULT 'DRAFT',
    review_notes TEXT,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMP,
    published_at TIMESTAMP,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_internal_assessment_scope UNIQUE (semester_id, section_id, subject_code, assessment_code)
);

CREATE INDEX IF NOT EXISTS idx_internal_assessments_scope ON internal_assessments(semester_id, section_id, subject_code);
CREATE INDEX IF NOT EXISTS idx_internal_assessments_status ON internal_assessments(publication_status);

CREATE TABLE IF NOT EXISTS internal_marks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    assessment_id UUID NOT NULL REFERENCES internal_assessments(id) ON DELETE CASCADE,
    subject_code TEXT NOT NULL,
    obtained_marks DOUBLE PRECISION,
    normalized_score DOUBLE PRECISION,
    status TEXT NOT NULL DEFAULT 'NOT_ENTERED',
    remarks TEXT,
    entered_by UUID REFERENCES users(id) ON DELETE SET NULL,
    entered_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    version INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT uq_internal_marks_student_assessment UNIQUE (student_id, assessment_id)
);

CREATE INDEX IF NOT EXISTS idx_internal_marks_student ON internal_marks(student_id);
CREATE INDEX IF NOT EXISTS idx_internal_marks_assessment ON internal_marks(assessment_id);

CREATE TABLE IF NOT EXISTS internal_mark_import_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL,
    academic_year TEXT NOT NULL,
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
    batch_id UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
    section_id UUID NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    assessment_id UUID REFERENCES internal_assessments(id) ON DELETE SET NULL,
    uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    conflict_policy TEXT NOT NULL DEFAULT 'SKIP',
    detected_headers_json JSONB,
    column_mapping_json JSONB,
    raw_rows_json JSONB,
    preview_summary_json JSONB,
    total_rows INTEGER NOT NULL DEFAULT 0,
    successful_rows INTEGER NOT NULL DEFAULT 0,
    rejected_rows INTEGER NOT NULL DEFAULT 0,
    updated_rows INTEGER NOT NULL DEFAULT 0,
    skipped_rows INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PREVIEW_READY',
    uploaded_at TIMESTAMP NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_im_import_jobs_uploader ON internal_mark_import_jobs(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_im_import_jobs_status ON internal_mark_import_jobs(status);

CREATE TABLE IF NOT EXISTS internal_mark_import_errors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    import_job_id UUID NOT NULL REFERENCES internal_mark_import_jobs(id) ON DELETE CASCADE,
    row_number INTEGER NOT NULL,
    register_number TEXT,
    field_name TEXT,
    error_code TEXT NOT NULL,
    error_message TEXT NOT NULL,
    raw_value TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_im_import_errors_job ON internal_mark_import_errors(import_job_id);

CREATE TABLE IF NOT EXISTS grade_scales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    programme_id UUID NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
    academic_regulation TEXT NOT NULL DEFAULT 'SRM-BTECH-R2021',
    grade_code TEXT NOT NULL,
    grade_name TEXT NOT NULL,
    minimum_score DOUBLE PRECISION,
    maximum_score DOUBLE PRECISION,
    grade_point DOUBLE PRECISION NOT NULL,
    is_pass BOOLEAN NOT NULL DEFAULT TRUE,
    effective_from TEXT NOT NULL DEFAULT '2021-2022',
    effective_to TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_grade_scales_programme ON grade_scales(programme_id, is_active);

CREATE TABLE IF NOT EXISTS semester_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    programme_id UUID NOT NULL REFERENCES programmes(id) ON DELETE RESTRICT,
    batch_id UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
    section_id UUID NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
    academic_year TEXT NOT NULL,
    examination_session TEXT NOT NULL,
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    subject_category TEXT NOT NULL DEFAULT 'CORE',
    credits DOUBLE PRECISION NOT NULL,
    grade TEXT NOT NULL,
    grade_point DOUBLE PRECISION NOT NULL,
    result_status TEXT NOT NULL DEFAULT 'PASS',
    source_type TEXT NOT NULL DEFAULT 'OFFICIAL_IMPORT',
    publication_status TEXT NOT NULL DEFAULT 'PUBLISHED',
    official_sgpa DOUBLE PRECISION,
    official_cgpa DOUBLE PRECISION,
    previous_version_id UUID,
    is_latest_version BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1,
    imported_by UUID REFERENCES users(id) ON DELETE SET NULL,
    imported_at TIMESTAMP NOT NULL DEFAULT NOW(),
    published_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_semester_result_version UNIQUE (student_id, semester_id, subject_code, examination_session, version)
);

CREATE INDEX IF NOT EXISTS idx_semester_results_student ON semester_results(student_id, semester_id);
CREATE INDEX IF NOT EXISTS idx_semester_results_latest ON semester_results(is_latest_version, publication_status);

CREATE TABLE IF NOT EXISTS semester_result_import_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL,
    academic_year TEXT NOT NULL,
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
    programme_id UUID NOT NULL REFERENCES programmes(id) ON DELETE RESTRICT,
    batch_id UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
    section_id UUID REFERENCES sections(id) ON DELETE SET NULL,
    examination_session TEXT NOT NULL,
    uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    conflict_policy TEXT NOT NULL DEFAULT 'SKIP',
    publish_immediately BOOLEAN NOT NULL DEFAULT FALSE,
    detected_headers_json JSONB,
    column_mapping_json JSONB,
    raw_rows_json JSONB,
    preview_summary_json JSONB,
    total_rows INTEGER NOT NULL DEFAULT 0,
    successful_rows INTEGER NOT NULL DEFAULT 0,
    rejected_rows INTEGER NOT NULL DEFAULT 0,
    updated_rows INTEGER NOT NULL DEFAULT 0,
    skipped_rows INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PREVIEW_READY',
    uploaded_at TIMESTAMP NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sr_import_jobs_uploader ON semester_result_import_jobs(uploaded_by);

CREATE TABLE IF NOT EXISTS academic_import_errors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    import_job_id UUID NOT NULL REFERENCES semester_result_import_jobs(id) ON DELETE CASCADE,
    row_number INTEGER NOT NULL,
    register_number TEXT,
    field_name TEXT,
    error_code TEXT NOT NULL,
    error_message TEXT NOT NULL,
    raw_value TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_academic_import_errors_job ON academic_import_errors(import_job_id);

CREATE TABLE IF NOT EXISTS academic_calculation_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    academic_year TEXT NOT NULL,
    semester_id UUID REFERENCES semesters(id) ON DELETE SET NULL,
    calculation_type TEXT NOT NULL,
    calculated_value DOUBLE PRECISION,
    official_value DOUBLE PRECISION,
    total_credits DOUBLE PRECISION NOT NULL DEFAULT 0,
    earned_credits DOUBLE PRECISION NOT NULL DEFAULT 0,
    is_provisional BOOLEAN NOT NULL DEFAULT FALSE,
    calculation_version INTEGER NOT NULL DEFAULT 1,
    grading_policy_version TEXT NOT NULL DEFAULT 'SRM-BTECH-R2021',
    source TEXT NOT NULL DEFAULT 'STUDSRM_CALCULATED',
    calculated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    calculated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calc_snapshots_student ON academic_calculation_snapshots(student_id, calculation_type);

CREATE TABLE IF NOT EXISTS academic_record_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    record_type TEXT NOT NULL,
    record_id TEXT NOT NULL,
    student_id UUID REFERENCES students(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    previous_value JSONB,
    new_value JSONB,
    reason TEXT NOT NULL,
    performed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    performed_by_email TEXT NOT NULL,
    performed_by_role TEXT NOT NULL,
    performed_at TIMESTAMP NOT NULL DEFAULT NOW(),
    metadata JSONB
);

CREATE INDEX IF NOT EXISTS idx_academic_audit_student ON academic_record_audit_logs(student_id);
CREATE INDEX IF NOT EXISTS idx_academic_audit_time ON academic_record_audit_logs(performed_at);

CREATE TABLE IF NOT EXISTS academic_discrepancy_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    academic_year TEXT NOT NULL,
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    assessment_id UUID REFERENCES internal_assessments(id) ON DELETE SET NULL,
    semester_result_id UUID REFERENCES semester_results(id) ON DELETE SET NULL,
    request_type TEXT NOT NULL,
    description TEXT NOT NULL,
    attachment_reference TEXT,
    status TEXT NOT NULL DEFAULT 'SUBMITTED',
    assigned_reviewer UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    review_comment TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_discrepancies_student ON academic_discrepancy_requests(student_id);
CREATE INDEX IF NOT EXISTS idx_discrepancies_status ON academic_discrepancy_requests(status);
