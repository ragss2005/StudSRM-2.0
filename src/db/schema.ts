import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// ---------------------------------------------------------------------------
// 1. Identity, Roles & Sessions
// ---------------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    emailVerified: boolean('email_verified').notNull().default(false),
    accountStatus: text('account_status').notNull().default('PENDING_VERIFICATION'),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_status').on(table.accountStatus),
  ]
);

export const roles = pgTable('roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  roleName: text('role_name').notNull().unique(),
  description: text('description').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_user_roles_user_role').on(table.userId, table.roleId),
    index('idx_user_roles_user').on(table.userId),
  ]
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    replacedByTokenHash: text('replaced_by_token_hash'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_refresh_tokens_user').on(table.userId)]
);

export const verificationTokens = pgTable(
  'verification_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenType: text('token_type').notNull(), // EMAIL_VERIFICATION | PASSWORD_RESET
    tokenHash: text('token_hash').notNull().unique(),
    devPlainToken: text('dev_plain_token'),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_verification_tokens_user').on(table.userId)]
);

// ---------------------------------------------------------------------------
// 2. Academic Structure (Departments -> Programmes -> Batches -> Semesters -> Sections)
// ---------------------------------------------------------------------------

export const departments = pgTable('departments', {
  id: uuid('id').defaultRandom().primaryKey(),
  departmentCode: text('department_code').notNull().unique(),
  departmentName: text('department_name').notNull(),
  institutionName: text('institution_name').notNull(),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const programmes = pgTable(
  'programmes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    programmeCode: text('programme_code').notNull().unique(),
    programmeName: text('programme_name').notNull(),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    durationSemesters: integer('duration_semesters').notNull().default(8),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_programmes_dept').on(table.departmentId)]
);

export const batches = pgTable(
  'batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchName: text('batch_name').notNull().unique(),
    admissionYear: integer('admission_year').notNull(),
    graduationYear: integer('graduation_year').notNull(),
    programmeId: uuid('programme_id')
      .notNull()
      .references(() => programmes.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_batches_programme').on(table.programmeId)]
);

export const semesters = pgTable(
  'semesters',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    semesterNumber: integer('semester_number').notNull(),
    academicYear: text('academic_year').notNull(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_semesters_batch_num').on(table.batchId, table.semesterNumber),
    index('idx_semesters_batch').on(table.batchId),
  ]
);

export const sections = pgTable(
  'sections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sectionName: text('section_name').notNull(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_sections_batch_sem_name').on(
      table.batchId,
      table.semesterId,
      table.sectionName
    ),
    index('idx_sections_batch').on(table.batchId),
  ]
);

// ---------------------------------------------------------------------------
// 3. Students, Faculty & Assignments
// ---------------------------------------------------------------------------

export const students = pgTable(
  'students',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .unique()
      .references(() => users.id, { onDelete: 'set null' }),
    registerNumber: text('register_number').notNull().unique(),
    universityStudentId: text('university_student_id'),
    fullName: text('full_name').notNull(),
    institutionalEmail: text('institutional_email').notNull().unique(),
    personalEmail: text('personal_email'),
    phoneNumber: text('phone_number'),
    alternatePhone: text('alternate_phone'),
    dateOfBirth: text('date_of_birth'),
    gender: text('gender'),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    programmeId: uuid('programme_id')
      .notNull()
      .references(() => programmes.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    currentSemester: integer('current_semester').notNull(),
    admissionYear: integer('admission_year').notNull(),
    enrollmentStatus: text('enrollment_status').notNull().default('ACTIVE'),
    profilePhotoUrl: text('profile_photo_url'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_students_batch_section').on(table.batchId, table.sectionId),
    index('idx_students_department').on(table.departmentId),
    index('idx_students_full_name').on(table.fullName),
  ]
);

export const faculty = pgTable(
  'faculty',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .unique()
      .references(() => users.id, { onDelete: 'set null' }),
    employeeId: text('employee_id').notNull().unique(),
    fullName: text('full_name').notNull(),
    institutionalEmail: text('institutional_email').notNull().unique(),
    phoneNumber: text('phone_number'),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    designation: text('designation').notNull(),
    employmentStatus: text('employment_status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_faculty_department').on(table.departmentId)]
);

export const mentorAssignments = pgTable(
  'mentor_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mentorId: uuid('mentor_id')
      .notNull()
      .references(() => faculty.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    academicYear: text('academic_year').notNull(),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
    status: text('status').notNull().default('ACTIVE'),
  },
  (table) => [
    index('idx_mentor_assignments_mentor').on(table.mentorId),
    index('idx_mentor_assignments_class').on(table.batchId, table.sectionId),
  ]
);

export const facultyAssignments = pgTable(
  'faculty_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    facultyId: uuid('faculty_id')
      .notNull()
      .references(() => faculty.id, { onDelete: 'restrict' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    subjectCode: text('subject_code'),
    subjectName: text('subject_name'),
    academicYear: text('academic_year').notNull(),
    assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
    status: text('status').notNull().default('ACTIVE'),
  },
  (table) => [index('idx_faculty_assignments_faculty').on(table.facultyId)]
);

// ---------------------------------------------------------------------------
// 4. Dynamic Student Custom Fields
// ---------------------------------------------------------------------------

export const studentCustomFields = pgTable(
  'student_custom_fields',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fieldName: text('field_name').notNull(),
    internalKey: text('internal_key').notNull().unique(),
    fieldType: text('field_type').notNull(), // TEXT | NUMBER | DATE | BOOLEAN | DROPDOWN | EMAIL | PHONE
    description: text('description'),
    isRequired: boolean('is_required').notNull().default(false),
    defaultValue: text('default_value'),
    validationRulesJson: jsonb('validation_rules_json'),
    dropdownOptionsJson: jsonb('dropdown_options_json'),
    visibility: text('visibility').notNull().default('ALL_AUTHORIZED'),
    applicableDepartmentId: uuid('applicable_department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    applicableBatchId: uuid('applicable_batch_id').references(() => batches.id, {
      onDelete: 'set null',
    }),
    applicableSectionId: uuid('applicable_section_id').references(() => sections.id, {
      onDelete: 'set null',
    }),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_custom_fields_active').on(table.isActive)]
);

export const studentCustomFieldValues = pgTable(
  'student_custom_field_values',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    fieldId: uuid('field_id')
      .notNull()
      .references(() => studentCustomFields.id, { onDelete: 'restrict' }),
    valueText: text('value_text'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_student_custom_field_value').on(table.studentId, table.fieldId),
    index('idx_custom_field_values_student').on(table.studentId),
  ]
);

// ---------------------------------------------------------------------------
// 5. Excel / CSV Import Engine Jobs & Errors
// ---------------------------------------------------------------------------

export const importJobs = pgTable(
  'import_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    targetDepartmentId: uuid('target_department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    targetBatchId: uuid('target_batch_id').references(() => batches.id, {
      onDelete: 'set null',
    }),
    targetSectionId: uuid('target_section_id').references(() => sections.id, {
      onDelete: 'set null',
    }),
    fileName: text('file_name').notNull(),
    fileType: text('file_type').notNull(), // XLSX | CSV
    fileSizeBytes: integer('file_size_bytes').notNull(),
    status: text('status').notNull().default('UPLOADED'),
    conflictPolicy: text('conflict_policy').notNull().default('SKIP'),
    detectedHeadersJson: jsonb('detected_headers_json'),
    columnMappingJson: jsonb('column_mapping_json'),
    rawRowsJson: jsonb('raw_rows_json'),
    previewSummaryJson: jsonb('preview_summary_json'),
    totalRows: integer('total_rows').notNull().default(0),
    newCount: integer('new_count').notNull().default(0),
    existingCount: integer('existing_count').notNull().default(0),
    updatedCount: integer('updated_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    invalidCount: integer('invalid_count').notNull().default(0),
    createdStudentIdsJson: jsonb('created_student_ids_json'),
    confirmedAt: timestamp('confirmed_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_import_jobs_uploader').on(table.uploadedBy),
    index('idx_import_jobs_status').on(table.status),
  ]
);

export const importJobErrors = pgTable(
  'import_job_errors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    importJobId: uuid('import_job_id')
      .notNull()
      .references(() => importJobs.id, { onDelete: 'cascade' }),
    rowNumber: integer('row_number').notNull(),
    fieldName: text('field_name'),
    errorCode: text('error_code').notNull(),
    errorMessage: text('error_message').notNull(),
    rawRowJson: jsonb('raw_row_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_import_job_errors_job').on(table.importJobId)]
);

