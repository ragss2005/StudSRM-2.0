import crypto from 'crypto';
import { Router } from 'express';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import QRCode from 'qrcode';
import { db } from '../../db/index.ts';
import {
  attendanceAuditLogs,
  attendanceCorrectionRequests,
  attendanceEnrollmentSnapshots,
  attendancePolicies,
  attendanceQrTokens,
  attendanceRecords,
  attendanceScanEvents,
  batches,
  classSessions,
  departments,
  faculty,
  facultyAssignments,
  mentorAssignments,
  programmes,
  sections,
  semesters,
  students,
  users,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { createNotification, writeAuditLog } from '../audit.ts';
import { emitSessionEvent, subscribeToSession } from '../attendanceRealtime.ts';
import { hasAnyRole } from '../../utils/rbac.ts';
import {
  calculateAttendanceSummary,
  calculateHaversineDistanceMeters,
  canTransitionSessionStatus,
  createSignedQrPayload,
  DEFAULT_ATTENDANCE_POLICY,
  verifySignedQrPayload,
  type AttendancePolicyConfig,
  type AttendanceStatus,
  type ExcusedAttendancePolicy,
  type OdAttendancePolicy,
  type SessionStatus,
} from '../../utils/attendanceEngine.ts';

const router = Router();

// Server-only QR HMAC signing secret (ephemeral CSPRNG fallback in dev if QR_TOKEN_SECRET unset)
const EPHEMERAL_QR_SECRET = crypto.randomBytes(32).toString('hex');
function getQrSigningSecret(): string {
  return (process.env.QR_TOKEN_SECRET && process.env.QR_TOKEN_SECRET.length >= 16)
    ? process.env.QR_TOKEN_SECRET
    : (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16)
      ? `qr:${process.env.JWT_SECRET}`
      : EPHEMERAL_QR_SECRET;
}

async function getDepartmentPolicy(departmentId?: string | null) {
  let row;
  if (departmentId) {
    [row] = await db
      .select()
      .from(attendancePolicies)
      .where(eq(attendancePolicies.departmentId, departmentId));
  }
  if (!row) {
    [row] = await db.select().from(attendancePolicies).limit(1);
  }
  if (!row) {
    return {
      id: null,
      departmentId: departmentId || null,
      minimumAttendancePercentage: DEFAULT_ATTENDANCE_POLICY.minimumAttendancePercentage,
      warningThresholdPercentage: DEFAULT_ATTENDANCE_POLICY.warningThresholdPercentage,
      qrRotationSeconds: DEFAULT_ATTENDANCE_POLICY.qrRotationSeconds,
      qrTokenValiditySeconds: DEFAULT_ATTENDANCE_POLICY.qrTokenValiditySeconds,
      defaultAttendanceWindowMinutes: DEFAULT_ATTENDANCE_POLICY.defaultAttendanceWindowMinutes,
      lateAttendanceEnabled: DEFAULT_ATTENDANCE_POLICY.lateAttendanceEnabled,
      lateThresholdMinutes: DEFAULT_ATTENDANCE_POLICY.lateThresholdMinutes,
      mentorCorrectionEnabled: true,
      studentCorrectionRequestEnabled: true,
      geofencingEnabled: false,
      geofenceLatitude: null as string | null,
      geofenceLongitude: null as string | null,
      geofenceRadiusMeters: 150,
      odAttendancePolicy: DEFAULT_ATTENDANCE_POLICY.odAttendancePolicy as OdAttendancePolicy,
      excusedAttendancePolicy: DEFAULT_ATTENDANCE_POLICY.excusedAttendancePolicy as ExcusedAttendancePolicy,
    };
  }
  return {
    ...row,
    odAttendancePolicy: row.odAttendancePolicy as OdAttendancePolicy,
    excusedAttendancePolicy: row.excusedAttendancePolicy as ExcusedAttendancePolicy,
  };
}

function toPolicyConfig(p: Awaited<ReturnType<typeof getDepartmentPolicy>>): AttendancePolicyConfig {
  return {
    minimumAttendancePercentage: p.minimumAttendancePercentage,
    warningThresholdPercentage: p.warningThresholdPercentage,
    qrRotationSeconds: p.qrRotationSeconds,
    qrTokenValiditySeconds: p.qrTokenValiditySeconds,
    defaultAttendanceWindowMinutes: p.defaultAttendanceWindowMinutes,
    lateAttendanceEnabled: p.lateAttendanceEnabled,
    lateThresholdMinutes: p.lateThresholdMinutes,
    odAttendancePolicy: p.odAttendancePolicy,
    excusedAttendancePolicy: p.excusedAttendancePolicy,
  };
}

/**
 * Checks whether the current user is allowed to manage (start/close/QR/manual-mark) a session.
 */
function canManageSession(req: AuthRequest, session: typeof classSessions.$inferSelect): boolean {
  const ctx = req.authUser!;
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (ctx.facultyId && session.facultyId === ctx.facultyId) return true;
  return false;
}

/**
 * Checks whether the current user is allowed to view a session's attendance roster.
 */
function canViewSession(req: AuthRequest, session: typeof classSessions.$inferSelect): boolean {
  const ctx = req.authUser!;
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (hasAnyRole(ctx.roles, ['HOD']) && ctx.departmentId === session.departmentId) return true;
  if (ctx.facultyId && session.facultyId === ctx.facultyId) return true;
  if (
    hasAnyRole(ctx.roles, ['MENTOR']) &&
    (ctx.mentorAssignedSections ?? []).some(
      (a) => a.batchId === session.batchId && a.sectionId === session.sectionId
    )
  ) {
    return true;
  }
  return false;
}

async function computeSessionCounts(sessionId: string) {
  const enrolled = await db
    .select({ studentId: attendanceEnrollmentSnapshots.studentId })
    .from(attendanceEnrollmentSnapshots)
    .where(eq(attendanceEnrollmentSnapshots.sessionId, sessionId));

  const recs = await db
    .select({ status: attendanceRecords.status })
    .from(attendanceRecords)
    .where(eq(attendanceRecords.sessionId, sessionId));

  const totalEnrolled = enrolled.length;
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let odCount = 0;
  let excusedCount = 0;

  for (const r of recs) {
    if (r.status === 'PRESENT') presentCount += 1;
    else if (r.status === 'LATE') lateCount += 1;
    else if (r.status === 'ABSENT') absentCount += 1;
    else if (r.status === 'OD') odCount += 1;
    else if (r.status === 'EXCUSED') excusedCount += 1;
  }

  const markedCount = recs.length;
  const unmarkedCount = Math.max(0, totalEnrolled - markedCount);
  const attendedCount = presentCount + lateCount + odCount;
  const percentage =
    totalEnrolled > 0 ? Math.round((attendedCount / totalEnrolled) * 1000) / 10 : 0;

  return {
    totalEnrolled,
    presentCount,
    lateCount,
    absentCount,
    odCount,
    excusedCount,
    unmarkedCount,
    attendedCount,
    percentage,
  };
}

async function issueQrTokenForSession(session: typeof classSessions.$inferSelect) {
  const policy = await getDepartmentPolicy(session.departmentId);
  const nowMs = Date.now();
  const tokenId = `qr_${crypto.randomBytes(8).toString('hex')}`;
  const { qrPayload, payload, tokenHash } = createSignedQrPayload(
    {
      sessionId: session.id,
      tokenId,
      issuedAtMs: nowMs,
      validitySeconds: policy.qrTokenValiditySeconds,
    },
    getQrSigningSecret()
  );

  await db.insert(attendanceQrTokens).values({
    sessionId: session.id,
    tokenId,
    tokenHash,
    issuedAt: new Date(payload.iat),
    expiresAt: new Date(payload.exp),
  });

  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#0f172a', light: '#ffffff' },
  });

  emitSessionEvent(session.id, 'QR_REFRESHED', {
    tokenId,
    issuedAt: new Date(payload.iat).toISOString(),
    expiresAt: new Date(payload.exp).toISOString(),
    rotationSeconds: policy.qrRotationSeconds,
  });

  return {
    tokenId,
    qrPayload,
    qrDataUrl,
    issuedAt: new Date(payload.iat).toISOString(),
    expiresAt: new Date(payload.exp).toISOString(),
    serverTime: new Date(nowMs).toISOString(),
    rotationSeconds: policy.qrRotationSeconds,
    validitySeconds: policy.qrTokenValiditySeconds,
  };
}

/**
 * Computes live per-student attendance analytics across all eligible sessions (snapshots + records).
 */
async function buildStudentAnalytics(studentId: string, departmentId: string) {
  const policy = await getDepartmentPolicy(departmentId);
  const policyCfg = toPolicyConfig(policy);

  const snapshots = await db
    .select({
      sessionId: classSessions.id,
      sessionDate: classSessions.sessionDate,
      startTime: classSessions.startTime,
      subjectCode: classSessions.subjectCode,
      subjectName: classSessions.subjectName,
      sessionStatus: classSessions.status,
      facultyName: faculty.fullName,
      sectionName: sections.sectionName,
      batchName: batches.batchName,
    })
    .from(attendanceEnrollmentSnapshots)
    .innerJoin(classSessions, eq(attendanceEnrollmentSnapshots.sessionId, classSessions.id))
    .innerJoin(faculty, eq(classSessions.facultyId, faculty.id))
    .innerJoin(sections, eq(classSessions.sectionId, sections.id))
    .innerJoin(batches, eq(classSessions.batchId, batches.id))
    .where(
      and(
        eq(attendanceEnrollmentSnapshots.studentId, studentId),
        eq(attendanceEnrollmentSnapshots.eligibilityStatus, 'ELIGIBLE')
      )
    )
    .orderBy(desc(classSessions.sessionDate), desc(classSessions.startTime));

  const records = await db
    .select()
    .from(attendanceRecords)
    .where(eq(attendanceRecords.studentId, studentId));

  const recordBySession = new Map(records.map((r) => [r.sessionId, r]));

  // Only include CLOSED/EXPIRED sessions OR ACTIVE sessions where student already scanned
  const evaluatedSessions = snapshots.filter((s) => {
    if (s.sessionStatus === 'CANCELLED' || s.sessionStatus === 'SCHEDULED') return false;
    if (s.sessionStatus === 'ACTIVE') return recordBySession.has(s.sessionId);
    return true;
  });

  const samples = evaluatedSessions.map((s) => {
    const rec = recordBySession.get(s.sessionId);
    return {
      sessionId: s.sessionId,
      sessionStatus: s.sessionStatus as SessionStatus,
      status: (rec?.status || 'ABSENT') as AttendanceStatus,
      record: rec || null,
      meta: s,
    };
  });

  const overall = calculateAttendanceSummary(samples, policyCfg);

  // Subject-wise breakdown
  const bySubjectMap = new Map<
    string,
    { subjectCode: string; subjectName: string; facultyName: string; items: typeof samples }
  >();
  for (const item of samples) {
    const key = item.meta.subjectCode;
    const existing = bySubjectMap.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      bySubjectMap.set(key, {
        subjectCode: item.meta.subjectCode,
        subjectName: item.meta.subjectName,
        facultyName: item.meta.facultyName,
        items: [item],
      });
    }
  }

  const subjects = Array.from(bySubjectMap.values())
    .map((group) => {
      const stats = calculateAttendanceSummary(group.items, policyCfg);
      return {
        subjectCode: group.subjectCode,
        subjectName: group.subjectName,
        facultyName: group.facultyName,
        ...stats,
      };
    })
    .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));

  // Monthly breakdown
  const byMonthMap = new Map<string, typeof samples>();
  for (const item of samples) {
    const monthKey = item.meta.sessionDate.slice(0, 7); // YYYY-MM
    const arr = byMonthMap.get(monthKey) ?? [];
    arr.push(item);
    byMonthMap.set(monthKey, arr);
  }
  const monthlyTrend = Array.from(byMonthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, items]) => {
      const st = calculateAttendanceSummary(items, policyCfg);
      return {
        month,
        conducted: st.applicableTotal,
        attended: st.attendedEffective,
        percentage: st.percentage,
      };
    });

  const history = samples.map((s) => ({
    sessionId: s.sessionId,
    recordId: s.record?.id || null,
    sessionDate: s.meta.sessionDate,
    startTime: s.meta.startTime,
    subjectCode: s.meta.subjectCode,
    subjectName: s.meta.subjectName,
    facultyName: s.meta.facultyName,
    status: s.status,
    attendanceSource: s.record?.attendanceSource || 'SESSION_CLOSED',
    markedAt: s.record?.markedAt || null,
    sessionStatus: s.meta.sessionStatus,
  }));

  return {
    policy,
    overall,
    subjects,
    monthlyTrend,
    history,
  };
}

