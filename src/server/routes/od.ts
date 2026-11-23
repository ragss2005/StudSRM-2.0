import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  approvalNotifications,
  attendanceAuditLogs,
  attendanceEnrollmentSnapshots,
  attendancePolicies,
  attendanceRecords,
  batches,
  classSessions,
  departments,
  faculty,
  mentorAssignments,
  odApplicationSubjects,
  odApplications,
  odApprovalHistory,
  odApprovalSteps,
  odAttachments,
  odAttendanceLinks,
  odCategories,
  odPolicies,
  programmes,
  sections,
  semesters,
  students,
  users,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { createNotification, writeAuditLog } from '../audit.ts';
import { hasAnyRole } from '../../utils/rbac.ts';
import {
  calculateAttendanceSummary,
  type AttendancePolicyConfig,
  type AttendanceStatus,
  type SessionStatus,
} from '../../utils/attendanceEngine.ts';
import { sanitizeSpreadsheetCell } from '../../utils/academicEngine.ts';
import {
  canTransitionOdWorkflow,
  createSignedDocumentToken,
  DEFAULT_OD_POLICY,
  determineOdAttendanceReconciliation,
  evaluateOdSubjectEligibility,
  getInitialSubmissionStatus,
  getNextStatusOnApproval,
  validateOdDateRange,
  validatePrivateDocumentUpload,
  verifySignedDocumentToken,
  type OdAttendanceTreatmentPolicy,
  type OdPolicyConfig,
  type OdWorkflowStatus,
  type SubjectAttendanceInput,
} from '../../utils/odWorkflowEngine.ts';

const router = Router();

const DOC_MAX_MB = Math.min(20, Math.max(2, Number(process.env.OD_DOC_MAX_FILE_SIZE_MB || 10)));
const EPHEMERAL_OD_DOC_SECRET = crypto.randomBytes(32).toString('hex');
function getDocTokenSecret(): string {
  const configured =
    process.env.OD_DOC_SIGNING_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    process.env.JWT_ACCESS_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  return EPHEMERAL_OD_DOC_SECRET;
}

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: DOC_MAX_MB * 1024 * 1024 },
});

// ---------------------------------------------------------------------------
// Helpers: Policy, Real Phase 2 Attendance Eligibility & Attendance Reconciliation
// ---------------------------------------------------------------------------

async function getOdPolicy(departmentId?: string | null) {
  let row;
  if (departmentId) {
    [row] = await db.select().from(odPolicies).where(eq(odPolicies.departmentId, departmentId));
  }
  if (!row) {
    [row] = await db.select().from(odPolicies).limit(1);
  }
  if (!row) {
    return {
      id: null as string | null,
      departmentId: departmentId || null,
      ...DEFAULT_OD_POLICY,
      approvalReminderHours: 24,
      isActive: true,
    };
  }
  return {
    ...row,
    finalApproverRole: (row.finalApproverRole === 'HOD' ? 'HOD' : 'ADMIN') as 'HOD' | 'ADMIN',
    odAttendancePolicy: row.odAttendancePolicy as OdAttendanceTreatmentPolicy,
  };
}

function toPolicyConfig(row: Awaited<ReturnType<typeof getOdPolicy>>): OdPolicyConfig {
  return {
    minimumAttendancePercentage: row.minimumAttendancePercentage,
    mentorReviewRequired: row.mentorReviewRequired,
    hodReviewRequired: row.hodReviewRequired,
    finalApprovalRequired: row.finalApprovalRequired,
    finalApproverRole: row.finalApproverRole,
    exceptionWorkflowEnabled: row.exceptionWorkflowEnabled,
    odAttendancePolicy: row.odAttendancePolicy,
    maxApplicationDays: row.maxApplicationDays,
    advanceNoticeDays: row.advanceNoticeDays,
    allowPastDateRequests: row.allowPastDateRequests,
    partialDayEnabled: row.partialDayEnabled,
    allowOverlappingApplications: row.allowOverlappingApplications,
    requireSupportingDocument: row.requireSupportingDocument,
    policyVersion: row.policyVersion,
  };
}

/**
 * Computes subject-wise attendance directly from Phase 2 attendance tables
 * (attendance_enrollment_snapshots + class_sessions + attendance_records).
 * NEVER uses overall average or a separate attendance table.
 */
async function computeStudentSubjectAttendanceForOd(
  studentId: string,
  departmentId: string
): Promise<SubjectAttendanceInput[]> {
  const [attPolicyRow] = await db
    .select()
    .from(attendancePolicies)
    .where(eq(attendancePolicies.departmentId, departmentId));

  const attPolicy: Pick<
    AttendancePolicyConfig,
    | 'minimumAttendancePercentage'
    | 'warningThresholdPercentage'
    | 'odAttendancePolicy'
    | 'excusedAttendancePolicy'
  > = {
    minimumAttendancePercentage: attPolicyRow?.minimumAttendancePercentage ?? 75,
    warningThresholdPercentage: attPolicyRow?.warningThresholdPercentage ?? 80,
    odAttendancePolicy:
      (attPolicyRow?.odAttendancePolicy as AttendancePolicyConfig['odAttendancePolicy']) ??
      'COUNT_AS_PRESENT',
    excusedAttendancePolicy:
      (attPolicyRow?.excusedAttendancePolicy as AttendancePolicyConfig['excusedAttendancePolicy']) ??
      'EXCLUDE_FROM_DENOMINATOR',
  };

  const snapshots = await db
    .select({
      sessionId: classSessions.id,
      subjectCode: classSessions.subjectCode,
      subjectName: classSessions.subjectName,
      sessionStatus: classSessions.status,
      recordStatus: attendanceRecords.status,
    })
    .from(attendanceEnrollmentSnapshots)
    .innerJoin(classSessions, eq(attendanceEnrollmentSnapshots.sessionId, classSessions.id))
    .leftJoin(
      attendanceRecords,
      and(
        eq(attendanceRecords.sessionId, classSessions.id),
        eq(attendanceRecords.studentId, studentId)
      )
    )
    .where(eq(attendanceEnrollmentSnapshots.studentId, studentId));

  const bySubject = new Map<
    string,
    {
      subjectCode: string;
      subjectName: string;
      rows: Array<{ sessionId: string; sessionStatus: SessionStatus; status: AttendanceStatus }>;
    }
  >();

  for (const row of snapshots) {
    const grp = bySubject.get(row.subjectCode);
    const entry = {
      sessionId: row.sessionId,
      sessionStatus: row.sessionStatus as SessionStatus,
      status: (row.recordStatus || 'ABSENT') as AttendanceStatus,
    };
    if (grp) {
      grp.rows.push(entry);
    } else {
      bySubject.set(row.subjectCode, {
        subjectCode: row.subjectCode,
        subjectName: row.subjectName,
        rows: [entry],
      });
    }
  }

  return Array.from(bySubject.values())
    .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode))
    .map((grp) => {
      const summary = calculateAttendanceSummary(grp.rows, attPolicy);
      return {
        subjectCode: grp.subjectCode,
        subjectName: grp.subjectName,
        totalClasses: summary.totalConducted,
        attendedClasses: summary.attendedEffective,
        percentage: summary.percentage,
      };
    });
}

async function resolveAssignedMentorUserId(batchId: string, sectionId: string): Promise<string | null> {
  const [ma] = await db
    .select({ userId: faculty.userId })
    .from(mentorAssignments)
    .innerJoin(faculty, eq(mentorAssignments.mentorId, faculty.id))
    .where(
      and(
        eq(mentorAssignments.batchId, batchId),
        eq(mentorAssignments.sectionId, sectionId),
        eq(mentorAssignments.status, 'ACTIVE')
      )
    )
    .limit(1);
  return ma?.userId ?? null;
}

