-- =============================================================================
-- StudSRM Phase 5 Migration — Intelligence, Smart Query, Placement, Reports & Alerts
-- =============================================================================

-- Enhance existing notifications table with related entity & route links
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS related_entity_type TEXT,
  ADD COLUMN IF NOT EXISTS related_entity_id TEXT,
  ADD COLUMN IF NOT EXISTS action_url TEXT;

CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);

-- 1. Smart Query Audit History (No raw sensitive result sets retained)
CREATE TABLE IF NOT EXISTS smart_query_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_role TEXT NOT NULL,
  original_question TEXT NOT NULL,
  intent TEXT NOT NULL,
  structured_query_plan JSONB,
  ai_provider TEXT NOT NULL DEFAULT 'RULE_ENGINE',
  execution_status TEXT NOT NULL DEFAULT 'SUCCESS',
  result_count INTEGER NOT NULL DEFAULT 0,
  execution_duration_ms INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sq_history_user ON smart_query_history(user_id);
CREATE INDEX IF NOT EXISTS idx_sq_history_created ON smart_query_history(created_at DESC);

-- 2. Placement Eligibility Criteria (Admin/HOD Configured)
CREATE TABLE IF NOT EXISTS placement_eligibility_criteria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  company_name TEXT NOT NULL,
  role_title TEXT,
  minimum_cgpa DOUBLE PRECISION NOT NULL DEFAULT 7.0,
  maximum_active_backlogs INTEGER NOT NULL DEFAULT 0,
  minimum_attendance DOUBLE PRECISION NOT NULL DEFAULT 75,
  required_certifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_internship BOOLEAN NOT NULL DEFAULT FALSE,
  required_globalisation BOOLEAN NOT NULL DEFAULT FALSE,
  eligible_batches JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_placement_criteria_dept ON placement_eligibility_criteria(department_id);

-- 3. Configurable Student Development Scorecard Policy
CREATE TABLE IF NOT EXISTS scorecard_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL UNIQUE REFERENCES departments(id) ON DELETE CASCADE,
  academic_weight INTEGER NOT NULL DEFAULT 40,
  attendance_weight INTEGER NOT NULL DEFAULT 25,
  internship_weight INTEGER NOT NULL DEFAULT 20,
  certification_weight INTEGER NOT NULL DEFAULT 15,
  required_certifications_count INTEGER NOT NULL DEFAULT 2,
  required_internships_count INTEGER NOT NULL DEFAULT 1,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Automated Generated Reports History & Secure File Storage
CREATE TABLE IF NOT EXISTS generated_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by_role TEXT NOT NULL,
  report_type TEXT NOT NULL,
  report_title TEXT NOT NULL,
  format TEXT NOT NULL,
  filter_configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  row_count INTEGER NOT NULL DEFAULT 0,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  content_base64 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMPLETED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days')
);

CREATE INDEX IF NOT EXISTS idx_generated_reports_user ON generated_reports(requested_by);
CREATE INDEX IF NOT EXISTS idx_generated_reports_created ON generated_reports(created_at DESC);

-- 5. User Dashboard Preferences
CREATE TABLE IF NOT EXISTS user_dashboard_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. AI & Platform Service Health Monitoring Logs
CREATE TABLE IF NOT EXISTS ai_service_health_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_name TEXT NOT NULL,
  status TEXT NOT NULL,
  model_name TEXT,
  response_time_ms INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_health_service_time ON ai_service_health_logs(service_name, checked_at DESC);

-- 7. Duplicate-Suppressed Smart Alert Dispatch Log
CREATE TABLE IF NOT EXISTS alert_dispatch_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dedup_key TEXT NOT NULL UNIQUE,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alert_dispatch_recipient ON alert_dispatch_logs(recipient_user_id);