// ===========================================================================
// 1. FACULTY SESSION MANAGEMENT APIS
// ===========================================================================

router.get(
  '/assignments',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rows = await db
        .select({
          id: facultyAssignments.id,
          facultyId: facultyAssignments.facultyId,
          facultyName: faculty.fullName,
          departmentId: facultyAssignments.departmentId,
          departmentCode: departments.departmentCode,
          batchId: facultyAssignments.batchId,
          batchName: batches.batchName,
          programmeId: batches.programmeId,
          programmeCode: programmes.programmeCode,
          programmeName: programmes.programmeName,
          sectionId: facultyAssignments.sectionId,
          sectionName: sections.sectionName,
          semesterId: facultyAssignments.semesterId,
          semesterNumber: semesters.semesterNumber,
          subjectCode: facultyAssignments.subjectCode,
          subjectName: facultyAssignments.subjectName,
          academicYear: facultyAssignments.academicYear,
          status: facultyAssignments.status,
        })
        .from(facultyAssignments)
        .innerJoin(faculty, eq(facultyAssignments.facultyId, faculty.id))
        .innerJoin(departments, eq(facultyAssignments.departmentId, departments.id))
        .innerJoin(batches, eq(facultyAssignments.batchId, batches.id))
        .innerJoin(programmes, eq(batches.programmeId, programmes.id))
        .innerJoin(sections, eq(facultyAssignments.sectionId, sections.id))
        .innerJoin(semesters, eq(facultyAssignments.semesterId, semesters.id))
        .where(eq(facultyAssignments.status, 'ACTIVE'))
        .orderBy(asc(facultyAssignments.subjectCode), asc(sections.sectionName));

      const scoped = hasAnyRole(ctx.roles, ['ADMIN'])
        ? rows
        : rows.filter((r) => r.facultyId === ctx.facultyId);

      res.json({ items: scoped });
    } catch (error) {
      console.error('Attendance assignments error:', error);
      res.status(500).json({ error: 'Failed to load assigned subjects and classes.' });
    }
  }
);

const createSessionSchema = z.object({
  facultyAssignmentId: z.string().uuid('Please select an assigned subject and section.'),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid session date (YYYY-MM-DD).'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Invalid start time (HH:mm).'),
  expectedDurationMinutes: z.coerce.number().int().min(15).max(240).default(50),
  attendanceWindowMinutes: z.coerce.number().int().min(1).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  startImmediately: z.boolean().optional(),
});

router.post(
  '/sessions',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = createSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid session parameters.' });
        return;
      }

      const ctx = req.authUser!;
      const [assignment] = await db
        .select({
          id: facultyAssignments.id,
          facultyId: facultyAssignments.facultyId,
          departmentId: facultyAssignments.departmentId,
          batchId: facultyAssignments.batchId,
          sectionId: facultyAssignments.sectionId,
          semesterId: facultyAssignments.semesterId,
          subjectCode: facultyAssignments.subjectCode,
          subjectName: facultyAssignments.subjectName,
          academicYear: facultyAssignments.academicYear,
          status: facultyAssignments.status,
          programmeId: batches.programmeId,
          semesterStatus: semesters.status,
        })
        .from(facultyAssignments)
        .innerJoin(batches, eq(facultyAssignments.batchId, batches.id))
        .innerJoin(semesters, eq(facultyAssignments.semesterId, semesters.id))
        .where(eq(facultyAssignments.id, parsed.data.facultyAssignmentId));

      if (!assignment || assignment.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Assigned subject and class not found or inactive.' });
        return;
      }

      if (!hasAnyRole(ctx.roles, ['ADMIN']) && assignment.facultyId !== ctx.facultyId) {
        res.status(403).json({
          error: 'Unauthorized class selection. You can only create sessions for your assigned subjects.',
        });
        return;
      }

      if (assignment.semesterStatus !== 'ACTIVE') {
        res.status(400).json({ error: 'Selected academic semester is not currently active.' });
        return;
      }

      // Check conflicting active session for the exact same subject/section/date/startTime
      const [duplicate] = await db
        .select({ id: classSessions.id })
        .from(classSessions)
        .where(
          and(
            eq(classSessions.sectionId, assignment.sectionId),
            eq(classSessions.subjectCode, assignment.subjectCode || 'GEN'),
            eq(classSessions.sessionDate, parsed.data.sessionDate),
            eq(classSessions.startTime, parsed.data.startTime),
            inArray(classSessions.status, ['SCHEDULED', 'ACTIVE'])
          )
        );
      if (duplicate) {
        res.status(409).json({
          error: 'An active or scheduled session already exists for this subject, section, and start time.',
        });
        return;
      }

      const policy = await getDepartmentPolicy(assignment.departmentId);
      const windowMinutes = parsed.data.attendanceWindowMinutes ?? policy.defaultAttendanceWindowMinutes;

      const eligibleStudents = await db
        .select({ id: students.id })
        .from(students)
        .where(
          and(
            eq(students.batchId, assignment.batchId),
            eq(students.sectionId, assignment.sectionId),
            eq(students.enrollmentStatus, 'ACTIVE')
          )
        );

      const now = new Date();
      const startNow = Boolean(parsed.data.startImmediately);

      const created = await db.transaction(async (tx) => {
        const [session] = await tx
          .insert(classSessions)
          .values({
            academicYear: assignment.academicYear,
            semesterId: assignment.semesterId,
            departmentId: assignment.departmentId,
            programmeId: assignment.programmeId,
            batchId: assignment.batchId,
            sectionId: assignment.sectionId,
            facultyAssignmentId: assignment.id,
            subjectCode: assignment.subjectCode || 'CSE',
            subjectName: assignment.subjectName || 'CSE Class Session',
            facultyId: assignment.facultyId,
            sessionDate: parsed.data.sessionDate,
            startTime: parsed.data.startTime,
            expectedDurationMinutes: parsed.data.expectedDurationMinutes,
            attendanceWindowMinutes: windowMinutes,
            status: startNow ? 'ACTIVE' : 'SCHEDULED',
            description: parsed.data.description || null,
            startedAt: startNow ? now : null,
            expiresAt: startNow
              ? new Date(now.getTime() + parsed.data.expectedDurationMinutes * 60 * 1000)
              : null,
          })
          .returning();

        if (eligibleStudents.length > 0) {
          await tx.insert(attendanceEnrollmentSnapshots).values(
            eligibleStudents.map((st) => ({
              sessionId: session.id,
              studentId: st.id,
              eligibilityStatus: 'ELIGIBLE',
            }))
          );
        }

        return session;
      });

      let initialQr = null;
      if (startNow) {
        initialQr = await issueQrTokenForSession(created);
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
        action: startNow ? 'ATTENDANCE_SESSION_CREATED_AND_STARTED' : 'ATTENDANCE_SESSION_CREATED',
        entityType: 'CLASS_SESSION',
        entityId: created.id,
        newValues: {
          subjectCode: created.subjectCode,
          sessionDate: created.sessionDate,
          startTime: created.startTime,
          enrolledCount: eligibleStudents.length,
          status: created.status,
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        session: created,
        enrolledCount: eligibleStudents.length,
        initialQr,
      });
    } catch (error) {
      console.error('Create attendance session error:', error);
      res.status(500).json({ error: 'Failed to create attendance session.' });
    }
  }
);

router.get(
  '/sessions',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const statusFilter = String(req.query.status || '').trim();
      const subjectFilter = String(req.query.subjectCode || '').trim();
      const sectionFilter = String(req.query.sectionId || '').trim();

      const rows = await db
        .select({
          id: classSessions.id,
          academicYear: classSessions.academicYear,
          departmentId: classSessions.departmentId,
          departmentCode: departments.departmentCode,
          programmeCode: programmes.programmeCode,
          batchId: classSessions.batchId,
          batchName: batches.batchName,
          sectionId: classSessions.sectionId,
          sectionName: sections.sectionName,
          semesterNumber: semesters.semesterNumber,
          subjectCode: classSessions.subjectCode,
          subjectName: classSessions.subjectName,
          facultyId: classSessions.facultyId,
          facultyName: faculty.fullName,
          sessionDate: classSessions.sessionDate,
          startTime: classSessions.startTime,
          expectedDurationMinutes: classSessions.expectedDurationMinutes,
          attendanceWindowMinutes: classSessions.attendanceWindowMinutes,
          status: classSessions.status,
          description: classSessions.description,
          startedAt: classSessions.startedAt,
          closedAt: classSessions.closedAt,
          createdAt: classSessions.createdAt,
        })
        .from(classSessions)
        .innerJoin(departments, eq(classSessions.departmentId, departments.id))
        .innerJoin(programmes, eq(classSessions.programmeId, programmes.id))
        .innerJoin(batches, eq(classSessions.batchId, batches.id))
        .innerJoin(sections, eq(classSessions.sectionId, sections.id))
        .innerJoin(semesters, eq(classSessions.semesterId, semesters.id))
        .innerJoin(faculty, eq(classSessions.facultyId, faculty.id))
        .orderBy(desc(classSessions.sessionDate), desc(classSessions.createdAt));

      let scoped = rows.filter((r) => {
        if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
        if (hasAnyRole(ctx.roles, ['HOD']) && ctx.departmentId === r.departmentId) return true;
        if (ctx.facultyId && r.facultyId === ctx.facultyId) return true;
        if (
          hasAnyRole(ctx.roles, ['MENTOR']) &&
          (ctx.mentorAssignedSections ?? []).some(
            (a) => a.batchId === r.batchId && a.sectionId === r.sectionId
          )
        ) {
          return true;
        }
        return false;
      });

      if (statusFilter) scoped = scoped.filter((s) => s.status === statusFilter);
      if (subjectFilter) scoped = scoped.filter((s) => s.subjectCode === subjectFilter);
      if (sectionFilter) scoped = scoped.filter((s) => s.sectionId === sectionFilter);

      const enriched = await Promise.all(
        scoped.slice(0, 100).map(async (s) => {
          const counts = await computeSessionCounts(s.id);
          return { ...s, counts };
        })
      );

      res.json({ items: enriched });
    } catch (error) {
      console.error('List attendance sessions error:', error);
      res.status(500).json({ error: 'Failed to load attendance sessions.' });
    }
  }
);