// ---------------------------------------------------------------------------
// 6. Audit Logs, Notifications, Settings & Change Requests
// ---------------------------------------------------------------------------

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    oldValuesJson: jsonb('old_values_json'),
    newValuesJson: jsonb('new_values_json'),
    reason: text('reason'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_logs_entity').on(table.entityType, table.entityId),
    index('idx_audit_logs_created').on(table.createdAt),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    category: text('category').notNull().default('SYSTEM'),
    relatedEntityType: text('related_entity_type'),
    relatedEntityId: text('related_entity_id'),
    actionUrl: text('action_url'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_user').on(table.userId),
    index('idx_notifications_user_read').on(table.userId, table.isRead),
  ]
);

export const systemSettings = pgTable('system_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValue: text('setting_value').notNull(),
  category: text('category').notNull().default('GENERAL'),
  description: text('description'),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const changeRequests = pgTable(
  'change_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    requestType: text('request_type').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('PENDING'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewNotes: text('review_notes'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_change_requests_status').on(table.status)]
);

// ---------------------------------------------------------------------------
// Drizzle Relations
// ---------------------------------------------------------------------------

export const usersRelations = relations(users, ({ many, one }) => ({
  userRoles: many(userRoles),
  student: one(students, { fields: [users.id], references: [students.userId] }),
  facultyProfile: one(faculty, { fields: [users.id], references: [faculty.userId] }),
  notifications: many(notifications),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, { fields: [userRoles.userId], references: [users.id] }),
  role: one(roles, { fields: [userRoles.roleId], references: [roles.id] }),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  user: one(users, { fields: [students.userId], references: [users.id] }),
  department: one(departments, { fields: [students.departmentId], references: [departments.id] }),
  programme: one(programmes, { fields: [students.programmeId], references: [programmes.id] }),
  batch: one(batches, { fields: [students.batchId], references: [batches.id] }),
  section: one(sections, { fields: [students.sectionId], references: [sections.id] }),
  customFieldValues: many(studentCustomFieldValues),
  attendanceRecords: many(attendanceRecords),
}));

// ---------------------------------------------------------------------------
// 7. Phase 2 — Dynamic QR Attendance Management Tables
// ---------------------------------------------------------------------------

export const attendancePolicies = pgTable(
  'attendance_policies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    departmentId: uuid('department_id')
      .notNull()
      .unique()
      .references(() => departments.id, { onDelete: 'cascade' }),
    minimumAttendancePercentage: integer('minimum_attendance_percentage').notNull().default(75),
    warningThresholdPercentage: integer('warning_threshold_percentage').notNull().default(80),
    qrRotationSeconds: integer('qr_rotation_seconds').notNull().default(20),
    qrTokenValiditySeconds: integer('qr_token_validity_seconds').notNull().default(25),
    defaultAttendanceWindowMinutes: integer('default_attendance_window_minutes').notNull().default(5),
    lateAttendanceEnabled: boolean('late_attendance_enabled').notNull().default(true),
    lateThresholdMinutes: integer('late_threshold_minutes').notNull().default(10),
    mentorCorrectionEnabled: boolean('mentor_correction_enabled').notNull().default(true),
    studentCorrectionRequestEnabled: boolean('student_correction_request_enabled').notNull().default(true),
    geofencingEnabled: boolean('geofencing_enabled').notNull().default(false),
    geofenceLatitude: text('geofence_latitude'),
    geofenceLongitude: text('geofence_longitude'),
    geofenceRadiusMeters: integer('geofence_radius_meters').notNull().default(150),
    odAttendancePolicy: text('od_attendance_policy').notNull().default('COUNT_AS_PRESENT'), // COUNT_AS_PRESENT | EXCLUDE_FROM_DENOMINATOR | COUNT_AS_ABSENT
    excusedAttendancePolicy: text('excused_attendance_policy').notNull().default('EXCLUDE_FROM_DENOMINATOR'), // EXCLUDE_FROM_DENOMINATOR | COUNT_AS_PRESENT
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_attendance_policies_dept').on(table.departmentId)]
);

