import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  batches,
  changeRequests,
  departments,
  faculty,
  facultyAssignments,
  importJobs,
  mentorAssignments,
  notifications,
  programmes,
  sections,
  semesters,
  studentCustomFields,
  studentCustomFieldValues,
  students,
  users,
} from '../../db/schema.ts';
import { requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { canReadStudentRecord } from '../../utils/rbac.ts';

const router = Router();

// ---------------------------------------------------------------------------
// Role Dashboards
// ---------------------------------------------------------------------------

router.get('/dashboard/student', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [studentRow] = await db
      .select({
        id: students.id,
        registerNumber: students.registerNumber,
        universityStudentId: students.universityStudentId,
        fullName: students.fullName,
        institutionalEmail: students.institutionalEmail,
        personalEmail: students.personalEmail,
        phoneNumber: students.phoneNumber,
        alternatePhone: students.alternatePhone,
        dateOfBirth: students.dateOfBirth,
        gender: students.gender,
        currentSemester: students.currentSemester,
        admissionYear: students.admissionYear,
        enrollmentStatus: students.enrollmentStatus,
        profilePhotoUrl: students.profilePhotoUrl,
        departmentCode: departments.departmentCode,
        departmentName: departments.departmentName,
        institutionName: departments.institutionName,
        programmeCode: programmes.programmeCode,
        programmeName: programmes.programmeName,
        batchName: batches.batchName,
        sectionName: sections.sectionName,
        accountStatus: users.accountStatus,
        emailVerified: users.emailVerified,
        lastLoginAt: users.lastLoginAt,
      })
      .from(students)
      .innerJoin(departments, eq(students.departmentId, departments.id))
      .innerJoin(programmes, eq(students.programmeId, programmes.id))
      .innerJoin(batches, eq(students.batchId, batches.id))
      .innerJoin(sections, eq(students.sectionId, sections.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(eq(students.userId, req.authUser!.userId));

    const userNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.authUser!.userId))
      .orderBy(desc(notifications.createdAt))
      .limit(10);

    let customFields: Array<{ fieldName: string; value: string; fieldType: string }> = [];
    if (studentRow) {
      const defs = await db
        .select()
        .from(studentCustomFields)
        .where(eq(studentCustomFields.isActive, true));
      const vals = await db
        .select()
        .from(studentCustomFieldValues)
        .where(eq(studentCustomFieldValues.studentId, studentRow.id));
      const vMap = new Map(vals.map((v) => [v.fieldId, v.valueText ?? '']));
      customFields = defs
        .filter((d) => d.visibility === 'ALL_AUTHORIZED' || d.visibility === 'STUDENT_READABLE')
        .map((d) => ({
          fieldName: d.fieldName,
          fieldType: d.fieldType,
          value: vMap.get(d.id) || d.defaultValue || 'Not set',
        }));
    }

    res.json({
      student: studentRow ?? null,
      customFields,
      notifications: userNotifs,
      upcomingModules: [
        { key: 'attendance', title: 'Dynamic QR Attendance', phase: 'Phase 2 · Live', status: 'Scan QR, track subject-wise attendance & shortage alerts', path: '/student/attendance' },
        { key: 'cgpa', title: 'SGPA & CGPA Analytics', phase: 'Phase 3 · Live', status: 'View semester SGPA trend, cumulative CGPA & credit progress', path: '/student/academics/sgpa-cgpa' },
        { key: 'internal_marks', title: 'Internal Marks', phase: 'Phase 3 · Live', status: 'CLA-1, CLA-2 & Task assessments with weighted breakdown', path: '/student/academics/internal-marks' },
        { key: 'semester_results', title: 'Semester Results', phase: 'Phase 3 · Live', status: 'Official published semester grades & discrepancy requests', path: '/student/academics/semester-results' },
        { key: 'od_applications', title: 'Online Duty (OD)', phase: 'Phase 4 · Live', status: '75% subject-wise eligibility check & Mentor-HOD workflow', path: '/student/od' },
        { key: 'internships', title: 'Internships', phase: 'Phase 4 · Live', status: 'Track industrial & research internships with staff verification', path: '/student/services/internships' },
        { key: 'certifications', title: 'Certifications & Globalisation', phase: 'Phase 4 · Live', status: 'Technical & Globalisation credentials verification', path: '/student/services/certifications' },
        { key: 'smart_query', title: 'Smart Query Assistant', phase: 'Phase 5 · Live', status: 'Ask natural-language questions about your own attendance, CGPA & records', path: '/smart-query' },
        { key: 'reports', title: 'Personal Academic Reports', phase: 'Phase 5 · Live', status: 'Generate official PDF, Excel & CSV summaries of your verified records', path: '/reports' },
      ],
    });
  } catch (error) {
    console.error('Student dashboard error:', error);
    res.status(500).json({ error: 'Failed to load student dashboard.' });
  }
});