router.get(
  '/sessions/:sessionId',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));

      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }

      if (!canViewSession(req, session)) {
        res.status(403).json({ error: 'You are not authorized to access this attendance session.' });
        return;
      }

      const [meta] = await db
        .select({
          departmentCode: departments.departmentCode,
          departmentName: departments.departmentName,
          programmeCode: programmes.programmeCode,
          programmeName: programmes.programmeName,
          batchName: batches.batchName,
          sectionName: sections.sectionName,
          semesterNumber: semesters.semesterNumber,
          facultyName: faculty.fullName,
          facultyEmployeeId: faculty.employeeId,
        })
        .from(classSessions)
        .innerJoin(departments, eq(classSessions.departmentId, departments.id))
        .innerJoin(programmes, eq(classSessions.programmeId, programmes.id))
        .innerJoin(batches, eq(classSessions.batchId, batches.id))
        .innerJoin(sections, eq(classSessions.sectionId, sections.id))
        .innerJoin(semesters, eq(classSessions.semesterId, semesters.id))
        .innerJoin(faculty, eq(classSessions.facultyId, faculty.id))
        .where(eq(classSessions.id, sessionId));

      const policy = await getDepartmentPolicy(session.departmentId);
      const counts = await computeSessionCounts(sessionId);

      // Build complete enrolled roster with current attendance status
      const rosterRows = await db
        .select({
          studentId: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          institutionalEmail: students.institutionalEmail,
          eligibilityStatus: attendanceEnrollmentSnapshots.eligibilityStatus,
        })
        .from(attendanceEnrollmentSnapshots)
        .innerJoin(students, eq(attendanceEnrollmentSnapshots.studentId, students.id))
        .where(eq(attendanceEnrollmentSnapshots.sessionId, sessionId))
        .orderBy(asc(students.registerNumber));

      const records = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.sessionId, sessionId));
      const recMap = new Map(records.map((r) => [r.studentId, r]));

      const roster = rosterRows.map((st) => {
        const rec = recMap.get(st.studentId);
        return {
          studentId: st.studentId,
          registerNumber: st.registerNumber,
          fullName: st.fullName,
          institutionalEmail: st.institutionalEmail,
          eligibilityStatus: st.eligibilityStatus,
          recordId: rec?.id || null,
          status: rec?.status || (session.status === 'CLOSED' ? 'ABSENT' : 'UNMARKED'),
          attendanceSource: rec?.attendanceSource || null,
          markedAt: rec?.markedAt || null,
        };
      });

      const recentScans = await db
        .select({
          id: attendanceScanEvents.id,
          result: attendanceScanEvents.result,
          failureReason: attendanceScanEvents.failureReason,
          scannedAt: attendanceScanEvents.scannedAt,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
        })
        .from(attendanceScanEvents)
        .leftJoin(students, eq(attendanceScanEvents.studentId, students.id))
        .where(eq(attendanceScanEvents.sessionId, sessionId))
        .orderBy(desc(attendanceScanEvents.scannedAt))
        .limit(20);

      res.json({
        session: { ...session, ...meta },
        policy,
        counts,
        roster,
        recentScans,
        permissions: {
          canManage: canManageSession(req, session),
          canCorrect:
            canManageSession(req, session) ||
            (hasAnyRole(req.authUser!.roles, ['MENTOR']) &&
              policy.mentorCorrectionEnabled &&
              (req.authUser!.mentorAssignedSections ?? []).some(
                (a) => a.batchId === session.batchId && a.sectionId === session.sectionId
              )),
        },
        serverTime: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Get attendance session error:', error);
      res.status(500).json({ error: 'Failed to load attendance session details.' });
    }
  }
);

router.get(
  '/sessions/:sessionId/records',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));
      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canViewSession(req, session)) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const items = await db
        .select({
          recordId: attendanceRecords.id,
          studentId: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          status: attendanceRecords.status,
          attendanceSource: attendanceRecords.attendanceSource,
          markedAt: attendanceRecords.markedAt,
        })
        .from(attendanceRecords)
        .innerJoin(students, eq(attendanceRecords.studentId, students.id))
        .where(eq(attendanceRecords.sessionId, sessionId))
        .orderBy(asc(students.registerNumber));

      res.json({ sessionId, items });
    } catch (error) {
      console.error('Get session records error:', error);
      res.status(500).json({ error: 'Failed to load session attendance records.' });
    }
  }
);

router.get(
  '/sessions/:sessionId/summary',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));
      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canViewSession(req, session)) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      const counts = await computeSessionCounts(sessionId);
      res.json({ sessionId, status: session.status, counts });
    } catch (error) {
      console.error('Get session summary error:', error);
      res.status(500).json({ error: 'Failed to load session summary.' });
    }
  }
);

router.post(
  '/sessions/:sessionId/start',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));

      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canManageSession(req, session)) {
        res.status(403).json({ error: 'Only the assigned faculty or Admin can start this session.' });
        return;
      }
      if (!canTransitionSessionStatus(session.status as SessionStatus, 'ACTIVE')) {
        res.status(400).json({
          error: `Cannot start a session that is currently ${session.status}.`,
        });
        return;
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + session.expectedDurationMinutes * 60 * 1000);

      const [updated] = await db
        .update(classSessions)
        .set({
          status: 'ACTIVE',
          startedAt: now,
          expiresAt,
          updatedAt: now,
        })
        .where(eq(classSessions.id, sessionId))
        .returning();

      const qr = await issueQrTokenForSession(updated);

      emitSessionEvent(sessionId, 'SESSION_STARTED', {
        status: 'ACTIVE',
        startedAt: now.toISOString(),
      });

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'ATTENDANCE_SESSION_STARTED',
        entityType: 'CLASS_SESSION',
        entityId: sessionId,
        newValues: { status: 'ACTIVE', startedAt: now.toISOString() },
        ipAddress: getClientIp(req),
      });

      res.json({ session: updated, qr });
    } catch (error) {
      console.error('Start attendance session error:', error);
      res.status(500).json({ error: 'Failed to start attendance session.' });
    }
  }
);

router.post(
  '/sessions/:sessionId/close',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));

      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canManageSession(req, session)) {
        res.status(403).json({ error: 'Only the assigned faculty or Admin can close this session.' });
        return;
      }
      if (!canTransitionSessionStatus(session.status as SessionStatus, 'CLOSED')) {
        res.status(400).json({
          error: `Cannot close a session that is currently ${session.status}.`,
        });
        return;
      }

      const now = new Date();
      const ctx = req.authUser!;

      const finalizedAbsentCount = await db.transaction(async (tx) => {
        // 1. Close session
        await tx
          .update(classSessions)
          .set({ status: 'CLOSED', closedAt: now, updatedAt: now })
          .where(eq(classSessions.id, sessionId));

        // 2. Revoke any active QR tokens immediately
        await tx
          .update(attendanceQrTokens)
          .set({ revokedAt: now })
          .where(
            and(eq(attendanceQrTokens.sessionId, sessionId), isNull(attendanceQrTokens.revokedAt))
          );

        // 3. Generate ABSENT records for eligible enrolled students who did not mark attendance
        const enrolled = await tx
          .select({ studentId: attendanceEnrollmentSnapshots.studentId })
          .from(attendanceEnrollmentSnapshots)
          .where(
            and(
              eq(attendanceEnrollmentSnapshots.sessionId, sessionId),
              eq(attendanceEnrollmentSnapshots.eligibilityStatus, 'ELIGIBLE')
            )
          );

        const existing = await tx
          .select({ studentId: attendanceRecords.studentId })
          .from(attendanceRecords)
          .where(eq(attendanceRecords.sessionId, sessionId));
        const markedSet = new Set(existing.map((e) => e.studentId));

        const missing = enrolled.filter((e) => !markedSet.has(e.studentId));
        if (missing.length > 0) {
          await tx
            .insert(attendanceRecords)
            .values(
              missing.map((m) => ({
                sessionId,
                studentId: m.studentId,
                status: 'ABSENT',
                attendanceSource: 'MANUAL',
                markedAt: now,
                markedBy: ctx.userId,
                deviceMetadata: { finalizedOnSessionClose: true },
              }))
            )
            .onConflictDoNothing();
        }
        return missing.length;
      });

      const counts = await computeSessionCounts(sessionId);

      emitSessionEvent(sessionId, 'SESSION_CLOSED', {
        status: 'CLOSED',
        closedAt: now.toISOString(),
        counts,
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
        action: 'ATTENDANCE_SESSION_CLOSED',
        entityType: 'CLASS_SESSION',
        entityId: sessionId,
        newValues: { status: 'CLOSED', finalizedAbsentCount, counts },
        ipAddress: getClientIp(req),
      });

      res.json({
        message: 'Attendance session closed and unmarked enrolled students finalized as ABSENT.',
        finalizedAbsentCount,
        counts,
      });
    } catch (error) {
      console.error('Close attendance session error:', error);
      res.status(500).json({ error: 'Failed to close attendance session.' });
    }
  }
);

router.post(
  '/sessions/:sessionId/cancel',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const reason = String(req.body?.reason || 'Cancelled by faculty').trim();

      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));

      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canManageSession(req, session)) {
        res.status(403).json({ error: 'Only the assigned faculty or Admin can cancel this session.' });
        return;
      }
      if (!canTransitionSessionStatus(session.status as SessionStatus, 'CANCELLED')) {
        res.status(400).json({ error: `Cannot cancel a session that is ${session.status}.` });
        return;
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(classSessions)
          .set({ status: 'CANCELLED', closedAt: now, updatedAt: now })
          .where(eq(classSessions.id, sessionId));
        await tx
          .update(attendanceQrTokens)
          .set({ revokedAt: now })
          .where(
            and(eq(attendanceQrTokens.sessionId, sessionId), isNull(attendanceQrTokens.revokedAt))
          );
      });

      emitSessionEvent(sessionId, 'SESSION_CLOSED', { status: 'CANCELLED', reason });

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'ATTENDANCE_SESSION_CANCELLED',
        entityType: 'CLASS_SESSION',
        entityId: sessionId,
        newValues: { status: 'CANCELLED' },
        reason,
        ipAddress: getClientIp(req),
      });

      res.json({ message: 'Attendance session cancelled. Excluded from attendance denominators.' });
    } catch (error) {
      console.error('Cancel attendance session error:', error);
      res.status(500).json({ error: 'Failed to cancel attendance session.' });
    }
  }
);

// ===========================================================================
// 2. DYNAMIC QR TOKEN & REALTIME STREAM APIS
// ===========================================================================

router.post(
  '/sessions/:sessionId/qr-token',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));

      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canManageSession(req, session)) {
        res.status(403).json({ error: 'Unauthorized to generate QR tokens for this session.' });
        return;
      }
      if (session.status !== 'ACTIVE') {
        res.status(400).json({
          error: `QR generation is only permitted while session is ACTIVE (current status: ${session.status}).`,
        });
        return;
      }

      // Check session auto-expiry
      if (session.expiresAt && Date.now() > session.expiresAt.getTime()) {
        await db
          .update(classSessions)
          .set({ status: 'EXPIRED', updatedAt: new Date() })
          .where(eq(classSessions.id, sessionId));
        res.status(400).json({
          error: 'Session has reached its scheduled expiry time. Please close the session.',
        });
        return;
      }

      const qr = await issueQrTokenForSession(session);
      res.json(qr);
    } catch (error) {
      console.error('Generate QR token error:', error);
      res.status(500).json({ error: 'Failed to generate dynamic QR token.' });
    }
  }
);