export const classSessions = pgTable(
  'class_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    academicYear: text('academic_year').notNull(),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    programmeId: uuid('programme_id')
      .notNull()
      .references(() => programmes.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    facultyAssignmentId: uuid('faculty_assignment_id').references(() => facultyAssignments.id, {
      onDelete: 'set null',
    }),
    subjectCode: text('subject_code').notNull(),
    subjectName: text('subject_name').notNull(),
    facultyId: uuid('faculty_id')
      .notNull()
      .references(() => faculty.id, { onDelete: 'restrict' }),
    sessionDate: text('session_date').notNull(), // YYYY-MM-DD
    startTime: text('start_time').notNull(), // HH:mm
    endTime: text('end_time'),
    expectedDurationMinutes: integer('expected_duration_minutes').notNull().default(50),
    attendanceWindowMinutes: integer('attendance_window_minutes').notNull().default(5),
    status: text('status').notNull().default('SCHEDULED'), // SCHEDULED | ACTIVE | CLOSED | CANCELLED | EXPIRED
    description: text('description'),
    startedAt: timestamp('started_at'),
    expiresAt: timestamp('expires_at'),
    closedAt: timestamp('closed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_class_sessions_faculty').on(table.facultyId),
    index('idx_class_sessions_class').on(table.batchId, table.sectionId),
    index('idx_class_sessions_subject').on(table.subjectCode),
    index('idx_class_sessions_date').on(table.sessionDate),
    index('idx_class_sessions_status').on(table.status),
  ]
);

export const attendanceEnrollmentSnapshots = pgTable(
  'attendance_enrollment_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    eligibilityStatus: text('eligibility_status').notNull().default('ELIGIBLE'), // ELIGIBLE | INELIGIBLE
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_enrollment_snapshot_session_student').on(table.sessionId, table.studentId),
    index('idx_enrollment_snapshot_session').on(table.sessionId),
    index('idx_enrollment_snapshot_student').on(table.studentId),
  ]
);

export const attendanceQrTokens = pgTable(
  'attendance_qr_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    tokenId: text('token_id').notNull().unique(),
    tokenHash: text('token_hash').notNull().unique(),
    issuedAt: timestamp('issued_at').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_qr_tokens_session').on(table.sessionId),
    index('idx_qr_tokens_expires').on(table.expiresAt),
  ]
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('PRESENT'), // PRESENT | ABSENT | LATE | OD | EXCUSED
    attendanceSource: text('attendance_source').notNull().default('QR_SCAN'), // QR_SCAN | MANUAL | AUTHORIZED_IMPORT | ADMIN_CORRECTION
    markedAt: timestamp('marked_at').defaultNow().notNull(),
    markedBy: uuid('marked_by').references(() => users.id, { onDelete: 'set null' }),
    tokenId: text('token_id'),
    deviceMetadata: jsonb('device_metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_attendance_session_student').on(table.sessionId, table.studentId),
    index('idx_attendance_records_session').on(table.sessionId),
    index('idx_attendance_records_student').on(table.studentId),
    index('idx_attendance_records_status').on(table.status),
  ]
);

export const attendanceAuditLogs = pgTable(
  'attendance_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attendanceRecordId: uuid('attendance_record_id').references(() => attendanceRecords.id, {
      onDelete: 'set null',
    }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    action: text('action').notNull(), // MANUAL_MARK | STATUS_CORRECTION | CORRECTION_REQUEST_APPROVED | SESSION_CLOSED_ABSENCE
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    reason: text('reason').notNull(),
    performedBy: uuid('performed_by').references(() => users.id, { onDelete: 'set null' }),
    performedByEmail: text('performed_by_email').notNull(),
    performedByRole: text('performed_by_role').notNull(),
    performedAt: timestamp('performed_at').defaultNow().notNull(),
    metadata: jsonb('metadata'),
  },
  (table) => [
    index('idx_attendance_audit_session').on(table.sessionId),
    index('idx_attendance_audit_student').on(table.studentId),
    index('idx_attendance_audit_time').on(table.performedAt),
  ]
);

export const attendanceScanEvents = pgTable(
  'attendance_scan_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id').references(() => classSessions.id, { onDelete: 'set null' }),
    studentId: uuid('student_id').references(() => students.id, { onDelete: 'set null' }),
    tokenId: text('token_id'),
    result: text('result').notNull(), // SUCCESS | REJECTED
    failureReason: text('failure_reason'),
    scannedAt: timestamp('scanned_at').defaultNow().notNull(),
    requestMetadata: jsonb('request_metadata'),
  },
  (table) => [
    index('idx_scan_events_session').on(table.sessionId),
    index('idx_scan_events_student').on(table.studentId),
    index('idx_scan_events_result').on(table.result),
    index('idx_scan_events_time').on(table.scannedAt),
  ]
);

export const attendanceCorrectionRequests = pgTable(
  'attendance_correction_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    currentStatus: text('current_status').notNull(),
    requestedStatus: text('requested_status').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewNotes: text('review_notes'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_att_corr_req_student').on(table.studentId),
    index('idx_att_corr_req_session').on(table.sessionId),
    index('idx_att_corr_req_status').on(table.status),
  ]
);