router.get('/dashboard/faculty', requireAuth, requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const [fac] = await db
      .select({
        id: faculty.id,
        employeeId: faculty.employeeId,
        fullName: faculty.fullName,
        institutionalEmail: faculty.institutionalEmail,
        phoneNumber: faculty.phoneNumber,
        designation: faculty.designation,
        employmentStatus: faculty.employmentStatus,
        departmentCode: departments.departmentCode,
        departmentName: departments.departmentName,
      })
      .from(faculty)
      .innerJoin(departments, eq(faculty.departmentId, departments.id))
      .where(eq(faculty.userId, req.authUser!.userId));

    const assignments = fac
      ? await db
          .select({
            id: facultyAssignments.id,
            batchId: facultyAssignments.batchId,
            batchName: batches.batchName,
            sectionId: facultyAssignments.sectionId,
            sectionName: sections.sectionName,
            semesterNumber: semesters.semesterNumber,
            academicYear: facultyAssignments.academicYear,
            subjectCode: facultyAssignments.subjectCode,
            subjectName: facultyAssignments.subjectName,
          })
          .from(facultyAssignments)
          .innerJoin(batches, eq(facultyAssignments.batchId, batches.id))
          .innerJoin(sections, eq(facultyAssignments.sectionId, sections.id))
          .innerJoin(semesters, eq(facultyAssignments.semesterId, semesters.id))
          .where(eq(facultyAssignments.facultyId, fac.id))
      : [];

    const allStudents = await db
      .select({
        id: students.id,
        userId: students.userId,
        registerNumber: students.registerNumber,
        fullName: students.fullName,
        institutionalEmail: students.institutionalEmail,
        departmentId: students.departmentId,
        batchId: students.batchId,
        batchName: batches.batchName,
        sectionId: students.sectionId,
        sectionName: sections.sectionName,
        currentSemester: students.currentSemester,
        accountStatus: users.accountStatus,
      })
      .from(students)
      .innerJoin(batches, eq(students.batchId, batches.id))
      .innerJoin(sections, eq(students.sectionId, sections.id))
      .leftJoin(users, eq(students.userId, users.id));

    const authorizedStudents = allStudents.filter((s) => canReadStudentRecord(req.authUser!, s));

    res.json({
      faculty: fac ?? null,
      assignments,
      authorizedStudentCount: authorizedStudents.length,
      recentStudents: authorizedStudents.slice(0, 8),
    });
  } catch (error) {
    console.error('Faculty dashboard error:', error);
    res.status(500).json({ error: 'Failed to load faculty dashboard.' });
  }
});