async function createOdApprovalNotification(opts: {
  recipientId: string;
  applicationId: string;
  type: string;
  title: string;
  message: string;
  linkPath?: string;
}) {
  await db.insert(approvalNotifications).values({
    recipientId: opts.recipientId,
    applicationId: opts.applicationId,
    notificationType: opts.type,
    title: opts.title,
    message: opts.message,
    linkPath: opts.linkPath ?? null,
  });
  await createNotification({
    userId: opts.recipientId,
    title: opts.title,
    message: opts.message,
    category: 'OD_WORKFLOW',
  });
}

/**
 * Reconciles an APPROVED OD application with matching Phase 2 class sessions.
 * Preserves genuine QR-marked PRESENT attendance. Never silently fails.
 */
async function reconcileApprovedOdAttendance(
  applicationId: string,
  actor: { userId: string; email: string; role: string }
): Promise<{ ok: boolean; linkedCount: number; preservedQrCount: number; error?: string }> {
  try {
    const [app] = await db.select().from(odApplications).where(eq(odApplications.id, applicationId));
    if (!app || app.workflowStatus !== 'APPROVED') {
      return { ok: false, linkedCount: 0, preservedQrCount: 0, error: 'Application is not in APPROVED status.' };
    }

    const policy = await getOdPolicy(app.departmentId);
    const matchingSessions = await db
      .select()
      .from(classSessions)
      .where(
        and(
          eq(classSessions.sectionId, app.sectionId),
          gte(classSessions.sessionDate, app.startDate),
          lte(classSessions.sessionDate, app.endDate)
        )
      );

    let linkedCount = 0;
    let preservedQrCount = 0;

    for (const sess of matchingSessions) {
      if (sess.status === 'CANCELLED') continue;

      const [existingRec] = await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.sessionId, sess.id),
            eq(attendanceRecords.studentId, app.studentId)
          )
        );

      const decision = determineOdAttendanceReconciliation(
        existingRec?.status ?? null,
        existingRec?.attendanceSource ?? null,
        policy.odAttendancePolicy
      );

      if (!decision.shouldUpdate) {
        if (existingRec?.status === 'PRESENT' && existingRec?.attendanceSource === 'QR_SCAN') {
          preservedQrCount += 1;
        }
        continue;
      }

      let recordId = existingRec?.id ?? null;
      const prevStatus = existingRec?.status ?? null;

      if (existingRec) {
        await db
          .update(attendanceRecords)
          .set({
            status: decision.newStatus!,
            attendanceSource: 'ADMIN_CORRECTION',
            deviceMetadata: {
              odReconciled: true,
              odApplicationId: app.id,
              odTitle: app.odTitle,
            },
            updatedAt: new Date(),
          })
          .where(eq(attendanceRecords.id, existingRec.id));
      } else {
        const [inserted] = await db
          .insert(attendanceRecords)
          .values({
            sessionId: sess.id,
            studentId: app.studentId,
            status: decision.newStatus!,
            attendanceSource: 'ADMIN_CORRECTION',
            markedAt: new Date(),
            markedBy: actor.userId,
            deviceMetadata: {
              odReconciled: true,
              odApplicationId: app.id,
              odTitle: app.odTitle,
            },
          })
          .returning();
        recordId = inserted.id;
      }

      await db.insert(odAttendanceLinks).values({
        odApplicationId: app.id,
        attendanceRecordId: recordId,
        sessionId: sess.id,
        studentId: app.studentId,
        appliedPolicy: policy.odAttendancePolicy,
        previousStatus: prevStatus,
        newStatus: decision.newStatus!,
      });

      await db.insert(attendanceAuditLogs).values({
        attendanceRecordId: recordId,
        sessionId: sess.id,
        studentId: app.studentId,
        action: 'OD_RECONCILIATION',
        previousStatus: prevStatus,
        newStatus: decision.newStatus!,
        reason: `${decision.reason} [OD Application ${app.id}]`,
        performedBy: actor.userId,
        performedByEmail: actor.email,
        performedByRole: actor.role,
      });

      linkedCount += 1;
    }

    await db
      .update(odApplications)
      .set({ reconciliationStatus: 'RECONCILED', updatedAt: new Date() })
      .where(eq(odApplications.id, app.id));

    return { ok: true, linkedCount, preservedQrCount };
  } catch (err) {
    console.error('OD attendance reconciliation error:', err);
    await db
      .update(odApplications)
      .set({ reconciliationStatus: 'PENDING_RETRY', updatedAt: new Date() })
      .where(eq(odApplications.id, applicationId));
    return {
      ok: false,
      linkedCount: 0,
      preservedQrCount: 0,
      error: err instanceof Error ? err.message : 'Reconciliation failed',
    };
  }
}