// ---------------------------------------------------------------------------
// 8. Phase 3 — Academic Performance, Internal Marks & Semester Results Tables
// ---------------------------------------------------------------------------

export const academicPolicies = pgTable(
  'academic_policies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    departmentId: uuid('department_id')
      .notNull()
      .unique()
      .references(() => departments.id, { onDelete: 'cascade' }),
    regulationCode: text('regulation_code').notNull().default('SRM-BTECH-R2021'),
    isConfigured: boolean('is_configured').notNull().default(true),
    sgpaEnabled: boolean('sgpa_enabled').notNull().default(true),
    cgpaEnabled: boolean('cgpa_enabled').notNull().default(true),
    cgpaMethod: text('cgpa_method').notNull().default('DIRECT_COURSE_WEIGHTED'),
    failedSubjectPolicy: text('failed_subject_policy').notNull().default('INCLUDE_IN_DENOMINATOR'),
    repeatSubjectPolicy: text('repeat_subject_policy').notNull().default('LATEST_ATTEMPT'),
    absentInternalPolicy: text('absent_internal_policy').notNull().default('TREAT_AS_ZERO'),
    roundingDecimals: integer('rounding_decimals').notNull().default(2),
    calculationVersion: integer('calculation_version').notNull().default(1),
    internalMarksApprovalRequired: boolean('internal_marks_approval_required').notNull().default(true),
    internalMarksAllowPostPubCorrection: boolean('internal_marks_allow_post_pub_correction').notNull().default(true),
    semesterResultsApprovalRequired: boolean('semester_results_approval_required').notNull().default(true),
    semesterResultsAllowPostPubCorrection: boolean('semester_results_allow_post_pub_correction').notNull().default(true),
    mentorInternalCorrectionEnabled: boolean('mentor_internal_correction_enabled').notNull().default(false),
    studentDiscrepancyEnabled: boolean('student_discrepancy_enabled').notNull().default(true),
    lowInternalThresholdPct: integer('low_internal_threshold_pct').notNull().default(50),
    lowCgpaThreshold: doublePrecision('low_cgpa_threshold').notNull().default(6.5),
    sgpaDropAlertDelta: doublePrecision('sgpa_drop_alert_delta').notNull().default(0.75),
    failCountHighRisk: integer('fail_count_high_risk').notNull().default(2),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_academic_policies_dept').on(table.departmentId)]
);

export const internalAssessments = pgTable(
  'internal_assessments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    programmeId: uuid('programme_id')
      .notNull()
      .references(() => programmes.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    facultyAssignmentId: uuid('faculty_assignment_id').references(() => facultyAssignments.id, {
      onDelete: 'set null',
    }),
    academicYear: text('academic_year').notNull(),
    subjectCode: text('subject_code').notNull(),
    subjectName: text('subject_name').notNull(),
    assessmentCode: text('assessment_code').notNull(), // CLA-1 | CLA-2 | TASK-1 | TASK-2 | TASK-3 | custom
    assessmentName: text('assessment_name').notNull(),
    assessmentType: text('assessment_type').notNull().default('CLA'), // CLA | TASK | LAB | QUIZ | OTHER
    maxMarks: doublePrecision('max_marks').notNull(),
    weightage: doublePrecision('weightage').notNull(),
    assessmentDate: text('assessment_date'),
    publicationStatus: text('publication_status').notNull().default('DRAFT'), // DRAFT | SUBMITTED | UNDER_REVIEW | APPROVED | PUBLISHED | REJECTED | LOCKED
    reviewNotes: text('review_notes'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at'),
    publishedAt: timestamp('published_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_internal_assessment_scope').on(
      table.semesterId,
      table.sectionId,
      table.subjectCode,
      table.assessmentCode
    ),
    index('idx_internal_assessments_scope').on(table.semesterId, table.sectionId, table.subjectCode),
    index('idx_internal_assessments_status').on(table.publicationStatus),
  ]
);

export const internalMarks = pgTable(
  'internal_marks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => internalAssessments.id, { onDelete: 'cascade' }),
    subjectCode: text('subject_code').notNull(),
    obtainedMarks: doublePrecision('obtained_marks'),
    normalizedScore: doublePrecision('normalized_score'),
    status: text('status').notNull().default('NOT_ENTERED'), // MARKED | NOT_ENTERED | ABSENT | EXEMPTED | WITHHELD
    remarks: text('remarks'),
    enteredBy: uuid('entered_by').references(() => users.id, { onDelete: 'set null' }),
    enteredAt: timestamp('entered_at').defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('uq_internal_marks_student_assessment').on(table.studentId, table.assessmentId),
    index('idx_internal_marks_student').on(table.studentId),
    index('idx_internal_marks_assessment').on(table.assessmentId),
  ]
);

export const internalMarkImportJobs = pgTable(
  'internal_mark_import_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fileName: text('file_name').notNull(),
    fileType: text('file_type').notNull(),
    academicYear: text('academic_year').notNull(),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    subjectCode: text('subject_code').notNull(),
    subjectName: text('subject_name').notNull(),
    assessmentId: uuid('assessment_id').references(() => internalAssessments.id, {
      onDelete: 'set null',
    }),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    conflictPolicy: text('conflict_policy').notNull().default('SKIP'), // SKIP | UPDATE
    detectedHeadersJson: jsonb('detected_headers_json'),
    columnMappingJson: jsonb('column_mapping_json'),
    rawRowsJson: jsonb('raw_rows_json'),
    previewSummaryJson: jsonb('preview_summary_json'),
    totalRows: integer('total_rows').notNull().default(0),
    successfulRows: integer('successful_rows').notNull().default(0),
    rejectedRows: integer('rejected_rows').notNull().default(0),
    updatedRows: integer('updated_rows').notNull().default(0),
    skippedRows: integer('skipped_rows').notNull().default(0),
    status: text('status').notNull().default('PREVIEW_READY'), // PREVIEW_READY | COMMITTED | FAILED
    uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('idx_im_import_jobs_uploader').on(table.uploadedBy),
    index('idx_im_import_jobs_status').on(table.status),
  ]
);