router.get(
  '/sessions/:sessionId/qr-status',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));

      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canViewSession(req, session)) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const [latestToken] = await db
        .select()
        .from(attendanceQrTokens)
        .where(eq(attendanceQrTokens.sessionId, sessionId))
        .orderBy(desc(attendanceQrTokens.issuedAt))
        .limit(1);

      const policy = await getDepartmentPolicy(session.departmentId);
      const counts = await computeSessionCounts(sessionId);
      const nowMs = Date.now();

      res.json({
        sessionId,
        sessionStatus: session.status,
        serverTime: new Date(nowMs).toISOString(),
        rotationSeconds: policy.qrRotationSeconds,
        validitySeconds: policy.qrTokenValiditySeconds,
        latestToken: latestToken
          ? {
              tokenId: latestToken.tokenId,
              issuedAt: latestToken.issuedAt.toISOString(),
              expiresAt: latestToken.expiresAt.toISOString(),
              revoked: Boolean(latestToken.revokedAt),
              remainingSeconds: Math.max(
                0,
                Math.ceil((latestToken.expiresAt.getTime() - nowMs) / 1000)
              ),
            }
          : null,
        counts,
      });
    } catch (error) {
      console.error('QR status error:', error);
      res.status(500).json({ error: 'Failed to retrieve QR status.' });
    }
  }
);

router.get(
  '/sessions/:sessionId/stream',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.sessionId);
      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));

      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (!canViewSession(req, session)) {
        res.status(403).json({ error: 'Unauthorized realtime subscription.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const unsubscribe = subscribeToSession(sessionId, res);
      req.on('close', () => {
        unsubscribe();
      });
    } catch (error) {
      console.error('SSE stream error:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to open realtime stream.' });
      }
    }
  }
);

// ===========================================================================
// 3. STUDENT QR SCANNING & SELF-SERVICE ANALYTICS APIS
// ===========================================================================

const scanSchema = z.object({
  qrPayload: z.string().trim().min(10, 'Invalid or incomplete QR code.'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracyMeters: z.number().min(0).max(10000).optional(),
});

router.post('/scan', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  const ctx = req.authUser!;
  const ip = getClientIp(req);
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);

  const logScanEvent = async (opts: {
    sessionId?: string | null;
    studentId?: string | null;
    tokenId?: string | null;
    result: 'SUCCESS' | 'REJECTED';
    failureReason?: string | null;
  }) => {
    try {
      await db.insert(attendanceScanEvents).values({
        sessionId: opts.sessionId ?? null,
        studentId: opts.studentId ?? null,
        tokenId: opts.tokenId ?? null,
        result: opts.result,
        failureReason: opts.failureReason ?? null,
        requestMetadata: { ip, userAgent },
      });
    } catch (err) {
      console.error('Failed to persist scan event:', err);
    }
  };

  try {
    // 1. Validate request shape (never accept studentId or status from client!)
    const parsed = scanSchema.safeParse(req.body);
    if (!parsed.success) {
      await logScanEvent({
        studentId: ctx.studentId,
        result: 'REJECTED',
        failureReason: 'INVALID_REQUEST_PAYLOAD',
      });
      res.status(400).json({
        code: 'INVALID_QR',
        error: parsed.error.issues[0]?.message || 'Invalid QR payload.',
      });
      return;
    }

    // 2. Derive student identity STRICTLY from verified backend auth context
    const [student] = await db
      .select()
      .from(students)
      .where(eq(students.userId, ctx.userId));

    if (!student || student.enrollmentStatus !== 'ACTIVE') {
      await logScanEvent({
        studentId: student?.id,
        result: 'REJECTED',
        failureReason: 'INACTIVE_STUDENT_PROFILE',
      });
      res.status(403).json({
        code: 'INACTIVE_STUDENT',
        error: 'Your student profile is not active for attendance recording.',
      });
      return;
    }

    // 3. Cryptographically verify QR payload + server-time expiry
    const nowMs = Date.now();
    const verified = verifySignedQrPayload(parsed.data.qrPayload, getQrSigningSecret(), nowMs);
    if (!verified.ok) {
      await logScanEvent({
        studentId: student.id,
        result: 'REJECTED',
        failureReason: verified.code,
      });
      res.status(400).json({
        code: verified.code,
        error: verified.message,
      });
      return;
    }

    const { payload, tokenHash } = verified;

    // 4. Verify token record exists in PostgreSQL and has not been revoked
    const [tokenRow] = await db
      .select()
      .from(attendanceQrTokens)
      .where(
        and(
          eq(attendanceQrTokens.tokenId, payload.tid),
          eq(attendanceQrTokens.tokenHash, tokenHash),
          eq(attendanceQrTokens.sessionId, payload.sid)
        )
      );

    if (!tokenRow) {
      await logScanEvent({
        sessionId: payload.sid,
        studentId: student.id,
        tokenId: payload.tid,
        result: 'REJECTED',
        failureReason: 'UNKNOWN_TOKEN',
      });
      res.status(400).json({
        code: 'INVALID_TOKEN',
        error: 'This QR code is not recognized by the server.',
      });
      return;
    }

    if (tokenRow.revokedAt || nowMs > tokenRow.expiresAt.getTime()) {
      await logScanEvent({
        sessionId: payload.sid,
        studentId: student.id,
        tokenId: payload.tid,
        result: 'REJECTED',
        failureReason: 'TOKEN_EXPIRED_OR_REVOKED',
      });
      res.status(400).json({
        code: 'TOKEN_EXPIRED',
        error: 'This QR code has expired or been revoked. Please scan the latest QR displayed in class.',
      });
      return;
    }

    // 5. Verify session state & attendance window
    const [session] = await db
      .select()
      .from(classSessions)
      .where(eq(classSessions.id, payload.sid));

    if (!session) {
      await logScanEvent({
        studentId: student.id,
        tokenId: payload.tid,
        result: 'REJECTED',
        failureReason: 'SESSION_NOT_FOUND',
      });
      res.status(404).json({ code: 'SESSION_NOT_FOUND', error: 'Attendance session not found.' });
      return;
    }

    if (session.status === 'SCHEDULED') {
      await logScanEvent({
        sessionId: session.id,
        studentId: student.id,
        tokenId: payload.tid,
        result: 'REJECTED',
        failureReason: 'SESSION_NOT_STARTED',
      });
      res.status(400).json({
        code: 'SESSION_NOT_STARTED',
        error: 'This attendance session has not started yet.',
      });
      return;
    }

    if (session.status !== 'ACTIVE') {
      await logScanEvent({
        sessionId: session.id,
        studentId: student.id,
        tokenId: payload.tid,
        result: 'REJECTED',
        failureReason: `SESSION_${session.status}`,
      });
      res.status(400).json({
        code: 'SESSION_CLOSED',
        error: `Attendance session is already ${session.status.toLowerCase()} and no longer accepts scans.`,
      });
      return;
    }

    const policy = await getDepartmentPolicy(session.departmentId);

    // Check attendance window + optional LATE policy
    let computedStatus: AttendanceStatus = 'PRESENT';
    if (session.startedAt) {
      const elapsedMinutes = (nowMs - session.startedAt.getTime()) / 60_000;
      const totalPermittedMinutes = policy.lateAttendanceEnabled
        ? session.attendanceWindowMinutes + policy.lateThresholdMinutes
        : session.attendanceWindowMinutes;

      if (elapsedMinutes > totalPermittedMinutes) {
        await logScanEvent({
          sessionId: session.id,
          studentId: student.id,
          tokenId: payload.tid,
          result: 'REJECTED',
          failureReason: 'ATTENDANCE_WINDOW_EXPIRED',
        });
        res.status(400).json({
          code: 'WINDOW_EXPIRED',
          error: 'The permitted attendance window for this session has closed.',
        });
        return;
      }

      if (elapsedMinutes > session.attendanceWindowMinutes && policy.lateAttendanceEnabled) {
        computedStatus = 'LATE';
      }
    }

    // 6. Optional geofencing check (disabled by default)
    if (
      policy.geofencingEnabled &&
      policy.geofenceLatitude &&
      policy.geofenceLongitude
    ) {
      if (parsed.data.latitude === undefined || parsed.data.longitude === undefined) {
        await logScanEvent({
          sessionId: session.id,
          studentId: student.id,
          tokenId: payload.tid,
          result: 'REJECTED',
          failureReason: 'LOCATION_REQUIRED',
        });
        res.status(400).json({
          code: 'LOCATION_REQUIRED',
          error: 'Department policy requires campus location verification before scanning.',
        });
        return;
      }

      const targetLat = Number(policy.geofenceLatitude);
      const targetLon = Number(policy.geofenceLongitude);
      const distanceMeters = calculateHaversineDistanceMeters(
        parsed.data.latitude,
        parsed.data.longitude,
        targetLat,
        targetLon
      );
      const accuracyBuffer = Math.min(75, parsed.data.accuracyMeters || 0);
      if (distanceMeters - accuracyBuffer > policy.geofenceRadiusMeters) {
        await logScanEvent({
          sessionId: session.id,
          studentId: student.id,
          tokenId: payload.tid,
          result: 'REJECTED',
          failureReason: 'OUTSIDE_GEOFENCE',
        });
        res.status(403).json({
          code: 'OUTSIDE_GEOFENCE',
          error: `Location appears outside the configured classroom radius (${policy.geofenceRadiusMeters}m). Contact your faculty if GPS is inaccurate.`,
        });
        return;
      }
    }

    // 7. Verify student belongs to this class & is eligible in the session's enrollment snapshot
    const [snapshot] = await db
      .select()
      .from(attendanceEnrollmentSnapshots)
      .where(
        and(
          eq(attendanceEnrollmentSnapshots.sessionId, session.id),
          eq(attendanceEnrollmentSnapshots.studentId, student.id),
          eq(attendanceEnrollmentSnapshots.eligibilityStatus, 'ELIGIBLE')
        )
      );

    if (
      !snapshot ||
      student.batchId !== session.batchId ||
      student.sectionId !== session.sectionId
    ) {
      await logScanEvent({
        sessionId: session.id,
        studentId: student.id,
        tokenId: payload.tid,
        result: 'REJECTED',
        failureReason: 'STUDENT_NOT_ENROLLED',
      });
      res.status(403).json({
        code: 'NOT_ENROLLED',
        error: 'You are not enrolled in the class or section associated with this QR session.',
      });
      return;
    }

    // 8. Transactional insert relying on UNIQUE(session_id, student_id) for concurrency safety
    const now = new Date(nowMs);
    let insertedRecord: typeof attendanceRecords.$inferSelect | null = null;
    try {
      const [created] = await db
        .insert(attendanceRecords)
        .values({
          sessionId: session.id,
          studentId: student.id,
          status: computedStatus,
          attendanceSource: 'QR_SCAN',
          markedAt: now,
          markedBy: ctx.userId,
          tokenId: payload.tid,
          deviceMetadata: { ip, userAgent },
        })
        .returning();
      insertedRecord = created;
    } catch (dbErr: unknown) {
      const code = (dbErr as { code?: string; cause?: { code?: string } })?.code ||
        (dbErr as { cause?: { code?: string } })?.cause?.code;
      if (code === '23505') {
        await logScanEvent({
          sessionId: session.id,
          studentId: student.id,
          tokenId: payload.tid,
          result: 'REJECTED',
          failureReason: 'DUPLICATE_ATTENDANCE',
        });
        res.status(409).json({
          code: 'ALREADY_RECORDED',
          error: 'Your attendance has already been recorded for this session.',
        });
        return;
      }
      throw dbErr;
    }

    await logScanEvent({
      sessionId: session.id,
      studentId: student.id,
      tokenId: payload.tid,
      result: 'SUCCESS',
    });

    const counts = await computeSessionCounts(session.id);

    emitSessionEvent(session.id, 'ATTENDANCE_MARKED', {
      studentId: student.id,
      registerNumber: student.registerNumber,
      fullName: student.fullName,
      status: computedStatus,
      attendanceSource: 'QR_SCAN',
      markedAt: now.toISOString(),
    });
    emitSessionEvent(session.id, 'ATTENDANCE_COUNT_UPDATED', { counts });

    res.status(201).json({
      message: 'Attendance marked successfully.',
      confirmation: {
        recordId: insertedRecord!.id,
        studentName: student.fullName,
        registerNumber: student.registerNumber,
        subjectCode: session.subjectCode,
        subjectName: session.subjectName,
        sessionDate: session.sessionDate,
        recordedTime: now.toISOString(),
        status: computedStatus,
        attendanceSource: 'QR_SCAN',
      },
    });
  } catch (error) {
    console.error('QR scan processing error:', error);
    res.status(500).json({
      code: 'SERVER_ERROR',
      error: 'Unable to validate attendance scan right now. Please retry.',
    });
  }
});