async function canAccessOdApplication(
  req: AuthRequest,
  app: { studentId: string; departmentId: string; batchId: string; sectionId: string; assignedMentorUserId: string | null }
): Promise<boolean> {
  const ctx = req.authUser!;
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (hasAnyRole(ctx.roles, ['HOD']) && ctx.departmentId === app.departmentId) return true;
  if (hasAnyRole(ctx.roles, ['STUDENT'])) {
    const [st] = await db.select({ id: students.id }).from(students).where(eq(students.userId, ctx.userId));
    return st?.id === app.studentId;
  }
  if (hasAnyRole(ctx.roles, ['MENTOR'])) {
    if (app.assignedMentorUserId === ctx.userId) return true;
    if ((ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === app.sectionId)) return true;
  }
  if (hasAnyRole(ctx.roles, ['FACULTY'])) {
    if ((ctx.facultyAssignedSections ?? []).some((s) => s.sectionId === app.sectionId)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 1. Live Subject-Wise Eligibility Check & Auto-Populated Student Context
// ---------------------------------------------------------------------------

router.post('/eligibility/check', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authUser!;
    let stRow;

    if (hasAnyRole(ctx.roles, ['STUDENT']) && !hasAnyRole(ctx.roles, ['ADMIN', 'HOD', 'MENTOR'])) {
      [stRow] = await db
        .select({
          id: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          institutionalEmail: students.institutionalEmail,
          departmentId: students.departmentId,
          departmentCode: departments.departmentCode,
          departmentName: departments.departmentName,
          programmeName: programmes.programmeName,
          batchId: students.batchId,
          batchName: batches.batchName,
          sectionId: students.sectionId,
          sectionName: sections.sectionName,
          currentSemester: students.currentSemester,
        })
        .from(students)
        .innerJoin(departments, eq(students.departmentId, departments.id))
        .innerJoin(programmes, eq(students.programmeId, programmes.id))
        .innerJoin(batches, eq(students.batchId, batches.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .where(eq(students.userId, ctx.userId));
    } else if (req.body?.studentId) {
      [stRow] = await db
        .select({
          id: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          institutionalEmail: students.institutionalEmail,
          departmentId: students.departmentId,
          departmentCode: departments.departmentCode,
          departmentName: departments.departmentName,
          programmeName: programmes.programmeName,
          batchId: students.batchId,
          batchName: batches.batchName,
          sectionId: students.sectionId,
          sectionName: sections.sectionName,
          currentSemester: students.currentSemester,
        })
        .from(students)
        .innerJoin(departments, eq(students.departmentId, departments.id))
        .innerJoin(programmes, eq(students.programmeId, programmes.id))
        .innerJoin(batches, eq(students.batchId, batches.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .where(eq(students.id, String(req.body.studentId)));
    }

    if (!stRow) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    // Enforce section-level scoping for Mentors and Faculty when checking another student's eligibility
    if (
      req.body?.studentId &&
      !hasAnyRole(ctx.roles, ['ADMIN', 'HOD']) &&
      !hasAnyRole(ctx.roles, ['STUDENT'])
    ) {
      const inMentorScope = (ctx.mentorAssignedSections ?? []).some(
        (s) => s.sectionId === stRow.sectionId
      );
      if (!inMentorScope) {
        res.status(403).json({
          error: 'Forbidden: You can only check OD eligibility for students in your assigned sections.',
        });
        return;
      }
    }

    const policyRow = await getOdPolicy(stRow.departmentId);
    const policy = toPolicyConfig(policyRow);
    const subjectAttendance = await computeStudentSubjectAttendanceForOd(stRow.id, stRow.departmentId);
    const evaluation = evaluateOdSubjectEligibility(subjectAttendance, policy);

    const mentorUserId = await resolveAssignedMentorUserId(stRow.batchId, stRow.sectionId);
    let assignedMentor: { fullName: string; email: string } | null = null;
    if (mentorUserId) {
      const [mFac] = await db
        .select({ fullName: faculty.fullName, email: faculty.institutionalEmail })
        .from(faculty)
        .where(eq(faculty.userId, mentorUserId));
      assignedMentor = mFac ?? null;
    }

    res.json({
      student: stRow,
      assignedMentor,
      policy: policyRow,
      eligibility: evaluation,
    });
  } catch (error) {
    console.error('OD eligibility check error:', error);
    res.status(500).json({ error: 'Failed to evaluate subject-wise OD attendance eligibility.' });
  }
});

// ---------------------------------------------------------------------------
// 2. OD Application CRUD, Submission & Cancellation (Student-Owned Identity)
// ---------------------------------------------------------------------------

const createOdSchema = z.object({
  odCategoryId: z.string().uuid().optional().nullable(),
  odTitle: z.string().min(4).max(160),
  eventName: z.string().min(3).max(160),
  organizer: z.string().min(2).max(160),
  organizerContact: z.string().max(120).optional().nullable(),
  eventDescription: z.string().max(1500).optional().nullable(),
  eventLocation: z.string().min(2).max(160),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().optional().nullable(),
  endTime: z.string().optional().nullable(),
  reason: z.string().min(10).max(1500),
  exceptionJustification: z.string().max(1500).optional().nullable(),
  affectedSubjects: z.array(z.string()).optional(),
  submitImmediately: z.boolean().default(true),
});

router.post('/applications', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const parsed = createOdSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid OD application payload.' });
      return;
    }

    const d = parsed.data;
    const ctx = req.authUser!;

    // Derive student identity exclusively from authenticated user (never trust client studentId)
    const [st] = await db.select().from(students).where(eq(students.userId, ctx.userId));
    if (!st) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const [sec] = await db.select().from(sections).where(eq(sections.id, st.sectionId));
    const policyRow = await getOdPolicy(st.departmentId);
    const policy = toPolicyConfig(policyRow);

    // Date & overlap validation
    const existingApps = await db
      .select({
        startDate: odApplications.startDate,
        endDate: odApplications.endDate,
        status: odApplications.workflowStatus,
      })
      .from(odApplications)
      .where(eq(odApplications.studentId, st.id));

    const dateCheck = validateOdDateRange({
      startDate: d.startDate,
      endDate: d.endDate,
      startTime: d.startTime,
      endTime: d.endTime,
      policy,
      existingRanges: existingApps,
    });

    if (!dateCheck.valid) {
      res.status(400).json({ error: dateCheck.errors[0], details: dateCheck.errors });
      return;
    }

    // Recompute live subject-wise attendance eligibility on server
    const subjectAttendance = await computeStudentSubjectAttendanceForOd(st.id, st.departmentId);
    const eligibility = evaluateOdSubjectEligibility(subjectAttendance, policy);

    if (d.submitImmediately && !eligibility.canSubmit) {
      res.status(400).json({ error: eligibility.explanation, eligibility });
      return;
    }

    if (
      d.submitImmediately &&
      eligibility.requiresExceptionRoute &&
      (!d.exceptionJustification || d.exceptionJustification.trim().length < 10)
    ) {
      res.status(400).json({
        error:
          'One or more subjects are below the attendance threshold. Please provide a clear mentor exception justification (at least 10 characters).',
        eligibility,
      });
      return;
    }

    const mentorUserId = await resolveAssignedMentorUserId(st.batchId, st.sectionId);
    const initialStatus: OdWorkflowStatus = d.submitImmediately
      ? getInitialSubmissionStatus(policy)
      : 'DRAFT';

    const currentRole =
      initialStatus === 'PENDING_MENTOR'
        ? 'MENTOR'
        : initialStatus === 'PENDING_HOD'
          ? 'HOD'
          : initialStatus === 'PENDING_FINAL_APPROVAL'
            ? policy.finalApproverRole
            : null;

    const [created] = await db
      .insert(odApplications)
      .values({
        studentId: st.id,
        departmentId: st.departmentId,
        batchId: st.batchId,
        sectionId: st.sectionId,
        semesterId: sec.semesterId,
        academicYear: '2025-2026',
        odCategoryId: d.odCategoryId ?? null,
        odTitle: d.odTitle.trim(),
        eventName: d.eventName.trim(),
        organizer: d.organizer.trim(),
        organizerContact: d.organizerContact?.trim() || null,
        eventDescription: d.eventDescription?.trim() || null,
        eventLocation: d.eventLocation.trim(),
        startDate: d.startDate,
        endDate: d.endDate,
        startTime: d.startTime || null,
        endTime: d.endTime || null,
        reason: d.reason.trim(),
        affectedSubjectsJson: d.affectedSubjects ?? eligibility.subjects.map((s) => s.subjectCode),
        eligibilityStatus: eligibility.eligibilityStatus,
        isExceptionRequest: eligibility.requiresExceptionRoute,
        exceptionJustification: d.exceptionJustification?.trim() || null,
        workflowStatus: initialStatus,
        assignedMentorUserId: mentorUserId,
        currentApproverRole: currentRole,
        reconciliationStatus: initialStatus === 'APPROVED' ? 'PENDING_RETRY' : 'NOT_APPLICABLE',
        submittedAt: d.submitImmediately ? new Date() : null,
      })
      .returning();

    // Freeze subject-wise attendance snapshot at submission time
    if (eligibility.subjects.length > 0) {
      await db.insert(odApplicationSubjects).values(
        eligibility.subjects.map((sub) => ({
          odApplicationId: created.id,
          subjectCode: sub.subjectCode,
          subjectName: sub.subjectName,
          attendancePercentage: sub.attendancePercentage,
          requiredPercentage: sub.requiredPercentage,
          eligibilityStatus: sub.eligibilityStatus,
          totalClasses: sub.totalClasses,
          attendedClasses: sub.attendedClasses,
        }))
      );
    }

    // Create configured approval steps
    const stepsToInsert: Array<typeof odApprovalSteps.$inferInsert> = [];
    let stepOrder = 1;
    if (policy.mentorReviewRequired) {
      stepsToInsert.push({
        odApplicationId: created.id,
        stepType: 'MENTOR',
        stepOrder: stepOrder++,
        assignedTo: mentorUserId,
        assignedRole: 'MENTOR',
        status: 'PENDING',
      });
    }
    if (policy.hodReviewRequired) {
      const [hodUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'hod.cse@studsrm.edu'));
      stepsToInsert.push({
        odApplicationId: created.id,
        stepType: 'HOD',
        stepOrder: stepOrder++,
        assignedTo: hodUser?.id ?? null,
        assignedRole: 'HOD',
        status: 'PENDING',
      });
    }
    if (policy.finalApprovalRequired && policy.finalApproverRole !== 'HOD') {
      const [adminUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'admin.cse@studsrm.edu'));
      stepsToInsert.push({
        odApplicationId: created.id,
        stepType: 'FINAL',
        stepOrder: stepOrder++,
        assignedTo: adminUser?.id ?? null,
        assignedRole: policy.finalApproverRole,
        status: 'PENDING',
      });
    }

    if (stepsToInsert.length > 0) {
      await db.insert(odApprovalSteps).values(stepsToInsert);
    }

    // Record immutable timeline event
    await db.insert(odApprovalHistory).values({
      odApplicationId: created.id,
      action: d.submitImmediately ? 'SUBMITTED' : 'CREATED_DRAFT',
      previousStatus: null,
      newStatus: initialStatus,
      remarks: eligibility.requiresExceptionRoute
        ? `Submitted via Mentor Exception Route (${eligibility.subjectsBelowThreshold.join(', ')})`
        : 'Submitted with verified subject-wise attendance eligibility.',
      isStudentVisible: true,
      performedBy: ctx.userId,
      performedByEmail: ctx.email,
      performedByRole: 'STUDENT',
    });

    if (d.submitImmediately && mentorUserId && initialStatus === 'PENDING_MENTOR') {
      await createOdApprovalNotification({
        recipientId: mentorUserId,
        applicationId: created.id,
        type: 'OD_SUBMITTED',
        title: `New OD Request from ${st.fullName}`,
        message: `${st.registerNumber} applied for "${created.odTitle}" (${created.startDate} to ${created.endDate}).${eligibility.requiresExceptionRoute ? ' [Attendance Exception Route]' : ''}`,
        linkPath: `/mentor/od/${created.id}`,
      });
    }

    res.status(201).json({ application: created, eligibility });
  } catch (error) {
    console.error('Create OD application error:', error);
    res.status(500).json({ error: 'Failed to create OD application.' });
  }
});