export const internalMarkImportErrors = pgTable(
  'internal_mark_import_errors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    importJobId: uuid('import_job_id')
      .notNull()
      .references(() => internalMarkImportJobs.id, { onDelete: 'cascade' }),
    rowNumber: integer('row_number').notNull(),
    registerNumber: text('register_number'),
    fieldName: text('field_name'),
    errorCode: text('error_code').notNull(),
    errorMessage: text('error_message').notNull(),
    rawValue: text('raw_value'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_im_import_errors_job').on(table.importJobId)]
);

export const gradeScales = pgTable(
  'grade_scales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    programmeId: uuid('programme_id')
      .notNull()
      .references(() => programmes.id, { onDelete: 'cascade' }),
    academicRegulation: text('academic_regulation').notNull().default('SRM-BTECH-R2021'),
    gradeCode: text('grade_code').notNull(),
    gradeName: text('grade_name').notNull(),
    minimumScore: doublePrecision('minimum_score'),
    maximumScore: doublePrecision('maximum_score'),
    gradePoint: doublePrecision('grade_point').notNull(),
    isPass: boolean('is_pass').notNull().default(true),
    effectiveFrom: text('effective_from').notNull().default('2021-2022'),
    effectiveTo: text('effective_to'),
    version: integer('version').notNull().default(1),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_grade_scales_programme').on(table.programmeId, table.isActive)]
);

export const semesterResults = pgTable(
  'semester_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    programmeId: uuid('programme_id')
      .notNull()
      .references(() => programmes.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    academicYear: text('academic_year').notNull(),
    examinationSession: text('examination_session').notNull(), // e.g. NOV-DEC 2024, APR-MAY 2025
    subjectCode: text('subject_code').notNull(),
    subjectName: text('subject_name').notNull(),
    subjectCategory: text('subject_category').notNull().default('CORE'),
    credits: doublePrecision('credits').notNull(),
    grade: text('grade').notNull(),
    gradePoint: doublePrecision('grade_point').notNull(),
    resultStatus: text('result_status').notNull().default('PASS'), // PASS | FAIL | WITHHELD | ABSENT | INCOMPLETE | REVALUATION_PENDING | UPDATED
    sourceType: text('source_type').notNull().default('OFFICIAL_IMPORT'), // OFFICIAL_IMPORT | MANUAL_ENTRY | REVALUATION_CORRECTION
    publicationStatus: text('publication_status').notNull().default('PUBLISHED'), // DRAFT | APPROVED | PUBLISHED | LOCKED
    officialSgpa: doublePrecision('official_sgpa'),
    officialCgpa: doublePrecision('official_cgpa'),
    previousVersionId: uuid('previous_version_id'),
    isLatestVersion: boolean('is_latest_version').notNull().default(true),
    version: integer('version').notNull().default(1),
    importedBy: uuid('imported_by').references(() => users.id, { onDelete: 'set null' }),
    importedAt: timestamp('imported_at').defaultNow().notNull(),
    publishedAt: timestamp('published_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_semester_result_version').on(
      table.studentId,
      table.semesterId,
      table.subjectCode,
      table.examinationSession,
      table.version
    ),
    index('idx_semester_results_student').on(table.studentId, table.semesterId),
    index('idx_semester_results_latest').on(table.isLatestVersion, table.publicationStatus),
  ]
);

export const semesterResultImportJobs = pgTable(
  'semester_result_import_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fileName: text('file_name').notNull(),
    fileType: text('file_type').notNull(),
    academicYear: text('academic_year').notNull(),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    programmeId: uuid('programme_id')
      .notNull()
      .references(() => programmes.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id').references(() => sections.id, { onDelete: 'set null' }),
    examinationSession: text('examination_session').notNull(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    conflictPolicy: text('conflict_policy').notNull().default('SKIP'), // SKIP | NEW_VERSION
    publishImmediately: boolean('publish_immediately').notNull().default(false),
    detectedHeadersJson: jsonb('detected_headers_json'),
    columnMappingJson: jsonb('column_mapping_json'),
    rawRowsJson: jsonb('raw_rows_json'),
    previewSummaryJson: jsonb('preview_summary_json'),
    totalRows: integer('total_rows').notNull().default(0),
    successfulRows: integer('successful_rows').notNull().default(0),
    rejectedRows: integer('rejected_rows').notNull().default(0),
    updatedRows: integer('updated_rows').notNull().default(0),
    skippedRows: integer('skipped_rows').notNull().default(0),
    status: text('status').notNull().default('PREVIEW_READY'), // PREVIEW_READY | COMMITTED | FAILED
    uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [index('idx_sr_import_jobs_uploader').on(table.uploadedBy)]
);

export const academicImportErrors = pgTable(
  'academic_import_errors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    importJobId: uuid('import_job_id')
      .notNull()
      .references(() => semesterResultImportJobs.id, { onDelete: 'cascade' }),
    rowNumber: integer('row_number').notNull(),
    registerNumber: text('register_number'),
    fieldName: text('field_name'),
    errorCode: text('error_code').notNull(),
    errorMessage: text('error_message').notNull(),
    rawValue: text('raw_value'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_academic_import_errors_job').on(table.importJobId)]
);

export const academicCalculationSnapshots = pgTable(
  'academic_calculation_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    academicYear: text('academic_year').notNull(),
    semesterId: uuid('semester_id').references(() => semesters.id, { onDelete: 'set null' }),
    calculationType: text('calculation_type').notNull(), // SGPA | CGPA
    calculatedValue: doublePrecision('calculated_value'),
    officialValue: doublePrecision('official_value'),
    totalCredits: doublePrecision('total_credits').notNull().default(0),
    earnedCredits: doublePrecision('earned_credits').notNull().default(0),
    isProvisional: boolean('is_provisional').notNull().default(false),
    calculationVersion: integer('calculation_version').notNull().default(1),
    gradingPolicyVersion: text('grading_policy_version').notNull().default('SRM-BTECH-R2021'),
    source: text('source').notNull().default('STUDSRM_CALCULATED'), // STUDSRM_CALCULATED | OFFICIAL_IMPORTED | PROVISIONAL
    calculatedBy: uuid('calculated_by').references(() => users.id, { onDelete: 'set null' }),
    calculatedAt: timestamp('calculated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_calc_snapshots_student').on(table.studentId, table.calculationType)]
);

export const academicRecordAuditLogs = pgTable(
  'academic_record_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordType: text('record_type').notNull(), // INTERNAL_MARK | INTERNAL_ASSESSMENT | SEMESTER_RESULT | GRADE_SCALE | ACADEMIC_POLICY
    recordId: text('record_id').notNull(),
    studentId: uuid('student_id').references(() => students.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    previousValue: jsonb('previous_value'),
    newValue: jsonb('new_value'),
    reason: text('reason').notNull(),
    performedBy: uuid('performed_by').references(() => users.id, { onDelete: 'set null' }),
    performedByEmail: text('performed_by_email').notNull(),
    performedByRole: text('performed_by_role').notNull(),
    performedAt: timestamp('performed_at').defaultNow().notNull(),
    metadata: jsonb('metadata'),
  },
  (table) => [
    index('idx_academic_audit_student').on(table.studentId),
    index('idx_academic_audit_time').on(table.performedAt),
  ]
);

export const academicDiscrepancyRequests = pgTable(
  'academic_discrepancy_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    academicYear: text('academic_year').notNull(),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    subjectCode: text('subject_code').notNull(),
    subjectName: text('subject_name').notNull(),
    assessmentId: uuid('assessment_id').references(() => internalAssessments.id, {
      onDelete: 'set null',
    }),
    semesterResultId: uuid('semester_result_id').references(() => semesterResults.id, {
      onDelete: 'set null',
    }),
    requestType: text('request_type').notNull(), // INTERNAL_MARK | SEMESTER_RESULT
    description: text('description').notNull(),
    attachmentReference: text('attachment_reference'),
    status: text('status').notNull().default('SUBMITTED'), // SUBMITTED | UNDER_REVIEW | RESOLVED | REJECTED | CLOSED
    assignedReviewer: uuid('assigned_reviewer').references(() => users.id, { onDelete: 'set null' }),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewComment: text('review_comment'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (table) => [
    index('idx_discrepancies_student').on(table.studentId),
    index('idx_discrepancies_status').on(table.status),
  ]
);

// ---------------------------------------------------------------------------
// 9. Phase 4 — Online Duty (OD), Multi-Stage Approvals & Student Services Tables
// ---------------------------------------------------------------------------

export const odCategories = pgTable('od_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  categoryName: text('category_name').notNull(),
  categoryCode: text('category_code').notNull().unique(),
  description: text('description'),
  requiresDocument: boolean('requires_document').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const odPolicies = pgTable('od_policies', {
  id: uuid('id').defaultRandom().primaryKey(),
  departmentId: uuid('department_id')
    .notNull()
    .unique()
    .references(() => departments.id, { onDelete: 'cascade' }),
  minimumAttendancePercentage: integer('minimum_attendance_percentage').notNull().default(75),
  mentorReviewRequired: boolean('mentor_review_required').notNull().default(true),
  hodReviewRequired: boolean('hod_review_required').notNull().default(true),
  finalApprovalRequired: boolean('final_approval_required').notNull().default(true),
  finalApproverRole: text('final_approver_role').notNull().default('ADMIN'), // HOD | ADMIN
  exceptionWorkflowEnabled: boolean('exception_workflow_enabled').notNull().default(true),
  odAttendancePolicy: text('od_attendance_policy').notNull().default('RECORD_OD_STATUS'), // DO_NOT_MODIFY | RECORD_OD_STATUS | COUNT_AS_PRESENT_IF_ABSENT
  maxApplicationDays: integer('max_application_days').notNull().default(7),
  advanceNoticeDays: integer('advance_notice_days').notNull().default(0),
  allowPastDateRequests: boolean('allow_past_date_requests').notNull().default(false),
  partialDayEnabled: boolean('partial_day_enabled').notNull().default(true),
  allowOverlappingApplications: boolean('allow_overlapping_applications').notNull().default(false),
  requireSupportingDocument: boolean('require_supporting_document').notNull().default(false),
  approvalReminderHours: integer('approval_reminder_hours').notNull().default(24),
  policyVersion: integer('policy_version').notNull().default(1),
  isActive: boolean('is_active').notNull().default(true),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const odApplications = pgTable(
  'od_applications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => sections.id, { onDelete: 'restrict' }),
    semesterId: uuid('semester_id')
      .notNull()
      .references(() => semesters.id, { onDelete: 'restrict' }),
    academicYear: text('academic_year').notNull(),
    odCategoryId: uuid('od_category_id').references(() => odCategories.id, {
      onDelete: 'set null',
    }),
    odTitle: text('od_title').notNull(),
    eventName: text('event_name').notNull(),
    organizer: text('organizer').notNull(),
    organizerContact: text('organizer_contact'),
    eventDescription: text('event_description'),
    eventLocation: text('event_location').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    startTime: text('start_time'),
    endTime: text('end_time'),
    reason: text('reason').notNull(),
    affectedSubjectsJson: jsonb('affected_subjects_json'),
    eligibilityStatus: text('eligibility_status').notNull().default('ELIGIBLE'),
    isExceptionRequest: boolean('is_exception_request').notNull().default(false),
    exceptionJustification: text('exception_justification'),
    workflowStatus: text('workflow_status').notNull().default('PENDING_MENTOR'),
    returnToStage: text('return_to_stage'), // PENDING_MENTOR | PENDING_HOD | PENDING_FINAL_APPROVAL
    assignedMentorUserId: uuid('assigned_mentor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    currentApproverRole: text('current_approver_role'),
    reconciliationStatus: text('reconciliation_status').notNull().default('NOT_APPLICABLE'), // NOT_APPLICABLE | PENDING_RETRY | RECONCILED
    submittedAt: timestamp('submitted_at').defaultNow(),
    finalizedAt: timestamp('finalized_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_od_apps_student').on(table.studentId),
    index('idx_od_apps_status').on(table.workflowStatus),
    index('idx_od_apps_dates').on(table.startDate, table.endDate),
  ]
);

export const odApplicationSubjects = pgTable(
  'od_application_subjects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    odApplicationId: uuid('od_application_id')
      .notNull()
      .references(() => odApplications.id, { onDelete: 'cascade' }),
    subjectCode: text('subject_code').notNull(),
    subjectName: text('subject_name').notNull(),
    attendancePercentage: doublePrecision('attendance_percentage').notNull(),
    requiredPercentage: integer('required_percentage').notNull(),
    eligibilityStatus: text('eligibility_status').notNull(), // ELIGIBLE | BELOW_THRESHOLD | NO_SESSIONS_YET
    totalClasses: integer('total_classes').notNull().default(0),
    attendedClasses: integer('attended_classes').notNull().default(0),
    snapshotCreatedAt: timestamp('snapshot_created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_od_app_subjects_app').on(table.odApplicationId)]
);

export const odAttachments = pgTable(
  'od_attachments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    odApplicationId: uuid('od_application_id')
      .notNull()
      .references(() => odApplications.id, { onDelete: 'cascade' }),
    documentCategory: text('document_category').notNull().default('EVENT_INVITATION'),
    fileName: text('file_name').notNull(),
    storageReference: text('storage_reference').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    contentBase64: text('content_base64').notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
  },
  (table) => [index('idx_od_attachments_app').on(table.odApplicationId)]
);

export const odApprovalSteps = pgTable(
  'od_approval_steps',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    odApplicationId: uuid('od_application_id')
      .notNull()
      .references(() => odApplications.id, { onDelete: 'cascade' }),
    stepType: text('step_type').notNull(), // MENTOR | HOD | FINAL
    stepOrder: integer('step_order').notNull(),
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    assignedRole: text('assigned_role').notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED | NEEDS_INFORMATION | SKIPPED
    remarks: text('remarks'),
    internalRemarks: text('internal_remarks'),
    isStudentVisible: boolean('is_student_visible').notNull().default(true),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decisionAt: timestamp('decision_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_od_steps_app').on(table.odApplicationId)]
);

export const odApprovalHistory = pgTable(
  'od_approval_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    odApplicationId: uuid('od_application_id')
      .notNull()
      .references(() => odApplications.id, { onDelete: 'cascade' }),
    approvalStepId: uuid('approval_step_id').references(() => odApprovalSteps.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    remarks: text('remarks'),
    isStudentVisible: boolean('is_student_visible').notNull().default(true),
    performedBy: uuid('performed_by').references(() => users.id, { onDelete: 'set null' }),
    performedByEmail: text('performed_by_email').notNull(),
    performedByRole: text('performed_by_role').notNull(),
    performedAt: timestamp('performed_at').defaultNow().notNull(),
    metadata: jsonb('metadata'),
  },
  (table) => [index('idx_od_history_app').on(table.odApplicationId)]
);

export const odAttendanceLinks = pgTable(
  'od_attendance_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    odApplicationId: uuid('od_application_id')
      .notNull()
      .references(() => odApplications.id, { onDelete: 'cascade' }),
    attendanceRecordId: uuid('attendance_record_id').references(() => attendanceRecords.id, {
      onDelete: 'set null',
    }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    appliedPolicy: text('applied_policy').notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_od_att_links_app').on(table.odApplicationId)]
);

export const studentServiceCategories = pgTable('student_service_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  categoryName: text('category_name').notNull(),
  categoryCode: text('category_code').notNull().unique(),
  description: text('description'),
  workflowConfiguration: jsonb('workflow_configuration'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const studentServiceRequests = pgTable(
  'student_service_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    serviceCategoryId: uuid('service_category_id')
      .notNull()
      .references(() => studentServiceCategories.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: text('status').notNull().default('SUBMITTED'), // DRAFT | SUBMITTED | UNDER_REVIEW | NEEDS_INFORMATION | APPROVED | REJECTED | COMPLETED | CANCELLED
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    reviewerRemarks: text('reviewer_remarks'),
    studentResponse: text('student_response'),
    submittedAt: timestamp('submitted_at').defaultNow(),
    reviewedAt: timestamp('reviewed_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_service_req_student').on(table.studentId),
    index('idx_service_req_status').on(table.status),
  ]
);

export const studentServiceDocuments = pgTable('student_service_documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  serviceRequestId: uuid('service_request_id')
    .notNull()
    .references(() => studentServiceRequests.id, { onDelete: 'cascade' }),
  documentType: text('document_type').notNull().default('SUPPORTING_DOCUMENT'),
  fileName: text('file_name').notNull(),
  storageReference: text('storage_reference').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size').notNull(),
  contentBase64: text('content_base64').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
});

export const studentInternships = pgTable(
  'student_internships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    organization: text('organization').notNull(),
    internshipTitle: text('internship_title').notNull(),
    internshipType: text('internship_type').notNull(),
    mode: text('mode').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    duration: text('duration').notNull(),
    domain: text('domain').notNull(),
    role: text('role').notNull(),
    supervisorName: text('supervisor_name'),
    description: text('description'),
    offerLetterRef: text('offer_letter_ref'),
    completionCertRef: text('completion_cert_ref'),
    verificationStatus: text('verification_status').notNull().default('SUBMITTED'), // DRAFT | SUBMITTED | UNDER_REVIEW | VERIFIED | REJECTED | COMPLETED
    verificationRemarks: text('verification_remarks'),
    submittedAt: timestamp('submitted_at').defaultNow(),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_internships_student').on(table.studentId)]
);

export const studentCertifications = pgTable(
  'student_certifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    certificateName: text('certificate_name').notNull(),
    issuingOrganization: text('issuing_organization').notNull(),
    category: text('category').notNull(),
    issueDate: text('issue_date').notNull(),
    expiryDate: text('expiry_date'),
    credentialId: text('credential_id'),
    verificationUrl: text('verification_url'),
    documentReference: text('document_reference'),
    description: text('description'),
    verificationStatus: text('verification_status').notNull().default('PENDING_VERIFICATION'), // PENDING_VERIFICATION | VERIFIED | REJECTED | EXPIRED
    verificationRemarks: text('verification_remarks'),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_certifications_student').on(table.studentId)]
);

export const studentServiceAuditLogs = pgTable('student_service_audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  recordType: text('record_type').notNull(),
  recordId: text('record_id').notNull(),
  action: text('action').notNull(),
  previousValue: jsonb('previous_value'),
  newValue: jsonb('new_value'),
  reason: text('reason').notNull(),
  performedBy: uuid('performed_by').references(() => users.id, { onDelete: 'set null' }),
  performedByEmail: text('performed_by_email').notNull(),
  performedByRole: text('performed_by_role').notNull(),
  performedAt: timestamp('performed_at').defaultNow().notNull(),
  metadata: jsonb('metadata'),
});

export const approvalNotifications = pgTable(
  'approval_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    applicationId: uuid('application_id').references(() => odApplications.id, {
      onDelete: 'cascade',
    }),
    notificationType: text('notification_type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkPath: text('link_path'),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_approval_notifs_recipient').on(table.recipientId)]
);

// ---------------------------------------------------------------------------
// 7. Phase 5 — AI Smart Query, Placement Intelligence, Reports & Monitoring
// ---------------------------------------------------------------------------

export const smartQueryHistory = pgTable(
  'smart_query_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actorRole: text('actor_role').notNull(),
    originalQuestion: text('original_question').notNull(),
    intent: text('intent').notNull(),
    structuredQueryPlan: jsonb('structured_query_plan'),
    aiProvider: text('ai_provider').notNull().default('RULE_ENGINE'),
    executionStatus: text('execution_status').notNull().default('SUCCESS'),
    resultCount: integer('result_count').notNull().default(0),
    executionDurationMs: integer('execution_duration_ms').notNull().default(0),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_sq_history_user').on(table.userId),
    index('idx_sq_history_created').on(table.createdAt),
  ]
);

export const placementEligibilityCriteria = pgTable(
  'placement_eligibility_criteria',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'cascade' }),
    companyName: text('company_name').notNull(),
    roleTitle: text('role_title'),
    minimumCgpa: doublePrecision('minimum_cgpa').notNull().default(7.0),
    maximumActiveBacklogs: integer('maximum_active_backlogs').notNull().default(0),
    minimumAttendance: doublePrecision('minimum_attendance').notNull().default(75),
    requiredCertifications: jsonb('required_certifications').notNull().default([]),
    requiredInternship: boolean('required_internship').notNull().default(false),
    requiredGlobalisation: boolean('required_globalisation').notNull().default(false),
    eligibleBatches: jsonb('eligible_batches').notNull().default([]),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_placement_criteria_dept').on(table.departmentId)]
);