router.get('/my-summary', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const [student] = await db
      .select()
      .from(students)
      .where(eq(students.userId, req.authUser!.userId));
    if (!student) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const analytics = await buildStudentAnalytics(student.id, student.departmentId);
    res.json({
      student: {
        id: student.id,
        registerNumber: student.registerNumber,
        fullName: student.fullName,
      },
      policy: analytics.policy,
      overall: analytics.overall,
      subjects: analytics.subjects,
      monthlyTrend: analytics.monthlyTrend,
      recentActivity: analytics.history.slice(0, 12),
    });
  } catch (error) {
    console.error('Student attendance summary error:', error);
    res.status(500).json({ error: 'Failed to load attendance summary.' });
  }
});

router.get('/my-subjects', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const [student] = await db
      .select()
      .from(students)
      .where(eq(students.userId, req.authUser!.userId));
    if (!student) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const analytics = await buildStudentAnalytics(student.id, student.departmentId);
    res.json({
      policy: analytics.policy,
      subjects: analytics.subjects,
    });
  } catch (error) {
    console.error('Student subjects error:', error);
    res.status(500).json({ error: 'Failed to load subject-wise attendance.' });
  }
});

router.get('/my-records', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const [student] = await db
      .select()
      .from(students)
      .where(eq(students.userId, req.authUser!.userId));
    if (!student) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const subjectFilter = String(req.query.subjectCode || '').trim();
    const statusFilter = String(req.query.status || '').trim();
    const analytics = await buildStudentAnalytics(student.id, student.departmentId);

    let items = analytics.history;
    if (subjectFilter) items = items.filter((i) => i.subjectCode === subjectFilter);
    if (statusFilter) items = items.filter((i) => i.status === statusFilter);

    res.json({
      policy: analytics.policy,
      items,
    });
  } catch (error) {
    console.error('Student attendance records error:', error);
    res.status(500).json({ error: 'Failed to load attendance history.' });
  }
});

// ===========================================================================
// 4. MANUAL ATTENDANCE ENTRY, CORRECTIONS & CORRECTION REQUESTS
// ===========================================================================

const manualMarkSchema = z.object({
  sessionId: z.string().uuid(),
  studentId: z.string().uuid(),
  status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'OD', 'EXCUSED']),
  reason: z.string().trim().min(5, 'A clear audit reason (min 5 characters) is required.'),
});

router.post(
  '/records/manual',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = manualMarkSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Validation failed.' });
        return;
      }

      const ctx = req.authUser!;
      const { sessionId, studentId, status, reason } = parsed.data;

      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, sessionId));
      if (!session) {
        res.status(404).json({ error: 'Attendance session not found.' });
        return;
      }
      if (session.status === 'CANCELLED') {
        res.status(400).json({ error: 'Cannot record attendance on a cancelled session.' });
        return;
      }

      const policy = await getDepartmentPolicy(session.departmentId);
      const isFacultyOwner = Boolean(ctx.facultyId && session.facultyId === ctx.facultyId);
      const isAdmin = hasAnyRole(ctx.roles, ['ADMIN']);
      const isAuthorizedMentor =
        hasAnyRole(ctx.roles, ['MENTOR']) &&
        policy.mentorCorrectionEnabled &&
        (ctx.mentorAssignedSections ?? []).some(
          (a) => a.batchId === session.batchId && a.sectionId === session.sectionId
        );

      if (!isAdmin && !isFacultyOwner && !isAuthorizedMentor) {
        res.status(403).json({
          error: 'You are not authorized to record manual attendance for this class session.',
        });
        return;
      }

      const [snapshot] = await db
        .select()
        .from(attendanceEnrollmentSnapshots)
        .where(
          and(
            eq(attendanceEnrollmentSnapshots.sessionId, sessionId),
            eq(attendanceEnrollmentSnapshots.studentId, studentId)
          )
        );
      if (!snapshot) {
        res.status(400).json({ error: 'Student is not enrolled in this session.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.sessionId, sessionId),
            eq(attendanceRecords.studentId, studentId)
          )
        );

      const source = isAdmin ? 'ADMIN_CORRECTION' : 'MANUAL';
      const now = new Date();

      const saved = await db.transaction(async (tx) => {
        let rec;
        if (existing) {
          [rec] = await tx
            .update(attendanceRecords)
            .set({
              status,
              attendanceSource: source,
              markedBy: ctx.userId,
              updatedAt: now,
            })
            .where(eq(attendanceRecords.id, existing.id))
            .returning();
        } else {
          [rec] = await tx
            .insert(attendanceRecords)
            .values({
              sessionId,
              studentId,
              status,
              attendanceSource: source,
              markedAt: now,
              markedBy: ctx.userId,
              deviceMetadata: { manualEntry: true },
            })
            .returning();
        }

        await tx.insert(attendanceAuditLogs).values({
          attendanceRecordId: rec.id,
          sessionId,
          studentId,
          action: existing ? 'STATUS_CORRECTION' : 'MANUAL_MARK',
          previousStatus: existing?.status || 'UNMARKED',
          newStatus: status,
          reason,
          performedBy: ctx.userId,
          performedByEmail: ctx.email,
          performedByRole: ctx.primaryRole,
          metadata: { source },
        });

        return rec;
      });

      const counts = await computeSessionCounts(sessionId);
      const [st] = await db.select().from(students).where(eq(students.id, studentId));

      emitSessionEvent(sessionId, 'ATTENDANCE_MARKED', {
        studentId,
        registerNumber: st?.registerNumber,
        fullName: st?.fullName,
        status,
        attendanceSource: source,
        markedAt: now.toISOString(),
      });
      emitSessionEvent(sessionId, 'ATTENDANCE_COUNT_UPDATED', { counts });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
        action: existing ? 'ATTENDANCE_CORRECTED' : 'ATTENDANCE_MANUAL_MARKED',
        entityType: 'ATTENDANCE_RECORD',
        entityId: saved.id,
        oldValues: { status: existing?.status || 'UNMARKED' },
        newValues: { status, attendanceSource: source, studentId, sessionId },
        reason,
        ipAddress: getClientIp(req),
      });

      res.status(existing ? 200 : 201).json({ record: saved, counts });
    } catch (error) {
      console.error('Manual attendance error:', error);
      res.status(500).json({ error: 'Failed to save manual attendance entry.' });
    }
  }
);

router.patch(
  '/records/:recordId',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const recordId = String(req.params.recordId);
      const parsed = z
        .object({
          status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'OD', 'EXCUSED']),
          reason: z.string().trim().min(5, 'Reason for correction is required (min 5 characters).'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message });
        return;
      }

      const [existing] = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.id, recordId));
      if (!existing) {
        res.status(404).json({ error: 'Attendance record not found.' });
        return;
      }

      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, existing.sessionId));
      if (!session) {
        res.status(404).json({ error: 'Associated session not found.' });
        return;
      }

      const ctx = req.authUser!;
      const policy = await getDepartmentPolicy(session.departmentId);
      const isAdmin = hasAnyRole(ctx.roles, ['ADMIN']);
      const isFacultyOwner = Boolean(ctx.facultyId && session.facultyId === ctx.facultyId);
      const isAuthorizedMentor =
        hasAnyRole(ctx.roles, ['MENTOR']) &&
        policy.mentorCorrectionEnabled &&
        (ctx.mentorAssignedSections ?? []).some(
          (a) => a.batchId === session.batchId && a.sectionId === session.sectionId
        );

      if (!isAdmin && !isFacultyOwner && !isAuthorizedMentor) {
        res.status(403).json({
          error: 'You are not authorized to modify this attendance record.',
        });
        return;
      }

      const source = isAdmin ? 'ADMIN_CORRECTION' : 'MANUAL';
      const now = new Date();

      const [updated] = await db.transaction(async (tx) => {
        const [u] = await tx
          .update(attendanceRecords)
          .set({
            status: parsed.data.status,
            attendanceSource: source,
            markedBy: ctx.userId,
            updatedAt: now,
          })
          .where(eq(attendanceRecords.id, recordId))
          .returning();

        await tx.insert(attendanceAuditLogs).values({
          attendanceRecordId: recordId,
          sessionId: existing.sessionId,
          studentId: existing.studentId,
          action: 'STATUS_CORRECTION',
          previousStatus: existing.status,
          newStatus: parsed.data.status,
          reason: parsed.data.reason,
          performedBy: ctx.userId,
          performedByEmail: ctx.email,
          performedByRole: ctx.primaryRole,
          metadata: { source },
        });
        return [u];
      });

      const counts = await computeSessionCounts(existing.sessionId);
      emitSessionEvent(existing.sessionId, 'ATTENDANCE_COUNT_UPDATED', { counts });

      res.json({ record: updated, counts });
    } catch (error) {
      console.error('Patch attendance record error:', error);
      res.status(500).json({ error: 'Failed to correct attendance record.' });
    }
  }
);