router.get('/applications/my', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const [st] = await db.select().from(students).where(eq(students.userId, req.authUser!.userId));
    if (!st) {
      res.json({ items: [] });
      return;
    }

    const items = await db
      .select({
        id: odApplications.id,
        odTitle: odApplications.odTitle,
        eventName: odApplications.eventName,
        organizer: odApplications.organizer,
        eventLocation: odApplications.eventLocation,
        startDate: odApplications.startDate,
        endDate: odApplications.endDate,
        startTime: odApplications.startTime,
        endTime: odApplications.endTime,
        eligibilityStatus: odApplications.eligibilityStatus,
        isExceptionRequest: odApplications.isExceptionRequest,
        workflowStatus: odApplications.workflowStatus,
        currentApproverRole: odApplications.currentApproverRole,
        reconciliationStatus: odApplications.reconciliationStatus,
        categoryName: odCategories.categoryName,
        submittedAt: odApplications.submittedAt,
        finalizedAt: odApplications.finalizedAt,
        createdAt: odApplications.createdAt,
      })
      .from(odApplications)
      .leftJoin(odCategories, eq(odApplications.odCategoryId, odCategories.id))
      .where(eq(odApplications.studentId, st.id))
      .orderBy(desc(odApplications.createdAt));

    res.json({ items });
  } catch (error) {
    console.error('My OD applications error:', error);
    res.status(500).json({ error: 'Failed to load your OD applications.' });
  }
});

router.get('/applications/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const appId = String(req.params.id);
    const [app] = await db
      .select({
        id: odApplications.id,
        studentId: odApplications.studentId,
        registerNumber: students.registerNumber,
        studentName: students.fullName,
        studentEmail: students.institutionalEmail,
        departmentId: odApplications.departmentId,
        departmentCode: departments.departmentCode,
        batchId: odApplications.batchId,
        batchName: batches.batchName,
        sectionId: odApplications.sectionId,
        sectionName: sections.sectionName,
        semesterId: odApplications.semesterId,
        semesterNumber: semesters.semesterNumber,
        academicYear: odApplications.academicYear,
        odCategoryId: odApplications.odCategoryId,
        categoryName: odCategories.categoryName,
        odTitle: odApplications.odTitle,
        eventName: odApplications.eventName,
        organizer: odApplications.organizer,
        organizerContact: odApplications.organizerContact,
        eventDescription: odApplications.eventDescription,
        eventLocation: odApplications.eventLocation,
        startDate: odApplications.startDate,
        endDate: odApplications.endDate,
        startTime: odApplications.startTime,
        endTime: odApplications.endTime,
        reason: odApplications.reason,
        affectedSubjectsJson: odApplications.affectedSubjectsJson,
        eligibilityStatus: odApplications.eligibilityStatus,
        isExceptionRequest: odApplications.isExceptionRequest,
        exceptionJustification: odApplications.exceptionJustification,
        workflowStatus: odApplications.workflowStatus,
        returnToStage: odApplications.returnToStage,
        assignedMentorUserId: odApplications.assignedMentorUserId,
        currentApproverRole: odApplications.currentApproverRole,
        reconciliationStatus: odApplications.reconciliationStatus,
        submittedAt: odApplications.submittedAt,
        finalizedAt: odApplications.finalizedAt,
        createdAt: odApplications.createdAt,
        updatedAt: odApplications.updatedAt,
      })
      .from(odApplications)
      .innerJoin(students, eq(odApplications.studentId, students.id))
      .innerJoin(departments, eq(odApplications.departmentId, departments.id))
      .innerJoin(batches, eq(odApplications.batchId, batches.id))
      .innerJoin(sections, eq(odApplications.sectionId, sections.id))
      .innerJoin(semesters, eq(odApplications.semesterId, semesters.id))
      .leftJoin(odCategories, eq(odApplications.odCategoryId, odCategories.id))
      .where(eq(odApplications.id, appId));

    if (!app) {
      res.status(404).json({ error: 'OD application not found.' });
      return;
    }

    if (!(await canAccessOdApplication(req, app))) {
      res.status(403).json({ error: 'Forbidden: You do not have permission to view this OD application.' });
      return;
    }

    const isStudent = hasAnyRole(req.authUser!.roles, ['STUDENT']) && !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD', 'MENTOR', 'FACULTY']);

    const [subjectsSnapshot, steps, history, attachments, attendanceLinks] = await Promise.all([
      db.select().from(odApplicationSubjects).where(eq(odApplicationSubjects.odApplicationId, appId)).orderBy(asc(odApplicationSubjects.subjectCode)),
      db.select().from(odApprovalSteps).where(eq(odApprovalSteps.odApplicationId, appId)).orderBy(asc(odApprovalSteps.stepOrder)),
      db.select().from(odApprovalHistory).where(eq(odApprovalHistory.odApplicationId, appId)).orderBy(asc(odApprovalHistory.performedAt)),
      db
        .select({
          id: odAttachments.id,
          documentCategory: odAttachments.documentCategory,
          fileName: odAttachments.fileName,
          mimeType: odAttachments.mimeType,
          fileSize: odAttachments.fileSize,
          uploadedAt: odAttachments.uploadedAt,
        })
        .from(odAttachments)
        .where(eq(odAttachments.odApplicationId, appId)),
      db.select().from(odAttendanceLinks).where(eq(odAttendanceLinks.odApplicationId, appId)),
    ]);

    // Filter internal-only reviewer notes from student responses
    const visibleSteps = isStudent
      ? steps.map((s) => ({ ...s, internalRemarks: null }))
      : steps;
    const visibleHistory = isStudent
      ? history.filter((h) => h.isStudentVisible)
      : history;

    res.json({
      application: app,
      subjectsSnapshot,
      steps: visibleSteps,
      history: visibleHistory,
      attachments,
      attendanceLinks,
    });
  } catch (error) {
    console.error('Get OD application detail error:', error);
    res.status(500).json({ error: 'Failed to load OD application details.' });
  }
});

router.post('/applications/:id/cancel', requireAuth, requireRoles('STUDENT', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const appId = String(req.params.id);
    const [app] = await db.select().from(odApplications).where(eq(odApplications.id, appId));
    if (!app) {
      res.status(404).json({ error: 'OD application not found.' });
      return;
    }

    if (!(await canAccessOdApplication(req, app))) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    if (!canTransitionOdWorkflow(app.workflowStatus as OdWorkflowStatus, 'CANCEL')) {
      res.status(409).json({ error: `Cannot cancel an OD application in ${app.workflowStatus} status.` });
      return;
    }

    const [updated] = await db
      .update(odApplications)
      .set({ workflowStatus: 'CANCELLED', currentApproverRole: null, updatedAt: new Date() })
      .where(eq(odApplications.id, appId))
      .returning();

    await db.insert(odApprovalHistory).values({
      odApplicationId: appId,
      action: 'CANCELLED',
      previousStatus: app.workflowStatus,
      newStatus: 'CANCELLED',
      remarks: String(req.body?.reason || 'Cancelled by student before final approval.'),
      isStudentVisible: true,
      performedBy: req.authUser!.userId,
      performedByEmail: req.authUser!.email,
      performedByRole: req.authUser!.primaryRole,
    });

    res.json({ application: updated });
  } catch (error) {
    console.error('Cancel OD error:', error);
    res.status(500).json({ error: 'Failed to cancel OD application.' });
  }
});

