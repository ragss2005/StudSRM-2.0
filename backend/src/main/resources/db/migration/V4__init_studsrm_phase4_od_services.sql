-- StudSRM Phase 4: Online Duty (OD) Management, Multi-Stage Approval Workflows & Student Services
-- Flyway Migration V4 (reuses Phase 1, Phase 2, and Phase 3 core entities without duplication)

CREATE TABLE IF NOT EXISTS od_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_name TEXT NOT NULL,
    category_code TEXT NOT NULL UNIQUE,
    description TEXT,
    requires_document BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS od_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    department_id UUID NOT NULL UNIQUE REFERENCES departments(id) ON DELETE CASCADE,
    minimum_attendance_percentage INTEGER NOT NULL DEFAULT 75,
    mentor_review_required BOOLEAN NOT NULL DEFAULT TRUE,
    hod_review_required BOOLEAN NOT NULL DEFAULT TRUE,
    final_approval_required BOOLEAN NOT NULL DEFAULT TRUE,
    final_approver_role TEXT NOT NULL DEFAULT 'ADMIN',
    exception_workflow_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    od_attendance_policy TEXT NOT NULL DEFAULT 'RECORD_OD_STATUS',
    max_application_days INTEGER NOT NULL DEFAULT 7,
    advance_notice_days INTEGER NOT NULL DEFAULT 0,
    allow_past_date_requests BOOLEAN NOT NULL DEFAULT FALSE,
    partial_day_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    allow_overlapping_applications BOOLEAN NOT NULL DEFAULT FALSE,
    require_supporting_document BOOLEAN NOT NULL DEFAULT FALSE,
    approval_reminder_hours INTEGER NOT NULL DEFAULT 24,
    policy_version INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS od_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    batch_id UUID NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
    section_id UUID NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
    semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
    academic_year TEXT NOT NULL,
    od_category_id UUID REFERENCES od_categories(id) ON DELETE SET NULL,
    od_title TEXT NOT NULL,
    event_name TEXT NOT NULL,
    organizer TEXT NOT NULL,
    organizer_contact TEXT,
    event_description TEXT,
    event_location TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    reason TEXT NOT NULL,
    affected_subjects_json JSONB,
    eligibility_status TEXT NOT NULL DEFAULT 'ELIGIBLE',
    is_exception_request BOOLEAN NOT NULL DEFAULT FALSE,
    exception_justification TEXT,
    workflow_status TEXT NOT NULL DEFAULT 'PENDING_MENTOR',
    return_to_stage TEXT,
    assigned_mentor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    current_approver_role TEXT,
    reconciliation_status TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
    submitted_at TIMESTAMP DEFAULT NOW(),
    finalized_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_od_apps_student ON od_applications(student_id);
CREATE INDEX IF NOT EXISTS idx_od_apps_status ON od_applications(workflow_status);
CREATE INDEX IF NOT EXISTS idx_od_apps_dates ON od_applications(start_date, end_date);

CREATE TABLE IF NOT EXISTS od_application_subjects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    od_application_id UUID NOT NULL REFERENCES od_applications(id) ON DELETE CASCADE,
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    attendance_percentage DOUBLE PRECISION NOT NULL,
    required_percentage INTEGER NOT NULL,
    eligibility_status TEXT NOT NULL,
    total_classes INTEGER NOT NULL DEFAULT 0,
    attended_classes INTEGER NOT NULL DEFAULT 0,
    snapshot_created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_od_app_subjects_app ON od_application_subjects(od_application_id);

CREATE TABLE IF NOT EXISTS od_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    od_application_id UUID NOT NULL REFERENCES od_applications(id) ON DELETE CASCADE,
    document_category TEXT NOT NULL DEFAULT 'EVENT_INVITATION',
    file_name TEXT NOT NULL,
    storage_reference TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    content_base64 TEXT NOT NULL,
    uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    uploaded_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_od_attachments_app ON od_attachments(od_application_id);