router.get(
  '/correction-requests',
  requireAuth,
  requireRoles('STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rows = await db
        .select({
          id: attendanceCorrectionRequests.id,
          sessionId: attendanceCorrectionRequests.sessionId,
          studentId: attendanceCorrectionRequests.studentId,
          studentName: students.fullName,
          registerNumber: students.registerNumber,
          batchId: classSessions.batchId,
          sectionId: classSessions.sectionId,
          departmentId: classSessions.departmentId,
          facultyId: classSessions.facultyId,
          subjectCode: classSessions.subjectCode,
          subjectName: classSessions.subjectName,
          sessionDate: classSessions.sessionDate,
          currentStatus: attendanceCorrectionRequests.currentStatus,
          requestedStatus: attendanceCorrectionRequests.requestedStatus,
          reason: attendanceCorrectionRequests.reason,
          status: attendanceCorrectionRequests.status,
          reviewNotes: attendanceCorrectionRequests.reviewNotes,
          reviewedAt: attendanceCorrectionRequests.reviewedAt,
          createdAt: attendanceCorrectionRequests.createdAt,
        })
        .from(attendanceCorrectionRequests)
        .innerJoin(students, eq(attendanceCorrectionRequests.studentId, students.id))
        .innerJoin(classSessions, eq(attendanceCorrectionRequests.sessionId, classSessions.id))
        .orderBy(desc(attendanceCorrectionRequests.createdAt));

      const filtered = rows.filter((r) => {
        if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
        if (hasAnyRole(ctx.roles, ['HOD']) && r.departmentId === ctx.departmentId) return true;
        if (
          hasAnyRole(ctx.roles, ['MENTOR']) &&
          (ctx.mentorAssignedSections ?? []).some(
            (a) => a.batchId === r.batchId && a.sectionId === r.sectionId
          )
        ) {
          return true;
        }
        if (ctx.facultyId && r.facultyId === ctx.facultyId) return true;
        if (hasAnyRole(ctx.roles, ['STUDENT']) && r.studentId === ctx.studentId) return true;
        return false;
      });

      res.json({ items: filtered });
    } catch (error) {
      console.error('List correction requests error:', error);
      res.status(500).json({ error: 'Failed to load attendance correction requests.' });
    }
  }
);

router.post(
  '/correction-requests',
  requireAuth,
  requireRoles('STUDENT'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = z
        .object({
          sessionId: z.string().uuid(),
          requestedStatus: z.enum(['PRESENT', 'LATE', 'OD', 'EXCUSED']),
          reason: z.string().trim().min(8, 'Please explain the reason for correction (min 8 chars).'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message });
        return;
      }

      const [student] = await db
        .select()
        .from(students)
        .where(eq(students.userId, req.authUser!.userId));
      if (!student) {
        res.status(404).json({ error: 'Student profile not found.' });
        return;
      }

      const policy = await getDepartmentPolicy(student.departmentId);
      if (!policy.studentCorrectionRequestEnabled) {
        res.status(403).json({
          error: 'Student attendance correction requests are currently disabled by department policy.',
        });
        return;
      }

      const [existingRec] = await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.sessionId, parsed.data.sessionId),
            eq(attendanceRecords.studentId, student.id)
          )
        );

      const [created] = await db
        .insert(attendanceCorrectionRequests)
        .values({
          sessionId: parsed.data.sessionId,
          studentId: student.id,
          requestedBy: req.authUser!.userId,
          currentStatus: existingRec?.status || 'ABSENT',
          requestedStatus: parsed.data.requestedStatus,
          reason: parsed.data.reason,
          status: 'PENDING',
        })
        .returning();

      res.status(201).json({ request: created });
    } catch (error) {
      console.error('Create correction request error:', error);
      res.status(500).json({ error: 'Failed to submit attendance correction request.' });
    }
  }
);

router.patch(
  '/correction-requests/:id',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const parsed = z
        .object({
          status: z.enum(['APPROVED', 'REJECTED']),
          reviewNotes: z.string().trim().max(300).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid review decision.' });
        return;
      }

      const [reqRow] = await db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.id, id));
      if (!reqRow) {
        res.status(404).json({ error: 'Correction request not found.' });
        return;
      }

      const [session] = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, reqRow.sessionId));
      if (!session) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }

      const ctx = req.authUser!;
      const allowed =
        hasAnyRole(ctx.roles, ['ADMIN']) ||
        (hasAnyRole(ctx.roles, ['HOD']) && ctx.departmentId === session.departmentId) ||
        (ctx.facultyId && session.facultyId === ctx.facultyId) ||
        (hasAnyRole(ctx.roles, ['MENTOR']) &&
          (ctx.mentorAssignedSections ?? []).some(
            (a) => a.batchId === session.batchId && a.sectionId === session.sectionId
          ));

      if (!allowed) {
        res.status(403).json({ error: 'Not authorized to review this correction request.' });
        return;
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(attendanceCorrectionRequests)
          .set({
            status: parsed.data.status,
            reviewedBy: ctx.userId,
            reviewNotes: parsed.data.reviewNotes || null,
            reviewedAt: now,
          })
          .where(eq(attendanceCorrectionRequests.id, id));

        if (parsed.data.status === 'APPROVED') {
          const [existingRec] = await tx
            .select()
            .from(attendanceRecords)
            .where(
              and(
                eq(attendanceRecords.sessionId, reqRow.sessionId),
                eq(attendanceRecords.studentId, reqRow.studentId)
              )
            );

          let recId = existingRec?.id || null;
          if (existingRec) {
            await tx
              .update(attendanceRecords)
              .set({
                status: reqRow.requestedStatus,
                attendanceSource: hasAnyRole(ctx.roles, ['ADMIN']) ? 'ADMIN_CORRECTION' : 'MANUAL',
                markedBy: ctx.userId,
                updatedAt: now,
              })
              .where(eq(attendanceRecords.id, existingRec.id));
          } else {
            const [createdRec] = await tx
              .insert(attendanceRecords)
              .values({
                sessionId: reqRow.sessionId,
                studentId: reqRow.studentId,
                status: reqRow.requestedStatus,
                attendanceSource: 'MANUAL',
                markedAt: now,
                markedBy: ctx.userId,
              })
              .returning();
            recId = createdRec.id;
          }

          await tx.insert(attendanceAuditLogs).values({
            attendanceRecordId: recId,
            sessionId: reqRow.sessionId,
            studentId: reqRow.studentId,
            action: 'CORRECTION_REQUEST_APPROVED',
            previousStatus: reqRow.currentStatus,
            newStatus: reqRow.requestedStatus,
            reason: `Approved student request: ${reqRow.reason}${parsed.data.reviewNotes ? ` (${parsed.data.reviewNotes})` : ''}`,
            performedBy: ctx.userId,
            performedByEmail: ctx.email,
            performedByRole: ctx.primaryRole,
          });
        }
      });

      await createNotification({
        userId: reqRow.requestedBy,
        title: `Attendance Correction ${parsed.data.status}`,
        message: `Your attendance request for ${session.subjectCode} (${session.sessionDate}) was ${parsed.data.status.toLowerCase()}.`,
        category: 'ATTENDANCE',
      });

      res.json({ message: `Correction request ${parsed.data.status.toLowerCase()}.` });
    } catch (error) {
      console.error('Review correction request error:', error);
      res.status(500).json({ error: 'Failed to process correction request.' });
    }
  }
);

// ===========================================================================
// 5. FACULTY, MENTOR, HOD & ADMIN ANALYTICS OVERVIEWS
// ===========================================================================

router.get(
  '/faculty/overview',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const allAssignments = await db
        .select({
          id: facultyAssignments.id,
          facultyId: facultyAssignments.facultyId,
          batchId: facultyAssignments.batchId,
          batchName: batches.batchName,
          sectionId: facultyAssignments.sectionId,
          sectionName: sections.sectionName,
          semesterNumber: semesters.semesterNumber,
          subjectCode: facultyAssignments.subjectCode,
          subjectName: facultyAssignments.subjectName,
          academicYear: facultyAssignments.academicYear,
        })
        .from(facultyAssignments)
        .innerJoin(batches, eq(facultyAssignments.batchId, batches.id))
        .innerJoin(sections, eq(facultyAssignments.sectionId, sections.id))
        .innerJoin(semesters, eq(facultyAssignments.semesterId, semesters.id))
        .where(eq(facultyAssignments.status, 'ACTIVE'));

      const assignments = hasAnyRole(ctx.roles, ['ADMIN'])
        ? allAssignments
        : allAssignments.filter((a) => a.facultyId === ctx.facultyId);

      const allSessions = await db
        .select({
          id: classSessions.id,
          facultyId: classSessions.facultyId,
          departmentId: classSessions.departmentId,
          subjectCode: classSessions.subjectCode,
          subjectName: classSessions.subjectName,
          batchId: classSessions.batchId,
          batchName: batches.batchName,
          sectionId: classSessions.sectionId,
          sectionName: sections.sectionName,
          sessionDate: classSessions.sessionDate,
          startTime: classSessions.startTime,
          status: classSessions.status,
        })
        .from(classSessions)
        .innerJoin(batches, eq(classSessions.batchId, batches.id))
        .innerJoin(sections, eq(classSessions.sectionId, sections.id))
        .orderBy(desc(classSessions.sessionDate), desc(classSessions.startTime));

      const mySessions = hasAnyRole(ctx.roles, ['ADMIN'])
        ? allSessions
        : allSessions.filter((s) => s.facultyId === ctx.facultyId);

      const todayStr = new Date().toISOString().slice(0, 10);
      const sessionsWithCounts = await Promise.all(
        mySessions.map(async (s) => ({
          ...s,
          counts: await computeSessionCounts(s.id),
        }))
      );

      const activeSessions = sessionsWithCounts.filter((s) => s.status === 'ACTIVE');
      const completedSessions = sessionsWithCounts.filter((s) => s.status === 'CLOSED');
      const todaysSessions = sessionsWithCounts.filter((s) => s.sessionDate === todayStr);
      const totalAttendanceRecorded = sessionsWithCounts.reduce(
        (acc, s) => acc + s.counts.presentCount + s.counts.lateCount + s.counts.odCount,
        0
      );

      // Compute shortage students across faculty's assigned sections
      const assignedSectionIds = Array.from(new Set(assignments.map((a) => a.sectionId)));
      const policy = await getDepartmentPolicy(ctx.departmentId);
      const shortageStudents: Array<{
        studentId: string;
        registerNumber: string;
        fullName: string;
        sectionName: string;
        percentage: number;
        attended: number;
        conducted: number;
        classesNeededForTarget: number | null;
      }> = [];

      if (assignedSectionIds.length > 0) {
        const classStudents = await db
          .select({
            id: students.id,
            registerNumber: students.registerNumber,
            fullName: students.fullName,
            departmentId: students.departmentId,
            sectionName: sections.sectionName,
          })
          .from(students)
          .innerJoin(sections, eq(students.sectionId, sections.id))
          .where(inArray(students.sectionId, assignedSectionIds));

        for (const st of classStudents) {
          const an = await buildStudentAnalytics(st.id, st.departmentId);
          if (an.overall.applicableTotal > 0 && an.overall.category !== 'SAFE') {
            shortageStudents.push({
              studentId: st.id,
              registerNumber: st.registerNumber,
              fullName: st.fullName,
              sectionName: st.sectionName,
              percentage: an.overall.percentage,
              attended: an.overall.attendedEffective,
              conducted: an.overall.applicableTotal,
              classesNeededForTarget: an.overall.classesNeededForTarget,
            });
          }
        }
      }

      res.json({
        policy,
        metrics: {
          assignedClassesCount: assignments.length,
          todaysSessionsCount: todaysSessions.length,
          activeSessionsCount: activeSessions.length,
          completedSessionsCount: completedSessions.length,
          totalAttendanceRecorded,
          shortageCount: shortageStudents.filter((s) => s.percentage < policy.minimumAttendancePercentage).length,
        },
        assignments,
        activeSessions,
        recentSessions: sessionsWithCounts.slice(0, 15),
        shortageStudents: shortageStudents.sort((a, b) => a.percentage - b.percentage),
      });
    } catch (error) {
      console.error('Faculty attendance overview error:', error);
      res.status(500).json({ error: 'Failed to load faculty attendance overview.' });
    }
  }
);