// ---------------------------------------------------------------------------
// 3. Private Supporting Documents (Signed Short-Lived Access Tokens)
// ---------------------------------------------------------------------------

router.post(
  '/applications/:id/documents',
  requireAuth,
  docUpload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      const appId = String(req.params.id);
      const [app] = await db.select().from(odApplications).where(eq(odApplications.id, appId));
      if (!app) {
        res.status(404).json({ error: 'OD application not found.' });
        return;
      }

      if (!(await canAccessOdApplication(req, app))) {
        res.status(403).json({ error: 'Forbidden: Cannot upload documents to this application.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Please attach a PDF, PNG, JPG, or WEBP supporting document.' });
        return;
      }

      const check = validatePrivateDocumentUpload(
        req.file.originalname,
        req.file.mimetype,
        req.file.size,
        DOC_MAX_MB
      );
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }

      const category = String(req.body?.documentCategory || 'EVENT_INVITATION').toUpperCase();
      const [created] = await db
        .insert(odAttachments)
        .values({
          odApplicationId: appId,
          documentCategory: category,
          fileName: check.safeFileName,
          storageReference: `private://od/${appId}/${Date.now()}_${check.safeFileName}`,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          contentBase64: req.file.buffer.toString('base64'),
          uploadedBy: req.authUser!.userId,
        })
        .returning({
          id: odAttachments.id,
          documentCategory: odAttachments.documentCategory,
          fileName: odAttachments.fileName,
          mimeType: odAttachments.mimeType,
          fileSize: odAttachments.fileSize,
          uploadedAt: odAttachments.uploadedAt,
        });

      res.status(201).json({ attachment: created });
    } catch (error) {
      console.error('Upload OD document error:', error);
      res.status(500).json({ error: 'Failed to upload supporting document.' });
    }
  }
);

router.get('/documents/:docId/signed-url', requireAuth, async (req: AuthRequest, res) => {
  try {
    const docId = String(req.params.docId);
    const [doc] = await db
      .select({
        id: odAttachments.id,
        odApplicationId: odAttachments.odApplicationId,
        fileName: odAttachments.fileName,
      })
      .from(odAttachments)
      .where(eq(odAttachments.id, docId));

    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const [app] = await db.select().from(odApplications).where(eq(odApplications.id, doc.odApplicationId));
    if (!app || !(await canAccessOdApplication(req, app))) {
      res.status(403).json({ error: 'Forbidden: Access to this private OD document is denied.' });
      return;
    }

    const token = createSignedDocumentToken(doc.id, req.authUser!.userId, getDocTokenSecret(), 300);
    res.json({
      downloadUrl: `/api/v1/od/documents/${doc.id}/download?token=${encodeURIComponent(token)}`,
      expiresInSeconds: 300,
      fileName: doc.fileName,
    });
  } catch (error) {
    console.error('Signed OD document URL error:', error);
    res.status(500).json({ error: 'Failed to issue temporary document link.' });
  }
});

router.get('/documents/:docId/download', async (req: AuthRequest, res) => {
  try {
    const docId = String(req.params.docId);
    const signedToken = String(req.query.token || '').trim();

    if (signedToken) {
      const check = verifySignedDocumentToken(signedToken, docId, getDocTokenSecret());
      if (!check.valid) {
        res.status(403).json({ error: check.error || 'Invalid or expired document link.' });
        return;
      }
    } else {
      // Fall back to standard JWT auth verification
      await new Promise<void>((resolve, reject) => {
        requireAuth(req, res, (err?: unknown) => {
          if (err) reject(err);
          else resolve();
        });
      });
      if (!req.authUser) return;
    }

    const [doc] = await db.select().from(odAttachments).where(eq(odAttachments.id, docId));
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    if (req.authUser) {
      const [app] = await db.select().from(odApplications).where(eq(odApplications.id, doc.odApplicationId));
      if (!app || !(await canAccessOdApplication(req, app))) {
        res.status(403).json({ error: 'Forbidden: Unauthorized document download.' });
        return;
      }
    }

    const buf = Buffer.from(doc.contentBase64, 'base64');
    const safeFilename = String(doc.fileName || 'document')
      .replace(/["\\\r\n;]/g, '_')
      .slice(0, 120);
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (error) {
    console.error('Download OD document error:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to retrieve private document.' });
    }
  }
});

// ---------------------------------------------------------------------------
// 4. Multi-Stage Approval Queue & Actions (Mentor -> HOD -> Final Approval)
// ---------------------------------------------------------------------------

router.get(
  '/approvals/pending',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rows = await db
        .select({
          id: odApplications.id,
          studentId: odApplications.studentId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          batchName: batches.batchName,
          sectionId: odApplications.sectionId,
          sectionName: sections.sectionName,
          odTitle: odApplications.odTitle,
          eventName: odApplications.eventName,
          organizer: odApplications.organizer,
          eventLocation: odApplications.eventLocation,
          startDate: odApplications.startDate,
          endDate: odApplications.endDate,
          eligibilityStatus: odApplications.eligibilityStatus,
          isExceptionRequest: odApplications.isExceptionRequest,
          exceptionJustification: odApplications.exceptionJustification,
          workflowStatus: odApplications.workflowStatus,
          assignedMentorUserId: odApplications.assignedMentorUserId,
          currentApproverRole: odApplications.currentApproverRole,
          categoryName: odCategories.categoryName,
          submittedAt: odApplications.submittedAt,
        })
        .from(odApplications)
        .innerJoin(students, eq(odApplications.studentId, students.id))
        .innerJoin(batches, eq(odApplications.batchId, batches.id))
        .innerJoin(sections, eq(odApplications.sectionId, sections.id))
        .leftJoin(odCategories, eq(odApplications.odCategoryId, odCategories.id))
        .where(
          inArray(odApplications.workflowStatus, [
            'PENDING_MENTOR',
            'PENDING_HOD',
            'PENDING_FINAL_APPROVAL',
          ])
        )
        .orderBy(desc(odApplications.submittedAt));

      const filtered = rows.filter((r) => {
        if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
        if (hasAnyRole(ctx.roles, ['HOD'])) {
          return r.workflowStatus === 'PENDING_HOD' || r.workflowStatus === 'PENDING_FINAL_APPROVAL';
        }
        if (hasAnyRole(ctx.roles, ['MENTOR'])) {
          const isMine =
            r.assignedMentorUserId === ctx.userId ||
            (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === r.sectionId);
          return r.workflowStatus === 'PENDING_MENTOR' && isMine;
        }
        return false;
      });

      res.json({ items: filtered });
    } catch (error) {
      console.error('Pending OD approvals error:', error);
      res.status(500).json({ error: 'Failed to load pending OD approvals.' });
    }
  }
);