export const scorecardPolicies = pgTable('scorecard_policies', {
  id: uuid('id').defaultRandom().primaryKey(),
  departmentId: uuid('department_id')
    .notNull()
    .unique()
    .references(() => departments.id, { onDelete: 'cascade' }),
  academicWeight: integer('academic_weight').notNull().default(40),
  attendanceWeight: integer('attendance_weight').notNull().default(25),
  internshipWeight: integer('internship_weight').notNull().default(20),
  certificationWeight: integer('certification_weight').notNull().default(15),
  requiredCertificationsCount: integer('required_certifications_count').notNull().default(2),
  requiredInternshipsCount: integer('required_internships_count').notNull().default(1),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const generatedReports = pgTable(
  'generated_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requestedByRole: text('requested_by_role').notNull(),
    reportType: text('report_type').notNull(),
    reportTitle: text('report_title').notNull(),
    format: text('format').notNull(), // PDF | XLSX | CSV
    filterConfiguration: jsonb('filter_configuration').notNull().default({}),
    rowCount: integer('row_count').notNull().default(0),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull().default(0),
    contentBase64: text('content_base64').notNull(),
    status: text('status').notNull().default('COMPLETED'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
  },
  (table) => [
    index('idx_generated_reports_user').on(table.requestedBy),
    index('idx_generated_reports_created').on(table.createdAt),
  ]
);

export const userDashboardPreferences = pgTable('user_dashboard_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  preferencesJson: jsonb('preferences_json').notNull().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiServiceHealthLogs = pgTable(
  'ai_service_health_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    serviceName: text('service_name').notNull(),
    status: text('status').notNull(),
    modelName: text('model_name'),
    responseTimeMs: integer('response_time_ms').notNull().default(0),
    detail: text('detail'),
    checkedAt: timestamp('checked_at').defaultNow().notNull(),
  },
  (table) => [index('idx_ai_health_service_time').on(table.serviceName, table.checkedAt)]
);

export const alertDispatchLogs = pgTable(
  'alert_dispatch_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    dedupKey: text('dedup_key').notNull().unique(),
    recipientUserId: uuid('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    alertType: text('alert_type').notNull(),
    lastSentAt: timestamp('last_sent_at').defaultNow().notNull(),
  },
  (table) => [index('idx_alert_dispatch_recipient').on(table.recipientUserId)]
);