async function getScopedMentorStudents(req: AuthRequest) {
  const ctx = req.authUser!;
  const allStudents = await db
    .select({
      id: students.id,
      registerNumber: students.registerNumber,
      fullName: students.fullName,
      institutionalEmail: students.institutionalEmail,
      departmentId: students.departmentId,
      batchId: students.batchId,
      batchName: batches.batchName,
      sectionId: students.sectionId,
      sectionName: sections.sectionName,
      currentSemester: students.currentSemester,
    })
    .from(students)
    .innerJoin(batches, eq(students.batchId, batches.id))
    .innerJoin(sections, eq(students.sectionId, sections.id))
    .orderBy(asc(students.registerNumber));

  if (hasAnyRole(ctx.roles, ['ADMIN'])) return allStudents;
  const assigned = ctx.mentorAssignedSections ?? [];
  return allStudents.filter((st) =>
    assigned.some((a) => a.batchId === st.batchId && a.sectionId === st.sectionId)
  );
}

router.get(
  '/mentor/overview',
  requireAuth,
  requireRoles('MENTOR', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const policy = await getDepartmentPolicy(ctx.departmentId);
      const scopedStudents = await getScopedMentorStudents(req);

      const studentSummaries = await Promise.all(
        scopedStudents.map(async (st) => {
          const an = await buildStudentAnalytics(st.id, st.departmentId);
          return {
            ...st,
            overall: an.overall,
            subjects: an.subjects,
          };
        })
      );

      const avgPct =
        studentSummaries.length > 0
          ? Math.round(
              (studentSummaries.reduce((sum, s) => sum + s.overall.percentage, 0) /
                studentSummaries.length) *
                10
            ) / 10
          : 0;

      const belowThreshold = studentSummaries.filter((s) => s.overall.category === 'SHORTAGE');
      const approachingThreshold = studentSummaries.filter((s) => s.overall.category === 'WARNING');

      // Subject aggregates across mentored students
      const subjAgg = new Map<string, { subjectCode: string; subjectName: string; pctSum: number; count: number; conducted: number }>();
      for (const st of studentSummaries) {
        for (const sub of st.subjects) {
          const cur = subjAgg.get(sub.subjectCode) ?? {
            subjectCode: sub.subjectCode,
            subjectName: sub.subjectName,
            pctSum: 0,
            count: 0,
            conducted: sub.applicableTotal,
          };
          cur.pctSum += sub.percentage;
          cur.count += 1;
          cur.conducted = Math.max(cur.conducted, sub.applicableTotal);
          subjAgg.set(sub.subjectCode, cur);
        }
      }

      const subjectSummary = Array.from(subjAgg.values()).map((v) => ({
        subjectCode: v.subjectCode,
        subjectName: v.subjectName,
        sessionsConducted: v.conducted,
        averagePercentage: v.count > 0 ? Math.round((v.pctSum / v.count) * 10) / 10 : 0,
      }));

      res.json({
        policy,
        metrics: {
          assignedStudentsCount: studentSummaries.length,
          averageAttendancePercentage: avgPct,
          shortageCount: belowThreshold.length,
          warningCount: approachingThreshold.length,
        },
        students: studentSummaries,
        shortageList: belowThreshold.sort((a, b) => a.overall.percentage - b.overall.percentage),
        warningList: approachingThreshold.sort((a, b) => a.overall.percentage - b.overall.percentage),
        subjectSummary,
      });
    } catch (error) {
      console.error('Mentor attendance overview error:', error);
      res.status(500).json({ error: 'Failed to load mentor attendance overview.' });
    }
  }
);

router.get(
  '/mentor/students',
  requireAuth,
  requireRoles('MENTOR', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const scopedStudents = await getScopedMentorStudents(req);
      const items = await Promise.all(
        scopedStudents.map(async (st) => {
          const an = await buildStudentAnalytics(st.id, st.departmentId);
          return { ...st, overall: an.overall, subjects: an.subjects };
        })
      );
      res.json({ items });
    } catch (error) {
      console.error('Mentor students attendance error:', error);
      res.status(500).json({ error: 'Failed to load student attendance list.' });
    }
  }
);

router.get(
  '/mentor/shortage',
  requireAuth,
  requireRoles('MENTOR', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const policy = await getDepartmentPolicy(req.authUser!.departmentId);
      const scopedStudents = await getScopedMentorStudents(req);
      const items = [];
      for (const st of scopedStudents) {
        const an = await buildStudentAnalytics(st.id, st.departmentId);
        if (an.overall.category !== 'SAFE') {
          items.push({ ...st, overall: an.overall, subjects: an.subjects });
        }
      }
      res.json({
        policy,
        items: items.sort((a, b) => a.overall.percentage - b.overall.percentage),
      });
    } catch (error) {
      console.error('Mentor shortage report error:', error);
      res.status(500).json({ error: 'Failed to load attendance shortage report.' });
    }
  }
);

router.get(
  '/mentor/student/:studentId',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const studentId = String(req.params.studentId);
      const [st] = await db.select().from(students).where(eq(students.id, studentId));
      if (!st) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const ctx = req.authUser!;
      const allowed =
        hasAnyRole(ctx.roles, ['ADMIN']) ||
        (hasAnyRole(ctx.roles, ['HOD']) && ctx.departmentId === st.departmentId) ||
        (hasAnyRole(ctx.roles, ['MENTOR']) &&
          (ctx.mentorAssignedSections ?? []).some(
            (a) => a.batchId === st.batchId && a.sectionId === st.sectionId
          ));

      if (!allowed) {
        res.status(403).json({ error: 'You are not assigned to this student’s class.' });
        return;
      }

      const analytics = await buildStudentAnalytics(st.id, st.departmentId);
      res.json({ student: st, ...analytics });
    } catch (error) {
      console.error('Mentor student detail attendance error:', error);
      res.status(500).json({ error: 'Failed to load student attendance breakdown.' });
    }
  }
);

router.get(
  '/hod/overview',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const policy = await getDepartmentPolicy(ctx.departmentId);

      const allStudents = await db
        .select({
          id: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          departmentId: students.departmentId,
          programmeCode: programmes.programmeCode,
          batchName: batches.batchName,
          sectionName: sections.sectionName,
        })
        .from(students)
        .innerJoin(programmes, eq(students.programmeId, programmes.id))
        .innerJoin(batches, eq(students.batchId, batches.id))
        .innerJoin(sections, eq(students.sectionId, sections.id));

      const deptStudents = hasAnyRole(ctx.roles, ['ADMIN'])
        ? allStudents
        : allStudents.filter((s) => s.departmentId === ctx.departmentId);

      const studentAn = await Promise.all(
        deptStudents.map(async (st) => ({
          ...st,
          analytics: await buildStudentAnalytics(st.id, st.departmentId),
        }))
      );

      const evaluated = studentAn.filter((s) => s.analytics.overall.applicableTotal > 0);
      const deptAvg =
        evaluated.length > 0
          ? Math.round(
              (evaluated.reduce((acc, s) => acc + s.analytics.overall.percentage, 0) /
                evaluated.length) *
                10
            ) / 10
          : 0;

      // Group by section & batch
      const secMap = new Map<string, { label: string; sum: number; count: number; shortages: number }>();
      for (const s of evaluated) {
        const label = `${s.batchName} · Sec ${s.sectionName}`;
        const cur = secMap.get(label) ?? { label, sum: 0, count: 0, shortages: 0 };
        cur.sum += s.analytics.overall.percentage;
        cur.count += 1;
        if (s.analytics.overall.category === 'SHORTAGE') cur.shortages += 1;
        secMap.set(label, cur);
      }

      const sectionBreakdown = Array.from(secMap.values()).map((v) => ({
        label: v.label,
        averagePercentage: Math.round((v.sum / v.count) * 10) / 10,
        studentCount: v.count,
        shortageCount: v.shortages,
      }));

      // Faculty session stats
      const sessions = await db
        .select({
          id: classSessions.id,
          facultyId: classSessions.facultyId,
          facultyName: faculty.fullName,
          subjectCode: classSessions.subjectCode,
          subjectName: classSessions.subjectName,
          status: classSessions.status,
          departmentId: classSessions.departmentId,
        })
        .from(classSessions)
        .innerJoin(faculty, eq(classSessions.facultyId, faculty.id));

      const deptSessions = hasAnyRole(ctx.roles, ['ADMIN'])
        ? sessions
        : sessions.filter((s) => s.departmentId === ctx.departmentId);

      const facMap = new Map<string, { facultyName: string; totalSessions: number; closedSessions: number; activeSessions: number }>();
      for (const s of deptSessions) {
        const cur = facMap.get(s.facultyId) ?? {
          facultyName: s.facultyName,
          totalSessions: 0,
          closedSessions: 0,
          activeSessions: 0,
        };
        cur.totalSessions += 1;
        if (s.status === 'CLOSED') cur.closedSessions += 1;
        if (s.status === 'ACTIVE') cur.activeSessions += 1;
        facMap.set(s.facultyId, cur);
      }

      const shortageStudents = evaluated
        .filter((s) => s.analytics.overall.category === 'SHORTAGE')
        .map((s) => ({
          studentId: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          batchName: s.batchName,
          sectionName: s.sectionName,
          percentage: s.analytics.overall.percentage,
          attended: s.analytics.overall.attendedEffective,
          conducted: s.analytics.overall.applicableTotal,
          classesNeededForTarget: s.analytics.overall.classesNeededForTarget,
        }))
        .sort((a, b) => a.percentage - b.percentage);

      res.json({
        policy,
        metrics: {
          departmentAveragePercentage: deptAvg,
          totalSessions: deptSessions.length,
          activeSessions: deptSessions.filter((s) => s.status === 'ACTIVE').length,
          evaluatedStudents: evaluated.length,
          shortageStudentsCount: shortageStudents.length,
        },
        sectionBreakdown,
        facultyStats: Array.from(facMap.values()),
        shortageStudents,
      });
    } catch (error) {
      console.error('HOD attendance overview error:', error);
      res.status(500).json({ error: 'Failed to load HOD attendance analytics.' });
    }
  }
);

router.get(
  '/hod/department-summary',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    // Alias returning structured subject + programme summary for HOD Department page
    try {
      const ctx = req.authUser!;
      const sessions = await db
        .select({
          id: classSessions.id,
          subjectCode: classSessions.subjectCode,
          subjectName: classSessions.subjectName,
          programmeCode: programmes.programmeCode,
          batchName: batches.batchName,
          sectionName: sections.sectionName,
          status: classSessions.status,
          departmentId: classSessions.departmentId,
        })
        .from(classSessions)
        .innerJoin(programmes, eq(classSessions.programmeId, programmes.id))
        .innerJoin(batches, eq(classSessions.batchId, batches.id))
        .innerJoin(sections, eq(classSessions.sectionId, sections.id));

      const deptSessions = hasAnyRole(ctx.roles, ['ADMIN'])
        ? sessions
        : sessions.filter((s) => s.departmentId === ctx.departmentId);

      const subjMap = new Map<string, { subjectCode: string; subjectName: string; sessionsCount: number; pctSum: number }>();
      for (const s of deptSessions.filter((x) => x.status !== 'CANCELLED')) {
        const c = await computeSessionCounts(s.id);
        const cur = subjMap.get(s.subjectCode) ?? {
          subjectCode: s.subjectCode,
          subjectName: s.subjectName,
          sessionsCount: 0,
          pctSum: 0,
        };
        cur.sessionsCount += 1;
        cur.pctSum += c.percentage;
        subjMap.set(s.subjectCode, cur);
      }

      res.json({
        subjects: Array.from(subjMap.values()).map((v) => ({
          subjectCode: v.subjectCode,
          subjectName: v.subjectName,
          sessionsCount: v.sessionsCount,
          averagePercentage:
            v.sessionsCount > 0 ? Math.round((v.pctSum / v.sessionsCount) * 10) / 10 : 0,
        })),
      });
    } catch (error) {
      console.error('HOD department summary error:', error);
      res.status(500).json({ error: 'Failed to load department subject summary.' });
    }
  }
);