router.get('/dashboard/mentor', requireAuth, requireRoles('MENTOR', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const assigned = req.authUser!.facultyId
      ? await db
          .select({
            id: mentorAssignments.id,
            batchId: mentorAssignments.batchId,
            batchName: batches.batchName,
            sectionId: mentorAssignments.sectionId,
            sectionName: sections.sectionName,
            semesterId: mentorAssignments.semesterId,
            semesterNumber: semesters.semesterNumber,
            academicYear: mentorAssignments.academicYear,
            status: mentorAssignments.status,
          })
          .from(mentorAssignments)
          .innerJoin(batches, eq(mentorAssignments.batchId, batches.id))
          .innerJoin(sections, eq(mentorAssignments.sectionId, sections.id))
          .innerJoin(semesters, eq(mentorAssignments.semesterId, semesters.id))
          .where(eq(mentorAssignments.mentorId, req.authUser!.facultyId))
      : [];

    const allStudents = await db
      .select({
        id: students.id,
        userId: students.userId,
        registerNumber: students.registerNumber,
        fullName: students.fullName,
        institutionalEmail: students.institutionalEmail,
        phoneNumber: students.phoneNumber,
        departmentId: students.departmentId,
        batchId: students.batchId,
        batchName: batches.batchName,
        sectionId: students.sectionId,
        sectionName: sections.sectionName,
        currentSemester: students.currentSemester,
        updatedAt: students.updatedAt,
        accountStatus: users.accountStatus,
      })
      .from(students)
      .innerJoin(batches, eq(students.batchId, batches.id))
      .innerJoin(sections, eq(students.sectionId, sections.id))
      .leftJoin(users, eq(students.userId, users.id))
      .orderBy(desc(students.updatedAt));

    const myStudents = allStudents.filter((s) => canReadStudentRecord(req.authUser!, s));
    const activeAccounts = myStudents.filter((s) => s.accountStatus === 'ACTIVE').length;
    const pendingAccounts = myStudents.filter((s) => s.accountStatus === 'PENDING_VERIFICATION').length;

    const myImports = await db
      .select()
      .from(importJobs)
      .where(eq(importJobs.uploadedBy, req.authUser!.userId))
      .orderBy(desc(importJobs.createdAt))
      .limit(8);

    const totalImportErrors = myImports.reduce((acc, j) => acc + j.invalidCount, 0);

    res.json({
      assignedClasses: assigned,
      metrics: {
        totalStudents: myStudents.length,
        activeAccounts,
        pendingVerifications: pendingAccounts,
        recentImportsCount: myImports.length,
        importErrorsCount: totalImportErrors,
      },
      recentImports: myImports,
      recentlyUpdatedStudents: myStudents.slice(0, 6),
    });
  } catch (error) {
    console.error('Mentor dashboard error:', error);
    res.status(500).json({ error: 'Failed to load mentor dashboard.' });
  }
});