CREATE TABLE IF NOT EXISTS od_approval_steps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    od_application_id UUID NOT NULL REFERENCES od_applications(id) ON DELETE CASCADE,
    step_type TEXT NOT NULL,
    step_order INTEGER NOT NULL,
    assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
    assigned_role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    remarks TEXT,
    internal_remarks TEXT,
    is_student_visible BOOLEAN NOT NULL DEFAULT TRUE,
    decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
    decision_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_od_steps_app ON od_approval_steps(od_application_id);

CREATE TABLE IF NOT EXISTS od_approval_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    od_application_id UUID NOT NULL REFERENCES od_applications(id) ON DELETE CASCADE,
    approval_step_id UUID REFERENCES od_approval_steps(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    previous_status TEXT,
    new_status TEXT NOT NULL,
    remarks TEXT,
    is_student_visible BOOLEAN NOT NULL DEFAULT TRUE,
    performed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    performed_by_email TEXT NOT NULL,
    performed_by_role TEXT NOT NULL,
    performed_at TIMESTAMP NOT NULL DEFAULT NOW(),
    metadata JSONB
);

CREATE INDEX IF NOT EXISTS idx_od_history_app ON od_approval_history(od_application_id);

CREATE TABLE IF NOT EXISTS od_attendance_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    od_application_id UUID NOT NULL REFERENCES od_applications(id) ON DELETE CASCADE,
    attendance_record_id UUID REFERENCES attendance_records(id) ON DELETE SET NULL,
    session_id UUID NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    applied_policy TEXT NOT NULL,
    previous_status TEXT,
    new_status TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_od_att_links_app ON od_attendance_links(od_application_id);

CREATE TABLE IF NOT EXISTS student_service_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_name TEXT NOT NULL,
    category_code TEXT NOT NULL UNIQUE,
    description TEXT,
    workflow_configuration JSONB,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_service_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    service_category_id UUID NOT NULL REFERENCES student_service_categories(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SUBMITTED',
    assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewer_remarks TEXT,
    student_response TEXT,
    submitted_at TIMESTAMP DEFAULT NOW(),
    reviewed_at TIMESTAMP,
    completed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_req_student ON student_service_requests(student_id);
CREATE INDEX IF NOT EXISTS idx_service_req_status ON student_service_requests(status);

CREATE TABLE IF NOT EXISTS student_service_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_request_id UUID NOT NULL REFERENCES student_service_requests(id) ON DELETE CASCADE,
    document_type TEXT NOT NULL DEFAULT 'SUPPORTING_DOCUMENT',
    file_name TEXT NOT NULL,
    storage_reference TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    content_base64 TEXT NOT NULL,
    uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    uploaded_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_internships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    organization TEXT NOT NULL,
    internship_title TEXT NOT NULL,
    internship_type TEXT NOT NULL,
    mode TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    duration TEXT NOT NULL,
    domain TEXT NOT NULL,
    role TEXT NOT NULL,
    supervisor_name TEXT,
    description TEXT,
    offer_letter_ref TEXT,
    completion_cert_ref TEXT,
    verification_status TEXT NOT NULL DEFAULT 'SUBMITTED',
    verification_remarks TEXT,
    submitted_at TIMESTAMP DEFAULT NOW(),
    verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
    verified_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_internships_student ON student_internships(student_id);

CREATE TABLE IF NOT EXISTS student_certifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    certificate_name TEXT NOT NULL,
    issuing_organization TEXT NOT NULL,
    category TEXT NOT NULL,
    issue_date TEXT NOT NULL,
    expiry_date TEXT,
    credential_id TEXT,
    verification_url TEXT,
    document_reference TEXT,
    description TEXT,
    verification_status TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
    verification_remarks TEXT,
    verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
    verified_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_certifications_student ON student_certifications(student_id);

CREATE TABLE IF NOT EXISTS student_service_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    record_type TEXT NOT NULL,
    record_id TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS approval_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id UUID REFERENCES od_applications(id) ON DELETE CASCADE,
    notification_type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    link_path TEXT,
    read_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approval_notifs_recipient ON approval_notifications(recipient_id);