// ===========================================================================
// 6. ADMIN ATTENDANCE OVERVIEW, POLICIES & AUDIT LOGS
// ===========================================================================

router.get('/admin/overview', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
  try {
    const allSessions = await db.select().from(classSessions);
    const allRecords = await db.select().from(attendanceRecords);
    const allScans = await db
      .select()
      .from(attendanceScanEvents)
      .orderBy(desc(attendanceScanEvents.scannedAt))
      .limit(100);
    const recentAudits = await db
      .select()
      .from(attendanceAuditLogs)
      .orderBy(desc(attendanceAuditLogs.performedAt))
      .limit(20);
    const policy = await getDepartmentPolicy(null);

    res.json({
      policy,
      metrics: {
        totalSessions: allSessions.length,
        activeSessions: allSessions.filter((s) => s.status === 'ACTIVE').length,
        completedSessions: allSessions.filter((s) => s.status === 'CLOSED').length,
        totalRecords: allRecords.length,
        successfulScans: allScans.filter((e) => e.result === 'SUCCESS').length,
        failedScans: allScans.filter((e) => e.result === 'REJECTED').length,
      },
      recentScans: allScans.slice(0, 20),
      recentAudits,
    });
  } catch (error) {
    console.error('Admin attendance overview error:', error);
    res.status(500).json({ error: 'Failed to load admin attendance overview.' });
  }
});

router.get('/admin/policies', requireAuth, requireRoles('ADMIN', 'HOD'), async (req: AuthRequest, res) => {
  try {
    const items = await db
      .select({
        policy: attendancePolicies,
        departmentCode: departments.departmentCode,
        departmentName: departments.departmentName,
      })
      .from(attendancePolicies)
      .innerJoin(departments, eq(attendancePolicies.departmentId, departments.id));

    res.json({
      items: items.map((i) => ({
        ...i.policy,
        departmentCode: i.departmentCode,
        departmentName: i.departmentName,
      })),
    });
  } catch (error) {
    console.error('Get attendance policies error:', error);
    res.status(500).json({ error: 'Failed to load attendance policies.' });
  }
});

const updatePolicySchema = z.object({
  departmentId: z.string().uuid(),
  minimumAttendancePercentage: z.coerce.number().int().min(50).max(95),
  warningThresholdPercentage: z.coerce.number().int().min(55).max(98),
  qrRotationSeconds: z.coerce.number().int().min(10).max(120),
  qrTokenValiditySeconds: z.coerce.number().int().min(15).max(180),
  defaultAttendanceWindowMinutes: z.coerce.number().int().min(1).max(60),
  lateAttendanceEnabled: z.boolean(),
  lateThresholdMinutes: z.coerce.number().int().min(1).max(60),
  mentorCorrectionEnabled: z.boolean(),
  studentCorrectionRequestEnabled: z.boolean(),
  geofencingEnabled: z.boolean(),
  geofenceLatitude: z.string().trim().nullable().optional(),
  geofenceLongitude: z.string().trim().nullable().optional(),
  geofenceRadiusMeters: z.coerce.number().int().min(25).max(2000),
  odAttendancePolicy: z.enum(['COUNT_AS_PRESENT', 'EXCLUDE_FROM_DENOMINATOR', 'COUNT_AS_ABSENT']),
  excusedAttendancePolicy: z.enum(['EXCLUDE_FROM_DENOMINATOR', 'COUNT_AS_PRESENT']),
});

router.put('/admin/policies', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const parsed = updatePolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid policy settings.' });
      return;
    }

    const d = parsed.data;
    if (d.qrTokenValiditySeconds < d.qrRotationSeconds) {
      res.status(400).json({
        error: 'QR token validity seconds must be greater than or equal to the rotation interval.',
      });
      return;
    }
    if (d.warningThresholdPercentage < d.minimumAttendancePercentage) {
      res.status(400).json({
        error: 'Warning threshold must be greater than or equal to the minimum attendance threshold.',
      });
      return;
    }

    const [prev] = await db
      .select()
      .from(attendancePolicies)
      .where(eq(attendancePolicies.departmentId, d.departmentId));

    const [saved] = await db
      .insert(attendancePolicies)
      .values({
        ...d,
        geofenceLatitude: d.geofenceLatitude || null,
        geofenceLongitude: d.geofenceLongitude || null,
        updatedBy: req.authUser!.userId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: attendancePolicies.departmentId,
        set: {
          minimumAttendancePercentage: d.minimumAttendancePercentage,
          warningThresholdPercentage: d.warningThresholdPercentage,
          qrRotationSeconds: d.qrRotationSeconds,
          qrTokenValiditySeconds: d.qrTokenValiditySeconds,
          defaultAttendanceWindowMinutes: d.defaultAttendanceWindowMinutes,
          lateAttendanceEnabled: d.lateAttendanceEnabled,
          lateThresholdMinutes: d.lateThresholdMinutes,
          mentorCorrectionEnabled: d.mentorCorrectionEnabled,
          studentCorrectionRequestEnabled: d.studentCorrectionRequestEnabled,
          geofencingEnabled: d.geofencingEnabled,
          geofenceLatitude: d.geofenceLatitude || null,
          geofenceLongitude: d.geofenceLongitude || null,
          geofenceRadiusMeters: d.geofenceRadiusMeters,
          odAttendancePolicy: d.odAttendancePolicy,
          excusedAttendancePolicy: d.excusedAttendancePolicy,
          updatedBy: req.authUser!.userId,
          updatedAt: new Date(),
        },
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'ATTENDANCE_POLICY_UPDATED',
      entityType: 'ATTENDANCE_POLICY',
      entityId: saved.id,
      oldValues: prev ? { ...prev } : undefined,
      newValues: { ...saved },
      ipAddress: getClientIp(req),
    });

    res.json({ policy: saved, message: 'Department attendance policy updated and audited.' });
  } catch (error) {
    console.error('Update attendance policy error:', error);
    res.status(500).json({ error: 'Failed to update attendance policy.' });
  }
});

router.get(
  '/admin/audit-logs',
  requireAuth,
  requireRoles('ADMIN', 'HOD'),
  async (_req, res) => {
    try {
      const items = await db
        .select({
          id: attendanceAuditLogs.id,
          sessionId: attendanceAuditLogs.sessionId,
          studentId: attendanceAuditLogs.studentId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          subjectCode: classSessions.subjectCode,
          subjectName: classSessions.subjectName,
          sessionDate: classSessions.sessionDate,
          action: attendanceAuditLogs.action,
          previousStatus: attendanceAuditLogs.previousStatus,
          newStatus: attendanceAuditLogs.newStatus,
          reason: attendanceAuditLogs.reason,
          performedByEmail: attendanceAuditLogs.performedByEmail,
          performedByRole: attendanceAuditLogs.performedByRole,
          performedAt: attendanceAuditLogs.performedAt,
        })
        .from(attendanceAuditLogs)
        .innerJoin(students, eq(attendanceAuditLogs.studentId, students.id))
        .innerJoin(classSessions, eq(attendanceAuditLogs.sessionId, classSessions.id))
        .orderBy(desc(attendanceAuditLogs.performedAt))
        .limit(150);

      res.json({ items });
    } catch (error) {
      console.error('Attendance audit logs error:', error);
      res.status(500).json({ error: 'Failed to load attendance audit logs.' });
    }
  }
);

// ===========================================================================
// 7. ATTENDANCE REPORT EXPORTS (XLSX & CSV, STRICTLY ROLE-SCOPED)
// ===========================================================================

router.get(
  '/reports/export',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
      const reportType = String(req.query.reportType || 'session').toLowerCase();

      const rows = await db
        .select({
          departmentCode: departments.departmentCode,
          academicYear: classSessions.academicYear,
          semesterNumber: semesters.semesterNumber,
          programmeCode: programmes.programmeCode,
          batchName: batches.batchName,
          batchId: classSessions.batchId,
          sectionName: sections.sectionName,
          sectionId: classSessions.sectionId,
          departmentId: classSessions.departmentId,
          facultyId: classSessions.facultyId,
          subjectCode: classSessions.subjectCode,
          subjectName: classSessions.subjectName,
          sessionDate: classSessions.sessionDate,
          startTime: classSessions.startTime,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          status: attendanceRecords.status,
          source: attendanceRecords.attendanceSource,
          markedAt: attendanceRecords.markedAt,
        })
        .from(attendanceRecords)
        .innerJoin(classSessions, eq(attendanceRecords.sessionId, classSessions.id))
        .innerJoin(students, eq(attendanceRecords.studentId, students.id))
        .innerJoin(departments, eq(classSessions.departmentId, departments.id))
        .innerJoin(programmes, eq(classSessions.programmeId, programmes.id))
        .innerJoin(batches, eq(classSessions.batchId, batches.id))
        .innerJoin(sections, eq(classSessions.sectionId, sections.id))
        .innerJoin(semesters, eq(classSessions.semesterId, semesters.id))
        .orderBy(desc(classSessions.sessionDate), asc(students.registerNumber));

      const scoped = rows.filter((r) => {
        if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
        if (hasAnyRole(ctx.roles, ['HOD']) && ctx.departmentId === r.departmentId) return true;
        if (ctx.facultyId && r.facultyId === ctx.facultyId) return true;
        if (
          hasAnyRole(ctx.roles, ['MENTOR']) &&
          (ctx.mentorAssignedSections ?? []).some(
            (a) => a.batchId === r.batchId && a.sectionId === r.sectionId
          )
        ) {
          return true;
        }
        return false;
      });

      const exportRows = scoped.map((r) => ({
        Department: r.departmentCode,
        'Academic Year': r.academicYear,
        Semester: `Sem ${r.semesterNumber}`,
        Programme: r.programmeCode,
        Batch: r.batchName,
        Section: r.sectionName,
        'Subject Code': r.subjectCode,
        Subject: r.subjectName,
        'Session Date': r.sessionDate,
        'Start Time': r.startTime,
        'Register Number': r.registerNumber,
        'Student Name': r.studentName,
        Status: r.status,
        Source: r.source,
        'Marked At': r.markedAt ? new Date(r.markedAt).toISOString() : '',
      }));

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(
        exportRows.length > 0
          ? exportRows
          : [{ Info: 'No authorized attendance records found for this scope.' }]
      );
      XLSX.utils.book_append_sheet(wb, ws, 'Attendance Report');

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
        action: 'ATTENDANCE_REPORT_EXPORTED',
        entityType: 'ATTENDANCE_REPORT',
        newValues: { format, reportType, rowCount: exportRows.length },
        ipAddress: getClientIp(req),
      });

      const filename = `studsrm-attendance-${reportType}.${format}`;
      if (format === 'csv') {
        const csv = XLSX.utils.sheet_to_csv(ws);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(csv);
      } else {
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(buf);
      }
    } catch (error) {
      console.error('Export attendance report error:', error);
      res.status(500).json({ error: 'Failed to export attendance report.' });
    }
  }
);

export default router;