router.get('/dashboard/hod', requireAuth, requireRoles('HOD', 'ADMIN'), async (_req, res) => {
  try {
    const [allStudents, allFaculty, allMentors, recentImports, pendingRequests] = await Promise.all([
      db
        .select({
          id: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          phoneNumber: students.phoneNumber,
          personalEmail: students.personalEmail,
          batchName: batches.batchName,
          sectionName: sections.sectionName,
          currentSemester: students.currentSemester,
          accountStatus: users.accountStatus,
        })
        .from(students)
        .innerJoin(batches, eq(students.batchId, batches.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .leftJoin(users, eq(students.userId, users.id)),
      db.select().from(faculty),
      db
        .select({
          id: mentorAssignments.id,
          mentorName: faculty.fullName,
          batchName: batches.batchName,
          sectionName: sections.sectionName,
          semesterNumber: semesters.semesterNumber,
          academicYear: mentorAssignments.academicYear,
        })
        .from(mentorAssignments)
        .innerJoin(faculty, eq(mentorAssignments.mentorId, faculty.id))
        .innerJoin(batches, eq(mentorAssignments.batchId, batches.id))
        .innerJoin(sections, eq(mentorAssignments.sectionId, sections.id))
        .innerJoin(semesters, eq(mentorAssignments.semesterId, semesters.id)),
      db
        .select({
          id: importJobs.id,
          fileName: importJobs.fileName,
          status: importJobs.status,
          newCount: importJobs.newCount,
          updatedCount: importJobs.updatedCount,
          invalidCount: importJobs.invalidCount,
          uploaderEmail: users.email,
          createdAt: importJobs.createdAt,
        })
        .from(importJobs)
        .innerJoin(users, eq(importJobs.uploadedBy, users.id))
        .orderBy(desc(importJobs.createdAt))
        .limit(8),
      db
        .select({
          id: changeRequests.id,
          requestType: changeRequests.requestType,
          entityType: changeRequests.entityType,
          entityId: changeRequests.entityId,
          payloadJson: changeRequests.payloadJson,
          reason: changeRequests.reason,
          status: changeRequests.status,
          requesterEmail: users.email,
          createdAt: changeRequests.createdAt,
        })
        .from(changeRequests)
        .innerJoin(users, eq(changeRequests.requestedBy, users.id))
        .where(eq(changeRequests.status, 'PENDING'))
        .orderBy(desc(changeRequests.createdAt)),
    ]);

    const byBatchMap = new Map<string, number>();
    const bySectionMap = new Map<string, number>();
    const byStatusMap = new Map<string, number>();
    let missingPhone = 0;
    let missingPersonalEmail = 0;

    for (const s of allStudents) {
      byBatchMap.set(s.batchName, (byBatchMap.get(s.batchName) ?? 0) + 1);
      const secKey = `${s.batchName} · Sec ${s.sectionName}`;
      bySectionMap.set(secKey, (bySectionMap.get(secKey) ?? 0) + 1);
      const st = s.accountStatus || 'PENDING_VERIFICATION';
      byStatusMap.set(st, (byStatusMap.get(st) ?? 0) + 1);
      if (!s.phoneNumber) missingPhone += 1;
      if (!s.personalEmail) missingPersonalEmail += 1;
    }

    const pendingVerificationCount = byStatusMap.get('PENDING_VERIFICATION') ?? 0;

    const dataQualityWarnings: Array<{ severity: 'warning' | 'info'; title: string; detail: string; count: number }> = [];
    if (pendingVerificationCount > 0) {
      dataQualityWarnings.push({
        severity: 'warning',
        title: 'Unverified Student Accounts',
        detail: 'Provisioned institutional Gmail accounts awaiting student email verification.',
        count: pendingVerificationCount,
      });
    }
    if (missingPhone > 0) {
      dataQualityWarnings.push({
        severity: 'warning',
        title: 'Missing Student Phone Numbers',
        detail: 'Records without primary contact phone numbers.',
        count: missingPhone,
      });
    }
    if (missingPersonalEmail > 0) {
      dataQualityWarnings.push({
        severity: 'info',
        title: 'Missing Personal Recovery Emails',
        detail: 'Students without a secondary personal email on file.',
        count: missingPersonalEmail,
      });
    }

    res.json({
      metrics: {
        totalStudents: allStudents.length,
        totalFaculty: allFaculty.length,
        mentorAssignmentsCount: allMentors.length,
        activeAccounts: byStatusMap.get('ACTIVE') ?? 0,
        pendingVerifications: pendingVerificationCount,
        pendingApprovals: pendingRequests.length,
      },
      batchDistribution: Array.from(byBatchMap.entries()).map(([batchName, count]) => ({
        batchName,
        count,
      })),
      sectionDistribution: Array.from(bySectionMap.entries()).map(([label, count]) => ({
        label,
        count,
      })),
      accountStatusBreakdown: Array.from(byStatusMap.entries()).map(([status, count]) => ({
        status,
        count,
      })),
      mentorAssignments: allMentors,
      recentImports,
      dataQualityWarnings,
      pendingApprovals: pendingRequests,
    });
  } catch (error) {
    console.error('HOD dashboard error:', error);
    res.status(500).json({ error: 'Failed to load HOD dashboard.' });
  }
});

router.get('/dashboard/admin', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
  try {
    const [
      allUsers,
      allStudents,
      allFaculty,
      allMentors,
      allBatches,
      allSections,
      allDepartments,
      allCustomFields,
      recentImports,
      recentAudit,
    ] = await Promise.all([
      db.select().from(users),
      db.select().from(students),
      db.select().from(faculty),
      db.select().from(mentorAssignments),
      db.select().from(batches),
      db.select().from(sections),
      db.select().from(departments),
      db.select().from(studentCustomFields),
      db
        .select({
          id: importJobs.id,
          fileName: importJobs.fileName,
          status: importJobs.status,
          totalRows: importJobs.totalRows,
          newCount: importJobs.newCount,
          invalidCount: importJobs.invalidCount,
          uploaderEmail: users.email,
          createdAt: importJobs.createdAt,
        })
        .from(importJobs)
        .innerJoin(users, eq(importJobs.uploadedBy, users.id))
        .orderBy(desc(importJobs.createdAt))
        .limit(8),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(12),
    ]);

    const activeAccounts = allUsers.filter((u) => u.accountStatus === 'ACTIVE').length;
    const pendingAccounts = allUsers.filter((u) => u.accountStatus === 'PENDING_VERIFICATION').length;
    const uniqueMentors = new Set(allMentors.map((m) => m.mentorId)).size;

    res.json({
      metrics: {
        totalStudents: allStudents.length,
        totalFaculty: allFaculty.length,
        totalMentors: uniqueMentors,
        totalActiveAccounts: activeAccounts,
        pendingVerificationAccounts: pendingAccounts,
        totalBatches: allBatches.length,
        totalSections: allSections.length,
        totalDepartments: allDepartments.length,
        activeCustomFields: allCustomFields.filter((f) => f.isActive).length,
      },
      recentImports,
      recentActivity: recentAudit,
    });
  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ error: 'Failed to load Admin dashboard.' });
  }
});