router.post(
  '/approvals/:applicationId/approve',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const appId = String(req.params.applicationId);
      const remarks = String(req.body?.remarks || '').trim();
      const internalRemarks = String(req.body?.internalRemarks || '').trim();
      const ctx = req.authUser!;

      const [app] = await db.select().from(odApplications).where(eq(odApplications.id, appId));
      if (!app) {
        res.status(404).json({ error: 'OD application not found.' });
        return;
      }

      const policyRow = await getOdPolicy(app.departmentId);
      const policy = toPolicyConfig(policyRow);

      // Determine authorized actor stage based on current workflow status and caller role
      let actorStage: 'MENTOR' | 'HOD' | 'FINAL' | null = null;
      if (app.workflowStatus === 'PENDING_MENTOR') {
        const isAssignedMentor =
          hasAnyRole(ctx.roles, ['ADMIN']) ||
          (hasAnyRole(ctx.roles, ['MENTOR']) &&
            (app.assignedMentorUserId === ctx.userId ||
              (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === app.sectionId)));
        if (isAssignedMentor) actorStage = 'MENTOR';
      } else if (app.workflowStatus === 'PENDING_HOD') {
        if (hasAnyRole(ctx.roles, ['HOD', 'ADMIN'])) actorStage = 'HOD';
      } else if (app.workflowStatus === 'PENDING_FINAL_APPROVAL') {
        if (
          hasAnyRole(ctx.roles, ['ADMIN']) ||
          (policy.finalApproverRole === 'HOD' && hasAnyRole(ctx.roles, ['HOD']))
        ) {
          actorStage = 'FINAL';
        }
      }

      if (!actorStage) {
        res.status(403).json({
          error: `You are not authorized to approve this application while it is in ${app.workflowStatus} stage.`,
        });
        return;
      }

      // Mandatory justification remark when mentor approves an exception request
      if (actorStage === 'MENTOR' && app.isExceptionRequest && remarks.length < 5) {
        res.status(400).json({
          error: 'Mentor approval of an attendance-exception OD requires written justification remarks (min 5 characters).',
        });
        return;
      }

      const transition = getNextStatusOnApproval(
        app.workflowStatus as OdWorkflowStatus,
        actorStage,
        policy
      );
      if (!transition.ok || !transition.nextStatus) {
        res.status(409).json({ error: transition.error });
        return;
      }

      const nextStatus = transition.nextStatus;
      const nextRole =
        nextStatus === 'PENDING_HOD'
          ? 'HOD'
          : nextStatus === 'PENDING_FINAL_APPROVAL'
            ? policy.finalApproverRole
            : null;

      await db
        .update(odApprovalSteps)
        .set({
          status: 'APPROVED',
          remarks: remarks || `Approved by ${actorStage}`,
          internalRemarks: internalRemarks || null,
          decidedBy: ctx.userId,
          decisionAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(odApprovalSteps.odApplicationId, appId),
            eq(odApprovalSteps.stepType, actorStage)
          )
        );

      const [updated] = await db
        .update(odApplications)
        .set({
          workflowStatus: nextStatus,
          currentApproverRole: nextRole,
          finalizedAt: nextStatus === 'APPROVED' ? new Date() : null,
          reconciliationStatus: nextStatus === 'APPROVED' ? 'PENDING_RETRY' : app.reconciliationStatus,
          updatedAt: new Date(),
        })
        .where(eq(odApplications.id, appId))
        .returning();

      await db.insert(odApprovalHistory).values({
        odApplicationId: appId,
        action: `${actorStage}_APPROVED`,
        previousStatus: app.workflowStatus,
        newStatus: nextStatus,
        remarks: remarks || `Approved at ${actorStage} stage.`,
        isStudentVisible: true,
        performedBy: ctx.userId,
        performedByEmail: ctx.email,
        performedByRole: ctx.primaryRole,
      });

      let reconciliation = null;
      if (nextStatus === 'APPROVED') {
        reconciliation = await reconcileApprovedOdAttendance(appId, {
          userId: ctx.userId,
          email: ctx.email,
          role: ctx.primaryRole,
        });
      }

      // Notify student & next approver
      const [st] = await db.select({ userId: students.userId, fullName: students.fullName }).from(students).where(eq(students.id, app.studentId));
      if (st?.userId) {
        await createOdApprovalNotification({
          recipientId: st.userId,
          applicationId: appId,
          type: nextStatus === 'APPROVED' ? 'OD_FINAL_APPROVED' : 'OD_STAGE_APPROVED',
          title: nextStatus === 'APPROVED' ? `OD Approved — ${app.odTitle}` : `OD Forwarded — ${app.odTitle}`,
          message:
            nextStatus === 'APPROVED'
              ? `Your OD application (${app.startDate} to ${app.endDate}) has received final approval.`
              : `${actorStage} approved your OD request. Current stage: ${nextStatus.replace(/_/g, ' ')}.`,
          linkPath: `/student/od/${appId}`,
        });
      }

      if (nextStatus === 'PENDING_HOD') {
        const [hodUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'hod.cse@studsrm.edu'));
        if (hodUser) {
          await createOdApprovalNotification({
            recipientId: hodUser.id,
            applicationId: appId,
            type: 'OD_PENDING_HOD',
            title: `OD Awaiting HOD Approval — ${st?.fullName || 'Student'}`,
            message: `Mentor approved "${app.odTitle}" (${app.startDate} to ${app.endDate}).`,
            linkPath: `/hod/od/${appId}`,
          });
        }
      }

      res.json({ application: updated, reconciliation });
    } catch (error) {
      console.error('Approve OD error:', error);
      res.status(500).json({ error: 'Failed to approve OD application.' });
    }
  }
);

router.post(
  '/approvals/:applicationId/reject',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const appId = String(req.params.applicationId);
      const remarks = String(req.body?.remarks || '').trim();
      if (remarks.length < 5) {
        res.status(400).json({ error: 'A rejection reason (minimum 5 characters) is mandatory.' });
        return;
      }

      const [app] = await db.select().from(odApplications).where(eq(odApplications.id, appId));
      if (!app) {
        res.status(404).json({ error: 'OD application not found.' });
        return;
      }

      if (!canTransitionOdWorkflow(app.workflowStatus as OdWorkflowStatus, 'REJECT')) {
        res.status(409).json({ error: `Application in ${app.workflowStatus} cannot be rejected.` });
        return;
      }

      const ctx = req.authUser!;
      const stepType =
        app.workflowStatus === 'PENDING_MENTOR'
          ? 'MENTOR'
          : app.workflowStatus === 'PENDING_HOD'
            ? 'HOD'
            : 'FINAL';

      await db
        .update(odApprovalSteps)
        .set({
          status: 'REJECTED',
          remarks,
          decidedBy: ctx.userId,
          decisionAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(odApprovalSteps.odApplicationId, appId),
            eq(odApprovalSteps.stepType, stepType)
          )
        );

      const [updated] = await db
        .update(odApplications)
        .set({
          workflowStatus: 'REJECTED',
          currentApproverRole: null,
          finalizedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(odApplications.id, appId))
        .returning();

      await db.insert(odApprovalHistory).values({
        odApplicationId: appId,
        action: `${stepType}_REJECTED`,
        previousStatus: app.workflowStatus,
        newStatus: 'REJECTED',
        remarks,
        isStudentVisible: true,
        performedBy: ctx.userId,
        performedByEmail: ctx.email,
        performedByRole: ctx.primaryRole,
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, app.studentId));
      if (st?.userId) {
        await createOdApprovalNotification({
          recipientId: st.userId,
          applicationId: appId,
          type: 'OD_REJECTED',
          title: `OD Application Rejected — ${app.odTitle}`,
          message: `Rejected at ${stepType} stage. Reason: ${remarks}`,
          linkPath: `/student/od/${appId}`,
        });
      }

      res.json({ application: updated });
    } catch (error) {
      console.error('Reject OD error:', error);
      res.status(500).json({ error: 'Failed to reject OD application.' });
    }
  }
);