// ---------------------------------------------------------------------------
// Audit Logs & Notifications
// ---------------------------------------------------------------------------

router.get('/audit-logs', requireAuth, requireRoles('ADMIN', 'HOD'), async (req, res) => {
  try {
    const entityType = String(req.query.entityType || '').trim();
    const action = String(req.query.action || '').trim();
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);

    const filtered = rows.filter((r) => {
      if (entityType && r.entityType !== entityType) return false;
      if (action && !r.action.toLowerCase().includes(action.toLowerCase())) return false;
      return true;
    });

    res.json({ items: filtered });
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ error: 'Failed to load audit logs.' });
  }
});

router.get('/audit-logs/:id', requireAuth, requireRoles('ADMIN', 'HOD'), async (req, res) => {
  try {
    const [entry] = await db.select().from(auditLogs).where(eq(auditLogs.id, String(req.params.id)));
    if (!entry) {
      res.status(404).json({ error: 'Audit log entry not found.' });
      return;
    }
    res.json({ auditLog: entry });
  } catch (error) {
    console.error('Audit log detail error:', error);
    res.status(500).json({ error: 'Failed to load audit entry.' });
  }
});

router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const items = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.authUser!.userId))
      .orderBy(desc(notifications.createdAt))
      .limit(20);
    res.json({ items });
  } catch (error) {
    console.error('Notifications error:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

router.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.id, String(req.params.id)),
          eq(notifications.userId, req.authUser!.userId)
        )
      );
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

// ---------------------------------------------------------------------------
// Health Check & OpenAPI 3.0 Documentation
// ---------------------------------------------------------------------------

router.get('/health', (_req, res) => {
  res.json({
    status: 'UP',
    service: 'studsrm-api',
    phases: [1, 2, 3, 4, 5],
    timestamp: new Date().toISOString(),
  });
});