router.post(
  '/approvals/:applicationId/request-information',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const appId = String(req.params.applicationId);
      const remarks = String(req.body?.remarks || '').trim();
      if (remarks.length < 5) {
        res.status(400).json({ error: 'Please specify what clarification or document is required.' });
        return;
      }

      const [app] = await db.select().from(odApplications).where(eq(odApplications.id, appId));
      if (!app) {
        res.status(404).json({ error: 'OD application not found.' });
        return;
      }

      if (!canTransitionOdWorkflow(app.workflowStatus as OdWorkflowStatus, 'REQUEST_INFO')) {
        res.status(409).json({ error: `Cannot request clarification while status is ${app.workflowStatus}.` });
        return;
      }

      const ctx = req.authUser!;
      const [updated] = await db
        .update(odApplications)
        .set({
          workflowStatus: 'NEEDS_INFORMATION',
          returnToStage: app.workflowStatus,
          updatedAt: new Date(),
        })
        .where(eq(odApplications.id, appId))
        .returning();

      await db.insert(odApprovalHistory).values({
        odApplicationId: appId,
        action: 'REQUESTED_INFORMATION',
        previousStatus: app.workflowStatus,
        newStatus: 'NEEDS_INFORMATION',
        remarks,
        isStudentVisible: true,
        performedBy: ctx.userId,
        performedByEmail: ctx.email,
        performedByRole: ctx.primaryRole,
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, app.studentId));
      if (st?.userId) {
        await createOdApprovalNotification({
          recipientId: st.userId,
          applicationId: appId,
          type: 'OD_NEEDS_INFORMATION',
          title: `Clarification Requested — ${app.odTitle}`,
          message: remarks,
          linkPath: `/student/od/${appId}`,
        });
      }

      res.json({ application: updated });
    } catch (error) {
      console.error('Request info OD error:', error);
      res.status(500).json({ error: 'Failed to request clarification.' });
    }
  }
);

router.post(
  '/approvals/:applicationId/respond',
  requireAuth,
  requireRoles('STUDENT'),
  async (req: AuthRequest, res) => {
    try {
      const appId = String(req.params.applicationId);
      const responseText = String(req.body?.response || '').trim();
      if (responseText.length < 5) {
        res.status(400).json({ error: 'Please provide your clarification response (min 5 characters).' });
        return;
      }

      const [app] = await db.select().from(odApplications).where(eq(odApplications.id, appId));
      if (!app || !(await canAccessOdApplication(req, app))) {
        res.status(404).json({ error: 'OD application not found.' });
        return;
      }

      if (!canTransitionOdWorkflow(app.workflowStatus as OdWorkflowStatus, 'RESPOND')) {
        res.status(409).json({ error: 'Application is not awaiting student clarification.' });
        return;
      }

      const resumeStage = app.returnToStage || 'PENDING_MENTOR';
      const [updated] = await db
        .update(odApplications)
        .set({
          workflowStatus: resumeStage,
          returnToStage: null,
          updatedAt: new Date(),
        })
        .where(eq(odApplications.id, appId))
        .returning();

      await db.insert(odApprovalHistory).values({
        odApplicationId: appId,
        action: 'STUDENT_RESPONDED',
        previousStatus: 'NEEDS_INFORMATION',
        newStatus: resumeStage,
        remarks: responseText,
        isStudentVisible: true,
        performedBy: req.authUser!.userId,
        performedByEmail: req.authUser!.email,
        performedByRole: 'STUDENT',
      });

      res.json({ application: updated });
    } catch (error) {
      console.error('Respond OD error:', error);
      res.status(500).json({ error: 'Failed to submit clarification response.' });
    }
  }
);

router.post(
  '/applications/:id/reconcile',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const result = await reconcileApprovedOdAttendance(String(req.params.id), {
        userId: req.authUser!.userId,
        email: req.authUser!.email,
        role: req.authUser!.primaryRole,
      });
      res.json(result);
    } catch (error) {
      console.error('Retry reconciliation error:', error);
      res.status(500).json({ error: 'Failed to reconcile OD attendance.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. Role Dashboards & Faculty Approved OD Calendar
// ---------------------------------------------------------------------------

router.get('/student/overview', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const [st] = await db.select().from(students).where(eq(students.userId, req.authUser!.userId));
    if (!st) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const policyRow = await getOdPolicy(st.departmentId);
    const subjectAttendance = await computeStudentSubjectAttendanceForOd(st.id, st.departmentId);
    const eligibility = evaluateOdSubjectEligibility(subjectAttendance, toPolicyConfig(policyRow));

    const apps = await db
      .select()
      .from(odApplications)
      .where(eq(odApplications.studentId, st.id))
      .orderBy(desc(odApplications.createdAt));

    res.json({
      metrics: {
        totalApplications: apps.length,
        approvedCount: apps.filter((a) => a.workflowStatus === 'APPROVED').length,
        pendingCount: apps.filter((a) =>
          ['PENDING_MENTOR', 'PENDING_HOD', 'PENDING_FINAL_APPROVAL', 'NEEDS_INFORMATION'].includes(a.workflowStatus)
        ).length,
        rejectedCount: apps.filter((a) => a.workflowStatus === 'REJECTED').length,
      },
      eligibility,
      policy: policyRow,
      recentApplications: apps.slice(0, 8),
    });
  } catch (error) {
    console.error('Student OD overview error:', error);
    res.status(500).json({ error: 'Failed to load student OD overview.' });
  }
});

router.get(
  '/staff/overview',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rows = await db
        .select({
          id: odApplications.id,
          studentId: odApplications.studentId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          batchName: batches.batchName,
          sectionId: odApplications.sectionId,
          sectionName: sections.sectionName,
          odTitle: odApplications.odTitle,
          eventName: odApplications.eventName,
          organizer: odApplications.organizer,
          eventLocation: odApplications.eventLocation,
          startDate: odApplications.startDate,
          endDate: odApplications.endDate,
          eligibilityStatus: odApplications.eligibilityStatus,
          isExceptionRequest: odApplications.isExceptionRequest,
          workflowStatus: odApplications.workflowStatus,
          assignedMentorUserId: odApplications.assignedMentorUserId,
          currentApproverRole: odApplications.currentApproverRole,
          reconciliationStatus: odApplications.reconciliationStatus,
          categoryName: odCategories.categoryName,
          submittedAt: odApplications.submittedAt,
          finalizedAt: odApplications.finalizedAt,
        })
        .from(odApplications)
        .innerJoin(students, eq(odApplications.studentId, students.id))
        .innerJoin(batches, eq(odApplications.batchId, batches.id))
        .innerJoin(sections, eq(odApplications.sectionId, sections.id))
        .leftJoin(odCategories, eq(odApplications.odCategoryId, odCategories.id))
        .orderBy(desc(odApplications.createdAt));

      const scoped = rows.filter((r) => {
        if (hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])) return true;
        if (hasAnyRole(ctx.roles, ['MENTOR'])) {
          return (
            r.assignedMentorUserId === ctx.userId ||
            (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === r.sectionId)
          );
        }
        return (ctx.facultyAssignedSections ?? []).some((s) => s.sectionId === r.sectionId);
      });

      const approved = scoped.filter((r) => r.workflowStatus === 'APPROVED');
      const pendingMentor = scoped.filter((r) => r.workflowStatus === 'PENDING_MENTOR');
      const pendingHod = scoped.filter((r) => r.workflowStatus === 'PENDING_HOD');
      const pendingFinal = scoped.filter((r) => r.workflowStatus === 'PENDING_FINAL_APPROVAL');

      res.json({
        metrics: {
          totalApplications: scoped.length,
          approvedCount: approved.length,
          pendingMentorCount: pendingMentor.length,
          pendingHodCount: pendingHod.length,
          pendingFinalCount: pendingFinal.length,
          exceptionRequestsCount: scoped.filter((r) => r.isExceptionRequest).length,
          rejectedCount: scoped.filter((r) => r.workflowStatus === 'REJECTED').length,
        },
        applications: scoped,
        approvedCalendar: approved,
      });
    } catch (error) {
      console.error('Staff OD overview error:', error);
      res.status(500).json({ error: 'Failed to load OD overview.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 6. Policies, Categories, Exports & Audit Trail
// ---------------------------------------------------------------------------

router.get('/policies', requireAuth, async (req: AuthRequest, res) => {
  try {
    const policy = await getOdPolicy(req.authUser?.departmentId);
    res.json({ policy });
  } catch (error) {
    console.error('Get OD policy error:', error);
    res.status(500).json({ error: 'Failed to load OD policy.' });
  }
});

router.put('/policies', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const existing = await getOdPolicy(req.authUser?.departmentId);
    const updates: Record<string, unknown> = {
      updatedBy: req.authUser!.userId,
      updatedAt: new Date(),
      policyVersion: existing.policyVersion + 1,
    };

    const numFields = ['minimumAttendancePercentage', 'maxApplicationDays', 'advanceNoticeDays', 'approvalReminderHours'] as const;
    for (const f of numFields) {
      if (req.body[f] !== undefined) updates[f] = Number(req.body[f]);
    }
    const boolFields = [
      'mentorReviewRequired',
      'hodReviewRequired',
      'finalApprovalRequired',
      'exceptionWorkflowEnabled',
      'allowPastDateRequests',
      'partialDayEnabled',
      'allowOverlappingApplications',
      'requireSupportingDocument',
    ] as const;
    for (const f of boolFields) {
      if (req.body[f] !== undefined) updates[f] = Boolean(req.body[f]);
    }
    if (req.body.finalApproverRole === 'HOD' || req.body.finalApproverRole === 'ADMIN') {
      updates.finalApproverRole = req.body.finalApproverRole;
    }
    if (
      ['DO_NOT_MODIFY', 'RECORD_OD_STATUS', 'COUNT_AS_PRESENT_IF_ABSENT'].includes(
        String(req.body.odAttendancePolicy)
      )
    ) {
      updates.odAttendancePolicy = String(req.body.odAttendancePolicy);
    }

    let updated;
    if (existing.id) {
      [updated] = await db.update(odPolicies).set(updates).where(eq(odPolicies.id, existing.id)).returning();
    } else {
      const [dept] = await db.select().from(departments).limit(1);
      [updated] = await db.insert(odPolicies).values({ departmentId: dept.id, ...updates }).returning();
    }

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'OD_POLICY_UPDATED',
      entityType: 'OD_POLICY',
      entityId: updated.id,
      newValues: updated as unknown as Record<string, unknown>,
      reason: String(req.body.reason || 'Updated department OD workflow and attendance policy'),
      ipAddress: getClientIp(req),
    });

    res.json({ policy: updated });
  } catch (error) {
    console.error('Update OD policy error:', error);
    res.status(500).json({ error: 'Failed to update OD policy.' });
  }
});

router.get('/categories', requireAuth, async (_req, res) => {
  try {
    const items = await db.select().from(odCategories).orderBy(asc(odCategories.categoryName));
    res.json({ items });
  } catch (error) {
    console.error('OD categories error:', error);
    res.status(500).json({ error: 'Failed to load OD categories.' });
  }
});

router.post('/categories', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const categoryName = String(req.body?.categoryName || '').trim();
    const categoryCode = String(req.body?.categoryCode || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (categoryName.length < 2 || categoryCode.length < 2) {
      res.status(400).json({ error: 'Category name and code are required.' });
      return;
    }
    const [created] = await db
      .insert(odCategories)
      .values({
        categoryName,
        categoryCode,
        description: String(req.body?.description || '').trim() || null,
        requiresDocument: Boolean(req.body?.requiresDocument),
        isActive: true,
      })
      .returning();
    res.status(201).json({ category: created });
  } catch (error) {
    console.error('Create OD category error:', error);
    res.status(500).json({ error: 'Failed to create OD category.' });
  }
});

router.put('/categories/:id', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (req.body.categoryName !== undefined) updates.categoryName = String(req.body.categoryName).trim();
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.requiresDocument !== undefined) updates.requiresDocument = Boolean(req.body.requiresDocument);
    if (req.body.isActive !== undefined) updates.isActive = Boolean(req.body.isActive);
    const [updated] = await db.update(odCategories).set(updates).where(eq(odCategories.id, id)).returning();
    res.json({ category: updated });
  } catch (error) {
    console.error('Update OD category error:', error);
    res.status(500).json({ error: 'Failed to update OD category.' });
  }
});

router.get('/reports', requireAuth, requireRoles('MENTOR', 'HOD', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const format = String(req.query.format || 'json').toLowerCase();
    const allRows = await db
      .select({
        id: odApplications.id,
        sectionId: odApplications.sectionId,
        assignedMentorUserId: odApplications.assignedMentorUserId,
        registerNumber: students.registerNumber,
        studentName: students.fullName,
        batchName: batches.batchName,
        sectionName: sections.sectionName,
        categoryName: odCategories.categoryName,
        odTitle: odApplications.odTitle,
        eventName: odApplications.eventName,
        organizer: odApplications.organizer,
        startDate: odApplications.startDate,
        endDate: odApplications.endDate,
        eligibilityStatus: odApplications.eligibilityStatus,
        isExceptionRequest: odApplications.isExceptionRequest,
        workflowStatus: odApplications.workflowStatus,
        reconciliationStatus: odApplications.reconciliationStatus,
        submittedAt: odApplications.submittedAt,
      })
      .from(odApplications)
      .innerJoin(students, eq(odApplications.studentId, students.id))
      .innerJoin(batches, eq(odApplications.batchId, batches.id))
      .innerJoin(sections, eq(odApplications.sectionId, sections.id))
      .leftJoin(odCategories, eq(odApplications.odCategoryId, odCategories.id))
      .orderBy(desc(odApplications.createdAt));

    const ctx = req.authUser!;
    const rows = hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])
      ? allRows
      : allRows.filter(
          (r) =>
            r.assignedMentorUserId === ctx.userId ||
            (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === r.sectionId)
        );

    if (format === 'json') {
      res.json({ items: rows });
      return;
    }

    const safeRows = rows.map((r) => ({
      Register_Number: sanitizeSpreadsheetCell(r.registerNumber),
      Student_Name: sanitizeSpreadsheetCell(r.studentName),
      Batch: sanitizeSpreadsheetCell(r.batchName),
      Section: sanitizeSpreadsheetCell(r.sectionName),
      Category: sanitizeSpreadsheetCell(r.categoryName || 'General'),
      OD_Title: sanitizeSpreadsheetCell(r.odTitle),
      Event_Name: sanitizeSpreadsheetCell(r.eventName),
      Organizer: sanitizeSpreadsheetCell(r.organizer),
      Start_Date: r.startDate,
      End_Date: r.endDate,
      Eligibility_Status: sanitizeSpreadsheetCell(r.eligibilityStatus),
      Exception_Route: r.isExceptionRequest ? 'YES' : 'NO',
      Workflow_Status: sanitizeSpreadsheetCell(r.workflowStatus),
      Attendance_Reconciliation: sanitizeSpreadsheetCell(r.reconciliationStatus),
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, 'ODApplications');

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="studsrm-od-report.csv"');
      res.send(XLSX.utils.sheet_to_csv(ws));
      return;
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="studsrm-od-report.xlsx"');
    res.send(buf);
  } catch (error) {
    console.error('OD report error:', error);
    res.status(500).json({ error: 'Failed to generate OD report.' });
  }
});

router.get('/audit-logs', requireAuth, requireRoles('HOD', 'ADMIN'), async (_req, res) => {
  try {
    const items = await db
      .select({
        id: odApprovalHistory.id,
        odApplicationId: odApprovalHistory.odApplicationId,
        odTitle: odApplications.odTitle,
        action: odApprovalHistory.action,
        previousStatus: odApprovalHistory.previousStatus,
        newStatus: odApprovalHistory.newStatus,
        remarks: odApprovalHistory.remarks,
        performedByEmail: odApprovalHistory.performedByEmail,
        performedByRole: odApprovalHistory.performedByRole,
        performedAt: odApprovalHistory.performedAt,
      })
      .from(odApprovalHistory)
      .innerJoin(odApplications, eq(odApprovalHistory.odApplicationId, odApplications.id))
      .orderBy(desc(odApprovalHistory.performedAt))
      .limit(120);

    res.json({ items });
  } catch (error) {
    console.error('OD audit logs error:', error);
    res.status(500).json({ error: 'Failed to load OD approval audit logs.' });
  }
});

export default router;