router.get('/openapi.json', (_req, res) => {
  res.json({
    openapi: '3.0.3',
    info: {
      title: 'StudSRM 2.0 Unified Platform API',
      version: '2.0.0',
      description:
        'REST API for StudSRM 2.0 (Phases 1–5) — Identity & RBAC, Dynamic QR Attendance, Academic Performance & SGPA/CGPA, OD & Student Services, Ollama AI Smart Query, Analytics, Placement Readiness, and Reports.',
    },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/auth/login': { post: { summary: 'Authenticate with institutional email and password', tags: ['Auth'] } },
      '/auth/firebase': { post: { summary: 'Authenticate via Google Sign-In Firebase ID token', tags: ['Auth'] } },
      '/auth/logout': { post: { summary: 'Revoke refresh session and clear HttpOnly cookie', tags: ['Auth'] } },
      '/auth/refresh': { post: { summary: 'Rotate HttpOnly refresh token and issue new JWT access token', tags: ['Auth'] } },
      '/auth/verify-email': { post: { summary: 'Verify institutional email token and set account password', tags: ['Auth'] } },
      '/auth/forgot-password': { post: { summary: 'Issue time-limited password reset token', tags: ['Auth'] } },
      '/auth/reset-password': { post: { summary: 'Reset password using valid recovery token', tags: ['Auth'] } },
      '/auth/me': { get: { summary: 'Return authenticated user context and role scope', tags: ['Auth'] } },
      '/students': { get: { summary: 'List role-scoped students with search, filters, sorting, and pagination', tags: ['Students'] }, post: { summary: 'Create an individual student and provision PENDING_VERIFICATION account', tags: ['Students'] } },
      '/students/{id}': { get: { summary: 'Fetch student profile with IDOR protection', tags: ['Students'] }, put: { summary: 'Update permitted student fields by role', tags: ['Students'] } },
      '/students/{id}/status': { patch: { summary: 'Change student account status (Admin)', tags: ['Students'] } },
      '/students/search': { get: { summary: 'Search authorized students by register number or name', tags: ['Students'] } },
      '/students/{id}/custom-fields': { get: { summary: 'Fetch dynamic custom field values for student', tags: ['Students'] } },
      '/faculty': { get: { summary: 'List department faculty', tags: ['Faculty'] }, post: { summary: 'Create faculty record and account (Admin)', tags: ['Faculty'] } },
      '/departments': { get: { summary: 'List departments', tags: ['Academic Structure'] }, post: { summary: 'Create department (Admin)', tags: ['Academic Structure'] } },
      '/programmes': { get: { summary: 'List programmes', tags: ['Academic Structure'] }, post: { summary: 'Create programme (Admin)', tags: ['Academic Structure'] } },
      '/batches': { get: { summary: 'List academic batches', tags: ['Academic Structure'] }, post: { summary: 'Create batch (Admin)', tags: ['Academic Structure'] } },
      '/semesters': { get: { summary: 'List semesters', tags: ['Academic Structure'] }, post: { summary: 'Create semester (Admin)', tags: ['Academic Structure'] } },
      '/sections': { get: { summary: 'List sections', tags: ['Academic Structure'] }, post: { summary: 'Create section (Admin)', tags: ['Academic Structure'] } },
      '/mentors/assignments': { get: { summary: 'List mentor class assignments', tags: ['Assignments'] }, post: { summary: 'Assign mentor to batch and section (Admin)', tags: ['Assignments'] } },
      '/imports/templates/students': { get: { summary: 'Download official XLSX or CSV template including active custom fields', tags: ['Imports'] } },
      '/imports/students/upload': { post: { summary: 'Upload XLSX/CSV file, auto-map columns, and generate preview', tags: ['Imports'] } },
      '/imports/students/{jobId}/mapping': { post: { summary: 'Override column mapping or conflict policy and re-validate', tags: ['Imports'] } },
      '/imports/students/{jobId}/preview': { get: { summary: 'Inspect validated rows and errors for an import job', tags: ['Imports'] } },
      '/imports/students/{jobId}/confirm': { post: { summary: 'Transactionally commit validated student import', tags: ['Imports'] } },
      '/imports/students/{jobId}/rollback': { post: { summary: 'Controlled non-destructive rollback of unverified imported records', tags: ['Imports'] } },
      '/imports/history': { get: { summary: 'View scoped import history', tags: ['Imports'] } },
      '/imports/{jobId}/errors': { get: { summary: 'Download or inspect row-level validation errors', tags: ['Imports'] } },
      '/custom-fields': { get: { summary: 'List dynamic custom field definitions', tags: ['Custom Fields'] }, post: { summary: 'Create dynamic custom field', tags: ['Custom Fields'] } },
      '/custom-fields/{id}/status': { patch: { summary: 'Activate or deactivate custom field without destructive delete', tags: ['Custom Fields'] } },
      '/dashboard/student': { get: { summary: 'Student role dashboard payload', tags: ['Dashboards'] } },
      '/dashboard/faculty': { get: { summary: 'Faculty role dashboard payload', tags: ['Dashboards'] } },
      '/dashboard/mentor': { get: { summary: 'Mentor role dashboard payload', tags: ['Dashboards'] } },
      '/dashboard/hod': { get: { summary: 'HOD department overview and data quality metrics', tags: ['Dashboards'] } },
      '/dashboard/admin': { get: { summary: 'Admin platform overview metrics', tags: ['Dashboards'] } },
      '/audit-logs': { get: { summary: 'Query immutable audit trail', tags: ['Audit'] } },
    },
  });
});

export default router;
