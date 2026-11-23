import { Router } from 'express';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicCalculationSnapshots,
  academicDiscrepancyRequests,
  academicPolicies,
  academicRecordAuditLogs,
  batches,
  departments,
  faculty,
  facultyAssignments,
  gradeScales,
  internalAssessments,
  internalMarks,
  mentorAssignments,
  programmes,
  sections,
  semesters,
  semesterResults,
  students,
  users,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { createNotification, writeAuditLog } from '../audit.ts';
import { hasAnyRole } from '../../utils/rbac.ts';
import {
  calculateNormalizedAssessmentScore,
  sanitizeSpreadsheetCell,
  validateGradeAgainstScale,
  validateInternalMarkValue,
  type MarkStatus,
} from '../../utils/academicEngine.ts';
import {
  buildStudentAcademicProfile,
  canFacultyManageSubjectScope,
  canViewStudentAcademics,
  getAcademicPolicy,
  getActiveGradeScaleForProgramme,
  recordCalculationSnapshots,
  writeAcademicAudit,
} from './academicsHelpers.ts';
import academicImportsRouter from './academicImports.ts';

const router = Router();

// Mount dedicated separate import engines (Internal Marks Upload & Semester Results Upload)
router.use('/', academicImportsRouter);

// ---------------------------------------------------------------------------
// 1. Internal Assessments Management (CLA-1, CLA-2, Task 1–3, Custom)
// ---------------------------------------------------------------------------

router.get('/assessments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authUser!;
    const semesterId = String(req.query.semesterId || '').trim();
    const sectionId = String(req.query.sectionId || '').trim();
    const subjectCode = String(req.query.subjectCode || '').trim();
    const status = String(req.query.status || '').trim();

    const rows = await db
      .select({
        id: internalAssessments.id,
        departmentId: internalAssessments.departmentId,
        programmeId: internalAssessments.programmeId,
        batchId: internalAssessments.batchId,
        batchName: batches.batchName,
        semesterId: internalAssessments.semesterId,
        semesterNumber: semesters.semesterNumber,
        sectionId: internalAssessments.sectionId,
        sectionName: sections.sectionName,
        academicYear: internalAssessments.academicYear,
        subjectCode: internalAssessments.subjectCode,
        subjectName: internalAssessments.subjectName,
        assessmentCode: internalAssessments.assessmentCode,
        assessmentName: internalAssessments.assessmentName,
        assessmentType: internalAssessments.assessmentType,
        maxMarks: internalAssessments.maxMarks,
        weightage: internalAssessments.weightage,
        assessmentDate: internalAssessments.assessmentDate,
        publicationStatus: internalAssessments.publicationStatus,
        reviewNotes: internalAssessments.reviewNotes,
        publishedAt: internalAssessments.publishedAt,
        createdAt: internalAssessments.createdAt,
        updatedAt: internalAssessments.updatedAt,
      })
      .from(internalAssessments)
      .innerJoin(batches, eq(internalAssessments.batchId, batches.id))
      .innerJoin(semesters, eq(internalAssessments.semesterId, semesters.id))
      .innerJoin(sections, eq(internalAssessments.sectionId, sections.id))
      .orderBy(desc(internalAssessments.createdAt));

    let facultyScopes: Array<{ sectionId: string; subjectCode: string }> = [];
    if (ctx.facultyId && hasAnyRole(ctx.roles, ['FACULTY']) && !hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])) {
      const fas = await db
        .select({ sectionId: facultyAssignments.sectionId, subjectCode: facultyAssignments.subjectCode })
        .from(facultyAssignments)
        .where(and(eq(facultyAssignments.facultyId, ctx.facultyId), eq(facultyAssignments.status, 'ACTIVE')));
      facultyScopes = fas.filter(
        (f): f is { sectionId: string; subjectCode: string } => Boolean(f.subjectCode)
      );
    }

    const filtered = rows.filter((a) => {
      if (semesterId && a.semesterId !== semesterId) return false;
      if (sectionId && a.sectionId !== sectionId) return false;
      if (subjectCode && a.subjectCode !== subjectCode) return false;
      if (status && a.publicationStatus !== status) return false;

      if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
      if (hasAnyRole(ctx.roles, ['HOD'])) return a.departmentId === ctx.departmentId;
      if (hasAnyRole(ctx.roles, ['STUDENT'])) {
        return (
          (a.publicationStatus === 'PUBLISHED' || a.publicationStatus === 'LOCKED') &&
          a.departmentId === ctx.departmentId
        );
      }
      if (hasAnyRole(ctx.roles, ['MENTOR'])) {
        const mentorSec = (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === a.sectionId);
        const facSec = facultyScopes.some(
          (f) => f.sectionId === a.sectionId && f.subjectCode === a.subjectCode
        );
        return mentorSec || facSec;
      }
      if (hasAnyRole(ctx.roles, ['FACULTY'])) {
        return facultyScopes.some(
          (f) => f.sectionId === a.sectionId && f.subjectCode === a.subjectCode
        );
      }
      return false;
    });

    res.json({ items: filtered });
  } catch (error) {
    console.error('List assessments error:', error);
    res.status(500).json({ error: 'Failed to load internal assessments.' });
  }
});

const createAssessmentSchema = z.object({
  sectionId: z.string().uuid(),
  semesterId: z.string().uuid(),
  subjectCode: z.string().min(2).max(30),
  subjectName: z.string().min(2).max(150),
  academicYear: z.string().min(4).max(20).default('2025-2026'),
  assessmentCode: z.string().min(2).max(30),
  assessmentName: z.string().min(2).max(120),
  assessmentType: z.enum(['CLA', 'TASK', 'LAB', 'QUIZ', 'OTHER']).default('CLA'),
  maxMarks: z.number().positive().max(500),
  weightage: z.number().min(0).max(100),
  assessmentDate: z.string().optional().nullable(),
});

router.post(
  '/assessments',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = createAssessmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid assessment payload.' });
        return;
      }

      const d = parsed.data;
      const ctx = req.authUser!;

      const [sec] = await db
        .select({
          id: sections.id,
          batchId: sections.batchId,
          departmentId: sections.departmentId,
          programmeId: batches.programmeId,
        })
        .from(sections)
        .innerJoin(batches, eq(sections.batchId, batches.id))
        .where(eq(sections.id, d.sectionId));

      if (!sec) {
        res.status(404).json({ error: 'Selected section not found.' });
        return;
      }

      const canManage =
        hasAnyRole(ctx.roles, ['ADMIN', 'HOD']) ||
        (await canFacultyManageSubjectScope(req, {
          sectionId: d.sectionId,
          subjectCode: d.subjectCode,
          semesterId: d.semesterId,
        }));

      if (!canManage) {
        res.status(403).json({ error: 'You are not assigned to manage internal assessments for this subject and section.' });
        return;
      }

      const [created] = await db
        .insert(internalAssessments)
        .values({
          departmentId: sec.departmentId,
          programmeId: sec.programmeId,
          batchId: sec.batchId,
          semesterId: d.semesterId,
          sectionId: d.sectionId,
          academicYear: d.academicYear,
          subjectCode: d.subjectCode.trim().toUpperCase(),
          subjectName: d.subjectName.trim(),
          assessmentCode: d.assessmentCode.trim().toUpperCase(),
          assessmentName: d.assessmentName.trim(),
          assessmentType: d.assessmentType,
          maxMarks: d.maxMarks,
          weightage: d.weightage,
          assessmentDate: d.assessmentDate || new Date().toISOString().slice(0, 10),
          publicationStatus: 'DRAFT',
          createdBy: ctx.userId,
        })
        .returning();

      await writeAcademicAudit({
        recordType: 'INTERNAL_ASSESSMENT',
        recordId: created.id,
        action: 'CREATE_ASSESSMENT',
        newValue: created,
        reason: `Created assessment ${created.assessmentCode} (${created.subjectCode})`,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
      });

      res.status(201).json({ assessment: created });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to create assessment.';
      if (msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('duplicate')) {
        res.status(409).json({ error: 'An assessment with this code already exists for this subject and section.' });
        return;
      }
      console.error('Create assessment error:', error);
      res.status(500).json({ error: 'Failed to create internal assessment.' });
    }
  }
);

router.get('/assessments/:assessmentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const assessmentId = String(req.params.assessmentId);
    const [assessment] = await db
      .select()
      .from(internalAssessments)
      .where(eq(internalAssessments.id, assessmentId));

    if (!assessment) {
      res.status(404).json({ error: 'Assessment not found.' });
      return;
    }

    const sectionStudents = await db
      .select({
        id: students.id,
        registerNumber: students.registerNumber,
        fullName: students.fullName,
      })
      .from(students)
      .where(and(eq(students.sectionId, assessment.sectionId), eq(students.enrollmentStatus, 'ACTIVE')))
      .orderBy(asc(students.registerNumber));

    const existingMarks = await db
      .select()
      .from(internalMarks)
      .where(eq(internalMarks.assessmentId, assessmentId));

    const markMap = new Map(existingMarks.map((m) => [m.studentId, m]));

    const roster = sectionStudents.map((st) => {
      const m = markMap.get(st.id);
      return {
        studentId: st.id,
        registerNumber: st.registerNumber,
        fullName: st.fullName,
        markId: m?.id ?? null,
        obtainedMarks: m?.obtainedMarks ?? null,
        normalizedScore: m?.normalizedScore ?? null,
        status: m?.status ?? 'NOT_ENTERED',
        remarks: m?.remarks ?? null,
        version: m?.version ?? 0,
        updatedAt: m?.updatedAt ?? null,
      };
    });

    res.json({ assessment, roster });
  } catch (error) {
    console.error('Get assessment error:', error);
    res.status(500).json({ error: 'Failed to load assessment details.' });
  }
});

const updateAssessmentSchema = z.object({
  assessmentName: z.string().min(2).max(120).optional(),
  maxMarks: z.number().positive().max(500).optional(),
  weightage: z.number().min(0).max(100).optional(),
  assessmentDate: z.string().optional().nullable(),
  publicationStatus: z
    .enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'REJECTED', 'LOCKED'])
    .optional(),
  reviewNotes: z.string().max(500).optional().nullable(),
  reason: z.string().max(300).optional(),
});

router.put(
  '/assessments/:assessmentId',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const assessmentId = String(req.params.assessmentId);
      const parsed = updateAssessmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(internalAssessments)
        .where(eq(internalAssessments.id, assessmentId));

      if (!existing) {
        res.status(404).json({ error: 'Assessment not found.' });
        return;
      }

      const ctx = req.authUser!;
      const isHodOrAdmin = hasAnyRole(ctx.roles, ['HOD', 'ADMIN']);

      if (existing.publicationStatus === 'LOCKED' && !hasAnyRole(ctx.roles, ['ADMIN'])) {
        res.status(403).json({ error: 'This assessment is locked. Only Admin can unlock or alter locked assessments.' });
        return;
      }

      const nextStatus = parsed.data.publicationStatus;
      if (nextStatus && ['UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'REJECTED', 'LOCKED'].includes(nextStatus)) {
        if (!isHodOrAdmin) {
          res.status(403).json({ error: 'Only HOD or Admin can approve, reject, publish, or lock assessments.' });
          return;
        }
      }

      if (!isHodOrAdmin) {
        const canManage = await canFacultyManageSubjectScope(req, {
          sectionId: existing.sectionId,
          subjectCode: existing.subjectCode,
        });
        if (!canManage) {
          res.status(403).json({ error: 'Forbidden: Not assigned to this assessment.' });
          return;
        }
      }

      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.assessmentName !== undefined) updates.assessmentName = parsed.data.assessmentName.trim();
      if (parsed.data.maxMarks !== undefined) updates.maxMarks = parsed.data.maxMarks;
      if (parsed.data.weightage !== undefined) updates.weightage = parsed.data.weightage;
      if (parsed.data.assessmentDate !== undefined) updates.assessmentDate = parsed.data.assessmentDate;
      if (parsed.data.reviewNotes !== undefined) updates.reviewNotes = parsed.data.reviewNotes;
      if (nextStatus) {
        updates.publicationStatus = nextStatus;
        if (['APPROVED', 'PUBLISHED', 'REJECTED', 'UNDER_REVIEW'].includes(nextStatus)) {
          updates.reviewedBy = ctx.userId;
          updates.reviewedAt = new Date();
        }
        if (nextStatus === 'PUBLISHED') {
          updates.publishedAt = new Date();
        }
      }

      const [updated] = await db
        .update(internalAssessments)
        .set(updates)
        .where(eq(internalAssessments.id, assessmentId))
        .returning();

      await writeAcademicAudit({
        recordType: 'INTERNAL_ASSESSMENT',
        recordId: updated.id,
        action: nextStatus ? `STATUS_${nextStatus}` : 'UPDATE_ASSESSMENT',
        previousValue: { publicationStatus: existing.publicationStatus, maxMarks: existing.maxMarks, weightage: existing.weightage },
        newValue: { publicationStatus: updated.publicationStatus, maxMarks: updated.maxMarks, weightage: updated.weightage },
        reason: parsed.data.reason || parsed.data.reviewNotes || `Updated assessment ${updated.assessmentCode}`,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
      });

      // Notify students when published
      if (nextStatus === 'PUBLISHED' && existing.publicationStatus !== 'PUBLISHED') {
        const sectionStudents = await db
          .select({ userId: students.userId })
          .from(students)
          .where(eq(students.sectionId, existing.sectionId));
        for (const st of sectionStudents) {
          if (st.userId) {
            await createNotification({
              userId: st.userId,
              title: `Internal Marks Published — ${existing.subjectCode}`,
              message: `${existing.assessmentName} (${existing.assessmentCode}) marks for ${existing.subjectName} are now published.`,
              category: 'ACADEMICS',
            });
          }
        }
      }

      res.json({ assessment: updated });
    } catch (error) {
      console.error('Update assessment error:', error);
      res.status(500).json({ error: 'Failed to update assessment.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 2. Internal Marks Entry, Submission & Audited Post-Publication Corrections
// ---------------------------------------------------------------------------

router.get('/internal-marks', requireAuth, async (req: AuthRequest, res) => {
  try {
    const assessmentId = String(req.query.assessmentId || '').trim();
    const subjectCode = String(req.query.subjectCode || '').trim();
    const sectionId = String(req.query.sectionId || '').trim();

    if (assessmentId) {
      const [assessment] = await db
        .select()
        .from(internalAssessments)
        .where(eq(internalAssessments.id, assessmentId));
      if (!assessment) {
        res.status(404).json({ error: 'Assessment not found.' });
        return;
      }

      const sectionStudents = await db
        .select({
          id: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
        })
        .from(students)
        .where(and(eq(students.sectionId, assessment.sectionId), eq(students.enrollmentStatus, 'ACTIVE')))
        .orderBy(asc(students.registerNumber));

      const marks = await db
        .select()
        .from(internalMarks)
        .where(eq(internalMarks.assessmentId, assessmentId));
      const mMap = new Map(marks.map((m) => [m.studentId, m]));

      res.json({
        assessment,
        items: sectionStudents.map((st) => {
          const m = mMap.get(st.id);
          return {
            studentId: st.id,
            registerNumber: st.registerNumber,
            fullName: st.fullName,
            markId: m?.id ?? null,
            obtainedMarks: m?.obtainedMarks ?? null,
            normalizedScore: m?.normalizedScore ?? null,
            status: m?.status ?? 'NOT_ENTERED',
            remarks: m?.remarks ?? null,
            version: m?.version ?? 0,
          };
        }),
      });
      return;
    }

    // Subject + Section matrix view
    const allAssessments = await db
      .select()
      .from(internalAssessments)
      .orderBy(asc(internalAssessments.subjectCode), asc(internalAssessments.assessmentCode));

    const filteredAssessments = allAssessments.filter((a) => {
      if (subjectCode && a.subjectCode !== subjectCode) return false;
      if (sectionId && a.sectionId !== sectionId) return false;
      return true;
    });

    res.json({ assessments: filteredAssessments });
  } catch (error) {
    console.error('Get internal marks error:', error);
    res.status(500).json({ error: 'Failed to load internal marks.' });
  }
});

router.get('/internal-marks/student/:studentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const studentId = String(req.params.studentId);
    const [st] = await db.select().from(students).where(eq(students.id, studentId));
    if (!st) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const allowed = await canViewStudentAcademics(req, st);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: You do not have permission to view this student’s internal marks.' });
      return;
    }

    const publishedOnly = hasAnyRole(req.authUser!.roles, ['STUDENT']) && !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD', 'MENTOR', 'FACULTY']);
    const profile = await buildStudentAcademicProfile(studentId, { publishedOnly });
    res.json({ student: profile?.student, internalMarks: profile?.internalMarks, policy: profile?.policy });
  } catch (error) {
    console.error('Student internal marks error:', error);
    res.status(500).json({ error: 'Failed to load student internal marks.' });
  }
});

const bulkInternalMarksSchema = z.object({
  assessmentId: z.string().uuid(),
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        obtainedMarks: z.number().nullable().optional(),
        status: z.enum(['MARKED', 'NOT_ENTERED', 'ABSENT', 'EXEMPTED', 'WITHHELD']).default('MARKED'),
        remarks: z.string().max(300).nullable().optional(),
      })
    )
    .min(1),
});

router.post(
  '/internal-marks',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = bulkInternalMarksSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid marks payload.' });
        return;
      }

      const { assessmentId, entries } = parsed.data;
      const [assessment] = await db
        .select()
        .from(internalAssessments)
        .where(eq(internalAssessments.id, assessmentId));

      if (!assessment) {
        res.status(404).json({ error: 'Assessment not found.' });
        return;
      }

      const ctx = req.authUser!;
      const canManage =
        hasAnyRole(ctx.roles, ['ADMIN', 'HOD']) ||
        (await canFacultyManageSubjectScope(req, {
          sectionId: assessment.sectionId,
          subjectCode: assessment.subjectCode,
        }));

      if (!canManage) {
        res.status(403).json({ error: 'You are not assigned to enter marks for this subject and section.' });
        return;
      }

      if (['PUBLISHED', 'LOCKED'].includes(assessment.publicationStatus)) {
        res.status(409).json({
          error: `Assessment is ${assessment.publicationStatus}. Use the audited post-publication correction endpoint instead.`,
        });
        return;
      }

      const sectionStudents = await db
        .select({ id: students.id })
        .from(students)
        .where(eq(students.sectionId, assessment.sectionId));
      const validStudentIds = new Set(sectionStudents.map((s) => s.id));

      // Validate every row strictly before persisting
      const errors: string[] = [];
      const validated: Array<{
        studentId: string;
        obtainedMarks: number | null;
        normalizedScore: number | null;
        status: MarkStatus;
        remarks: string | null;
      }> = [];

      for (const e of entries) {
        if (!validStudentIds.has(e.studentId)) {
          errors.push(`Student ${e.studentId} is not enrolled in this assessment's section.`);
          continue;
        }

        const v = validateInternalMarkValue(e.obtainedMarks ?? null, assessment.maxMarks, e.status);
        if (!v.valid) {
          errors.push(v.error || 'Invalid mark value.');
          continue;
        }
        const finalStatus = e.status as MarkStatus;
        const finalMarks = finalStatus === 'MARKED' ? v.numericValue : null;
        const norm = calculateNormalizedAssessmentScore(
          finalMarks,
          assessment.maxMarks,
          assessment.weightage,
          finalStatus
        );

        validated.push({
          studentId: e.studentId,
          obtainedMarks: finalMarks,
          normalizedScore: norm.normalizedScore,
          status: finalStatus,
          remarks: e.remarks ?? null,
        });
      }

      if (errors.length > 0) {
        res.status(400).json({ error: errors[0], details: errors });
        return;
      }

      let savedCount = 0;
      for (const row of validated) {
        const [existing] = await db
          .select()
          .from(internalMarks)
          .where(
            and(
              eq(internalMarks.studentId, row.studentId),
              eq(internalMarks.assessmentId, assessment.id)
            )
          );

        if (existing) {
          await db
            .update(internalMarks)
            .set({
              obtainedMarks: row.obtainedMarks,
              normalizedScore: row.normalizedScore,
              status: row.status,
              remarks: row.remarks,
              updatedBy: ctx.userId,
              updatedAt: new Date(),
              version: existing.version + 1,
            })
            .where(eq(internalMarks.id, existing.id));
        } else {
          await db.insert(internalMarks).values({
            studentId: row.studentId,
            assessmentId: assessment.id,
            subjectCode: assessment.subjectCode,
            obtainedMarks: row.obtainedMarks,
            normalizedScore: row.normalizedScore,
            status: row.status,
            remarks: row.remarks,
            enteredBy: ctx.userId,
            updatedBy: ctx.userId,
            version: 1,
          });
        }
        savedCount += 1;
      }

      await writeAcademicAudit({
        recordType: 'INTERNAL_MARK',
        recordId: assessment.id,
        action: 'BULK_DRAFT_UPSERT',
        newValue: { assessmentCode: assessment.assessmentCode, savedCount },
        reason: `Saved ${savedCount} draft internal mark entries for ${assessment.subjectCode} ${assessment.assessmentCode}`,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
      });

      res.json({ ok: true, savedCount });
    } catch (error) {
      console.error('Bulk save internal marks error:', error);
      res.status(500).json({ error: 'Failed to save internal marks.' });
    }
  }
);

router.post(
  '/internal-marks/submit',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const assessmentId = String(req.body?.assessmentId || '').trim();
      if (!assessmentId) {
        res.status(400).json({ error: 'assessmentId is required.' });
        return;
      }

      const [assessment] = await db
        .select()
        .from(internalAssessments)
        .where(eq(internalAssessments.id, assessmentId));
      if (!assessment) {
        res.status(404).json({ error: 'Assessment not found.' });
        return;
      }

      const ctx = req.authUser!;
      const canManage =
        hasAnyRole(ctx.roles, ['ADMIN', 'HOD']) ||
        (await canFacultyManageSubjectScope(req, {
          sectionId: assessment.sectionId,
          subjectCode: assessment.subjectCode,
        }));
      if (!canManage) {
        res.status(403).json({ error: 'Forbidden: Not assigned to submit this assessment.' });
        return;
      }

      const policy = await getAcademicPolicy(assessment.departmentId);
      const nextStatus = policy.internalMarksApprovalRequired ? 'SUBMITTED' : 'PUBLISHED';

      const [updated] = await db
        .update(internalAssessments)
        .set({
          publicationStatus: nextStatus,
          publishedAt: nextStatus === 'PUBLISHED' ? new Date() : assessment.publishedAt,
          updatedAt: new Date(),
        })
        .where(eq(internalAssessments.id, assessmentId))
        .returning();

      await writeAcademicAudit({
        recordType: 'INTERNAL_ASSESSMENT',
        recordId: updated.id,
        action: 'SUBMIT_FOR_APPROVAL',
        previousValue: { publicationStatus: assessment.publicationStatus },
        newValue: { publicationStatus: nextStatus },
        reason: `Submitted ${assessment.assessmentCode} (${assessment.subjectCode}) for HOD approval.`,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
      });

      // Notify HOD when submitted for review
      if (nextStatus === 'SUBMITTED') {
        const hodUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, 'hod.cse@studsrm.edu'));
        for (const h of hodUsers) {
          await createNotification({
            userId: h.id,
            title: `Internal Marks Awaiting Approval — ${assessment.subjectCode}`,
            message: `${ctx.email} submitted ${assessment.assessmentName} (${assessment.assessmentCode}) for department review.`,
            category: 'APPROVAL',
          });
        }
      }

      res.json({ assessment: updated });
    } catch (error) {
      console.error('Submit internal marks error:', error);
      res.status(500).json({ error: 'Failed to submit internal marks.' });
    }
  }
);

const correctMarkSchema = z.object({
  obtainedMarks: z.number().nullable().optional(),
  status: z.enum(['MARKED', 'NOT_ENTERED', 'ABSENT', 'EXEMPTED', 'WITHHELD']),
  reason: z.string().min(5, 'A mandatory correction reason (min 5 characters) is required.').max(500),
});

router.post(
  '/internal-marks/:markId/correct',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const markId = String(req.params.markId);
      const parsed = correctMarkSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid correction payload.' });
        return;
      }

      const [existing] = await db.select().from(internalMarks).where(eq(internalMarks.id, markId));
      if (!existing) {
        res.status(404).json({ error: 'Internal mark record not found.' });
        return;
      }

      const [assessment] = await db
        .select()
        .from(internalAssessments)
        .where(eq(internalAssessments.id, existing.assessmentId));
      if (!assessment) {
        res.status(404).json({ error: 'Parent assessment not found.' });
        return;
      }

      const ctx = req.authUser!;
      const policy = await getAcademicPolicy(assessment.departmentId);
      const isAdminOrHod = hasAnyRole(ctx.roles, ['ADMIN', 'HOD']);
      const isMentorAllowed = hasAnyRole(ctx.roles, ['MENTOR']) && policy.mentorInternalCorrectionEnabled;

      if (assessment.publicationStatus === 'LOCKED' && !hasAnyRole(ctx.roles, ['ADMIN'])) {
        res.status(403).json({ error: 'Assessment is locked; only Admin can perform corrections.' });
        return;
      }

      if (!isAdminOrHod && !isMentorAllowed) {
        const canFac = await canFacultyManageSubjectScope(req, {
          sectionId: assessment.sectionId,
          subjectCode: assessment.subjectCode,
        });
        if (!canFac || !policy.internalMarksAllowPostPubCorrection) {
          res.status(403).json({ error: 'Post-publication mark correction is restricted by department policy.' });
          return;
        }
      }

      const v = validateInternalMarkValue(
        parsed.data.obtainedMarks ?? null,
        assessment.maxMarks,
        parsed.data.status
      );
      if (!v.valid) {
        res.status(400).json({ error: v.error });
        return;
      }

      const finalStatus = parsed.data.status as MarkStatus;
      const finalMarks = finalStatus === 'MARKED' ? v.numericValue : null;
      const norm = calculateNormalizedAssessmentScore(
        finalMarks,
        assessment.maxMarks,
        assessment.weightage,
        finalStatus,
        policy.absentInternalPolicy
      );

      const [updated] = await db
        .update(internalMarks)
        .set({
          obtainedMarks: finalMarks,
          normalizedScore: norm.normalizedScore,
          status: finalStatus,
          remarks: parsed.data.reason,
          updatedBy: ctx.userId,
          updatedAt: new Date(),
          version: existing.version + 1,
        })
        .where(eq(internalMarks.id, markId))
        .returning();

      await writeAcademicAudit({
        recordType: 'INTERNAL_MARK',
        recordId: updated.id,
        studentId: existing.studentId,
        action: 'POST_PUB_CORRECTION',
        previousValue: { obtainedMarks: existing.obtainedMarks, status: existing.status, version: existing.version },
        newValue: { obtainedMarks: updated.obtainedMarks, status: updated.status, version: updated.version },
        reason: parsed.data.reason,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, existing.studentId));
      if (st?.userId) {
        await createNotification({
          userId: st.userId,
          title: `Internal Mark Corrected — ${assessment.subjectCode}`,
          message: `${assessment.assessmentCode} mark was updated to ${finalMarks !== null ? finalMarks : finalStatus}. Reason: ${parsed.data.reason}`,
          category: 'ACADEMICS',
        });
      }

      res.json({ mark: updated });
    } catch (error) {
      console.error('Correct internal mark error:', error);
      res.status(500).json({ error: 'Failed to correct internal mark.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 3. Semester Results Management (Versioned, Never Silently Overwritten)
// ---------------------------------------------------------------------------

router.get('/semester-results', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authUser!;
    const semesterId = String(req.query.semesterId || '').trim();
    const batchId = String(req.query.batchId || '').trim();
    const sectionId = String(req.query.sectionId || '').trim();
    const registerNumber = String(req.query.registerNumber || '').trim().toUpperCase();

    const rows = await db
      .select({
        id: semesterResults.id,
        studentId: semesterResults.studentId,
        studentUserId: students.userId,
        registerNumber: students.registerNumber,
        studentName: students.fullName,
        departmentId: semesterResults.departmentId,
        batchId: semesterResults.batchId,
        batchName: batches.batchName,
        sectionId: semesterResults.sectionId,
        sectionName: sections.sectionName,
        semesterId: semesterResults.semesterId,
        semesterNumber: semesters.semesterNumber,
        academicYear: semesterResults.academicYear,
        examinationSession: semesterResults.examinationSession,
        subjectCode: semesterResults.subjectCode,
        subjectName: semesterResults.subjectName,
        subjectCategory: semesterResults.subjectCategory,
        credits: semesterResults.credits,
        grade: semesterResults.grade,
        gradePoint: semesterResults.gradePoint,
        resultStatus: semesterResults.resultStatus,
        sourceType: semesterResults.sourceType,
        publicationStatus: semesterResults.publicationStatus,
        officialSgpa: semesterResults.officialSgpa,
        officialCgpa: semesterResults.officialCgpa,
        version: semesterResults.version,
        isLatestVersion: semesterResults.isLatestVersion,
        publishedAt: semesterResults.publishedAt,
      })
      .from(semesterResults)
      .innerJoin(students, eq(semesterResults.studentId, students.id))
      .innerJoin(batches, eq(semesterResults.batchId, batches.id))
      .innerJoin(sections, eq(semesterResults.sectionId, sections.id))
      .innerJoin(semesters, eq(semesterResults.semesterId, semesters.id))
      .where(eq(semesterResults.isLatestVersion, true))
      .orderBy(asc(students.registerNumber), asc(semesters.semesterNumber), asc(semesterResults.subjectCode));

    const filtered = rows.filter((r) => {
      if (semesterId && r.semesterId !== semesterId) return false;
      if (batchId && r.batchId !== batchId) return false;
      if (sectionId && r.sectionId !== sectionId) return false;
      if (registerNumber && !r.registerNumber.toUpperCase().includes(registerNumber)) return false;

      if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
      if (hasAnyRole(ctx.roles, ['HOD'])) return r.departmentId === ctx.departmentId;
      if (hasAnyRole(ctx.roles, ['STUDENT'])) {
        return (
          r.studentUserId === ctx.userId &&
          (r.publicationStatus === 'PUBLISHED' || r.publicationStatus === 'LOCKED')
        );
      }
      if (hasAnyRole(ctx.roles, ['MENTOR'])) {
        return (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === r.sectionId);
      }
      if (hasAnyRole(ctx.roles, ['FACULTY'])) {
        return (ctx.facultyAssignedSections ?? []).some((s) => s.sectionId === r.sectionId);
      }
      return false;
    });

    res.json({ items: filtered });
  } catch (error) {
    console.error('List semester results error:', error);
    res.status(500).json({ error: 'Failed to load semester results.' });
  }
});

router.get('/semester-results/student/:studentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const studentId = String(req.params.studentId);
    const [st] = await db.select().from(students).where(eq(students.id, studentId));
    if (!st) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const allowed = await canViewStudentAcademics(req, st);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: Cannot access another student’s semester results.' });
      return;
    }

    const publishedOnly = hasAnyRole(req.authUser!.roles, ['STUDENT']) && !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD', 'MENTOR', 'FACULTY']);
    const profile = await buildStudentAcademicProfile(studentId, { publishedOnly });
    res.json({
      student: profile?.student,
      semesterResults: profile?.semesterResults,
      policy: profile?.policy,
    });
  } catch (error) {
    console.error('Student semester results error:', error);
    res.status(500).json({ error: 'Failed to load student semester results.' });
  }
});

const createSemesterResultSchema = z.object({
  studentId: z.string().uuid(),
  semesterId: z.string().uuid(),
  academicYear: z.string().min(4).max(20).default('2025-2026'),
  examinationSession: z.string().min(3).max(60),
  subjectCode: z.string().min(2).max(30),
  subjectName: z.string().min(2).max(160),
  subjectCategory: z.string().default('CORE'),
  credits: z.number().min(0).max(20),
  grade: z.string().min(1).max(10),
  resultStatus: z.enum(['PASS', 'FAIL', 'WITHHELD', 'ABSENT', 'INCOMPLETE', 'REVALUATION_PENDING', 'UPDATED']).optional(),
  officialSgpa: z.number().min(0).max(10).nullable().optional(),
  officialCgpa: z.number().min(0).max(10).nullable().optional(),
  publicationStatus: z.enum(['DRAFT', 'APPROVED', 'PUBLISHED', 'LOCKED']).default('PUBLISHED'),
});

router.post(
  '/semester-results',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = createSemesterResultSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid semester result payload.' });
        return;
      }

      const d = parsed.data;
      const ctx = req.authUser!;
      const [st] = await db.select().from(students).where(eq(students.id, d.studentId));
      if (!st) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const scale = await getActiveGradeScaleForProgramme(st.programmeId);
      const gradeCheck = validateGradeAgainstScale(d.grade, null, scale);
      if (!gradeCheck.valid || !gradeCheck.matched) {
        res.status(400).json({ error: gradeCheck.error || 'Invalid grade.' });
        return;
      }

      const [created] = await db
        .insert(semesterResults)
        .values({
          studentId: st.id,
          departmentId: st.departmentId,
          programmeId: st.programmeId,
          batchId: st.batchId,
          sectionId: st.sectionId,
          semesterId: d.semesterId,
          academicYear: d.academicYear,
          examinationSession: d.examinationSession.trim(),
          subjectCode: d.subjectCode.trim().toUpperCase(),
          subjectName: d.subjectName.trim(),
          subjectCategory: d.subjectCategory,
          credits: d.credits,
          grade: gradeCheck.matched.gradeCode,
          gradePoint: gradeCheck.matched.gradePoint,
          resultStatus: d.resultStatus ?? (gradeCheck.matched.isPass ? 'PASS' : 'FAIL'),
          sourceType: 'MANUAL_ENTRY',
          publicationStatus: d.publicationStatus,
          officialSgpa: d.officialSgpa ?? null,
          officialCgpa: d.officialCgpa ?? null,
          isLatestVersion: true,
          version: 1,
          importedBy: ctx.userId,
          publishedAt: d.publicationStatus === 'PUBLISHED' ? new Date() : null,
        })
        .returning();

      await recordCalculationSnapshots(st.id, ctx.userId);
      await writeAcademicAudit({
        recordType: 'SEMESTER_RESULT',
        recordId: created.id,
        studentId: st.id,
        action: 'MANUAL_RESULT_ENTRY',
        newValue: created,
        reason: `Manual semester result recorded for ${created.subjectCode} (${created.grade})`,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
      });

      res.status(201).json({ result: created });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('duplicate')) {
        res.status(409).json({ error: 'A result for this student, subject, and examination session already exists. Use the versioned correction endpoint to revise it.' });
        return;
      }
      console.error('Create semester result error:', error);
      res.status(500).json({ error: 'Failed to create semester result.' });
    }
  }
);

const correctResultSchema = z.object({
  grade: z.string().min(1).max(10),
  credits: z.number().min(0).max(20).optional(),
  resultStatus: z.enum(['PASS', 'FAIL', 'WITHHELD', 'ABSENT', 'INCOMPLETE', 'REVALUATION_PENDING', 'UPDATED']).optional(),
  officialSgpa: z.number().min(0).max(10).nullable().optional(),
  officialCgpa: z.number().min(0).max(10).nullable().optional(),
  reason: z.string().min(5, 'Correction/revaluation reason is mandatory.').max(500),
});

router.post(
  '/semester-results/:resultId/correct',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const resultId = String(req.params.resultId);
      const parsed = correctResultSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid correction payload.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(semesterResults)
        .where(eq(semesterResults.id, resultId));
      if (!existing) {
        res.status(404).json({ error: 'Semester result record not found.' });
        return;
      }

      const scale = await getActiveGradeScaleForProgramme(existing.programmeId);
      const gradeCheck = validateGradeAgainstScale(parsed.data.grade, null, scale);
      if (!gradeCheck.valid || !gradeCheck.matched) {
        res.status(400).json({ error: gradeCheck.error || 'Invalid grade.' });
        return;
      }

      const ctx = req.authUser!;

      // Mark previous version superseded without destructive overwrite
      await db
        .update(semesterResults)
        .set({ isLatestVersion: false, updatedAt: new Date() })
        .where(eq(semesterResults.id, existing.id));

      const [nextVersion] = await db
        .insert(semesterResults)
        .values({
          studentId: existing.studentId,
          departmentId: existing.departmentId,
          programmeId: existing.programmeId,
          batchId: existing.batchId,
          sectionId: existing.sectionId,
          semesterId: existing.semesterId,
          academicYear: existing.academicYear,
          examinationSession: existing.examinationSession,
          subjectCode: existing.subjectCode,
          subjectName: existing.subjectName,
          subjectCategory: existing.subjectCategory,
          credits: parsed.data.credits ?? existing.credits,
          grade: gradeCheck.matched.gradeCode,
          gradePoint: gradeCheck.matched.gradePoint,
          resultStatus: parsed.data.resultStatus ?? (gradeCheck.matched.isPass ? 'PASS' : 'FAIL'),
          sourceType: 'REVALUATION_CORRECTION',
          publicationStatus: 'PUBLISHED',
          officialSgpa: parsed.data.officialSgpa !== undefined ? parsed.data.officialSgpa : existing.officialSgpa,
          officialCgpa: parsed.data.officialCgpa !== undefined ? parsed.data.officialCgpa : existing.officialCgpa,
          previousVersionId: existing.id,
          isLatestVersion: true,
          version: existing.version + 1,
          importedBy: ctx.userId,
          publishedAt: new Date(),
        })
        .returning();

      await recordCalculationSnapshots(existing.studentId, ctx.userId);
      await writeAcademicAudit({
        recordType: 'SEMESTER_RESULT',
        recordId: nextVersion.id,
        studentId: existing.studentId,
        action: 'VERSIONED_CORRECTION',
        previousValue: { id: existing.id, grade: existing.grade, gradePoint: existing.gradePoint, version: existing.version },
        newValue: { id: nextVersion.id, grade: nextVersion.grade, gradePoint: nextVersion.gradePoint, version: nextVersion.version },
        reason: parsed.data.reason,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, existing.studentId));
      if (st?.userId) {
        await createNotification({
          userId: st.userId,
          title: `Semester Result Updated — ${existing.subjectCode}`,
          message: `Version ${nextVersion.version} published for ${existing.subjectName}: Grade ${nextVersion.grade}. Reason: ${parsed.data.reason}`,
          category: 'ACADEMICS',
        });
      }

      res.json({ result: nextVersion });
    } catch (error) {
      console.error('Correct semester result error:', error);
      res.status(500).json({ error: 'Failed to create corrected semester result version.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. Grading Scales & Academic Calculation Policies (Admin Governed)
// ---------------------------------------------------------------------------

router.get('/grading-scales', requireAuth, async (req: AuthRequest, res) => {
  try {
    const programmeId = String(req.query.programmeId || '').trim();
    const rows = await db
      .select({
        id: gradeScales.id,
        programmeId: gradeScales.programmeId,
        programmeCode: programmes.programmeCode,
        programmeName: programmes.programmeName,
        academicRegulation: gradeScales.academicRegulation,
        gradeCode: gradeScales.gradeCode,
        gradeName: gradeScales.gradeName,
        minimumScore: gradeScales.minimumScore,
        maximumScore: gradeScales.maximumScore,
        gradePoint: gradeScales.gradePoint,
        isPass: gradeScales.isPass,
        effectiveFrom: gradeScales.effectiveFrom,
        effectiveTo: gradeScales.effectiveTo,
        version: gradeScales.version,
        isActive: gradeScales.isActive,
      })
      .from(gradeScales)
      .innerJoin(programmes, eq(gradeScales.programmeId, programmes.id))
      .orderBy(desc(gradeScales.gradePoint));

    const filtered = programmeId ? rows.filter((r) => r.programmeId === programmeId) : rows;
    res.json({ items: filtered });
  } catch (error) {
    console.error('Get grade scales error:', error);
    res.status(500).json({ error: 'Failed to load grading scales.' });
  }
});

const gradeScaleSchema = z.object({
  programmeId: z.string().uuid(),
  academicRegulation: z.string().min(2).max(60).default('SRM-BTECH-R2021'),
  gradeCode: z.string().min(1).max(10),
  gradeName: z.string().min(2).max(60),
  minimumScore: z.number().min(0).max(100).nullable().optional(),
  maximumScore: z.number().min(0).max(100).nullable().optional(),
  gradePoint: z.number().min(0).max(10),
  isPass: z.boolean().default(true),
  isActive: z.boolean().default(true),
});

router.post('/grading-scales', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const parsed = gradeScaleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid grade scale entry.' });
      return;
    }

    const [created] = await db
      .insert(gradeScales)
      .values({
        ...parsed.data,
        gradeCode: parsed.data.gradeCode.trim().toUpperCase(),
        gradeName: parsed.data.gradeName.trim(),
      })
      .returning();

    await writeAcademicAudit({
      recordType: 'GRADE_SCALE',
      recordId: created.id,
      action: 'CREATE_GRADE_SCALE',
      newValue: created,
      reason: `Added grade ${created.gradeCode} (${created.gradePoint} pts) to ${created.academicRegulation}`,
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
    });

    res.status(201).json({ gradeScale: created });
  } catch (error) {
    console.error('Create grade scale error:', error);
    res.status(500).json({ error: 'Failed to create grade scale entry.' });
  }
});

router.put('/grading-scales/:id', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const [existing] = await db.select().from(gradeScales).where(eq(gradeScales.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Grade scale entry not found.' });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (req.body.gradeName !== undefined) updates.gradeName = String(req.body.gradeName).trim();
    if (req.body.minimumScore !== undefined) updates.minimumScore = req.body.minimumScore === null ? null : Number(req.body.minimumScore);
    if (req.body.maximumScore !== undefined) updates.maximumScore = req.body.maximumScore === null ? null : Number(req.body.maximumScore);
    if (req.body.gradePoint !== undefined) updates.gradePoint = Number(req.body.gradePoint);
    if (req.body.isPass !== undefined) updates.isPass = Boolean(req.body.isPass);
    if (req.body.isActive !== undefined) updates.isActive = Boolean(req.body.isActive);
    updates.version = existing.version + 1;

    const [updated] = await db.update(gradeScales).set(updates).where(eq(gradeScales.id, id)).returning();

    await writeAcademicAudit({
      recordType: 'GRADE_SCALE',
      recordId: updated.id,
      action: 'UPDATE_GRADE_SCALE',
      previousValue: existing,
      newValue: updated,
      reason: String(req.body.reason || `Updated grade scale ${updated.gradeCode}`),
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
    });

    res.json({ gradeScale: updated });
  } catch (error) {
    console.error('Update grade scale error:', error);
    res.status(500).json({ error: 'Failed to update grade scale.' });
  }
});

router.get('/policies', requireAuth, async (req: AuthRequest, res) => {
  try {
    const policy = await getAcademicPolicy(req.authUser?.departmentId);
    res.json({ policy });
  } catch (error) {
    console.error('Get academic policy error:', error);
    res.status(500).json({ error: 'Failed to load academic calculation policy.' });
  }
});

const updatePolicySchema = z.object({
  regulationCode: z.string().min(2).max(60).optional(),
  isConfigured: z.boolean().optional(),
  sgpaEnabled: z.boolean().optional(),
  cgpaEnabled: z.boolean().optional(),
  cgpaMethod: z.enum(['DIRECT_COURSE_WEIGHTED', 'SEMESTER_SGPA_WEIGHTED']).optional(),
  failedSubjectPolicy: z.enum(['INCLUDE_IN_DENOMINATOR', 'EXCLUDE_UNTIL_CLEARED']).optional(),
  repeatSubjectPolicy: z.enum(['LATEST_ATTEMPT', 'BEST_ATTEMPT']).optional(),
  absentInternalPolicy: z.enum(['TREAT_AS_ZERO', 'EXCLUDE_FROM_WEIGHT']).optional(),
  roundingDecimals: z.number().int().min(1).max(4).optional(),
  internalMarksApprovalRequired: z.boolean().optional(),
  internalMarksAllowPostPubCorrection: z.boolean().optional(),
  semesterResultsApprovalRequired: z.boolean().optional(),
  semesterResultsAllowPostPubCorrection: z.boolean().optional(),
  mentorInternalCorrectionEnabled: z.boolean().optional(),
  studentDiscrepancyEnabled: z.boolean().optional(),
  lowInternalThresholdPct: z.number().int().min(20).max(90).optional(),
  lowCgpaThreshold: z.number().min(3).max(9.5).optional(),
  sgpaDropAlertDelta: z.number().min(0.2).max(4).optional(),
  failCountHighRisk: z.number().int().min(1).max(10).optional(),
  reason: z.string().max(300).optional(),
});

router.put('/policies', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const parsed = updatePolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid policy settings.' });
      return;
    }

    const existing = await getAcademicPolicy(req.authUser?.departmentId);
    const { reason, ...fields } = parsed.data;

    let updated;
    if (existing.id) {
      [updated] = await db
        .update(academicPolicies)
        .set({
          ...fields,
          calculationVersion: existing.calculationVersion + 1,
          updatedBy: req.authUser!.userId,
          updatedAt: new Date(),
        })
        .where(eq(academicPolicies.id, existing.id))
        .returning();
    } else {
      const [cseDept] = await db.select().from(departments).limit(1);
      [updated] = await db
        .insert(academicPolicies)
        .values({
          departmentId: cseDept.id,
          ...fields,
          updatedBy: req.authUser!.userId,
        })
        .returning();
    }

    await writeAcademicAudit({
      recordType: 'ACADEMIC_POLICY',
      recordId: updated.id,
      action: 'UPDATE_CALCULATION_POLICY',
      previousValue: existing,
      newValue: updated,
      reason: reason || 'Updated academic calculation and governance policy',
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
    });

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'ACADEMIC_POLICY_UPDATED',
      entityType: 'ACADEMIC_POLICY',
      entityId: updated.id,
      newValues: updated as unknown as Record<string, unknown>,
      reason: reason || 'Academic policy updated',
      ipAddress: getClientIp(req),
    });

    res.json({ policy: updated });
  } catch (error) {
    console.error('Update academic policy error:', error);
    res.status(500).json({ error: 'Failed to update academic policy.' });
  }
});

// ---------------------------------------------------------------------------
// 5. SGPA / CGPA Calculations & Snapshots
// ---------------------------------------------------------------------------

router.get('/calculations/student/:studentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const studentId = String(req.params.studentId);
    const [st] = await db.select().from(students).where(eq(students.id, studentId));
    if (!st) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const allowed = await canViewStudentAcademics(req, st);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: Cannot access this student’s academic calculations.' });
      return;
    }

    const publishedOnly = hasAnyRole(req.authUser!.roles, ['STUDENT']) && !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD', 'MENTOR', 'FACULTY']);
    const profile = await buildStudentAcademicProfile(studentId, { publishedOnly });
    res.json({ profile });
  } catch (error) {
    console.error('Student calculations error:', error);
    res.status(500).json({ error: 'Failed to calculate student academic metrics.' });
  }
});

router.post(
  '/calculations/student/:studentId/recalculate',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const studentId = String(req.params.studentId);
      const profile = await recordCalculationSnapshots(studentId, req.authUser!.userId);
      if (!profile) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      await writeAcademicAudit({
        recordType: 'CALCULATION_SNAPSHOT',
        recordId: studentId,
        studentId,
        action: 'RECALCULATE_SGPA_CGPA',
        newValue: {
          calculatedCgpa: profile.semesterResults.calculatedCgpa,
          policyVersion: profile.policy.calculationVersion,
        },
        reason: String(req.body?.reason || 'Triggered SGPA/CGPA snapshot recalculation'),
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
      });

      res.json({ profile });
    } catch (error) {
      console.error('Recalculate error:', error);
      res.status(500).json({ error: 'Failed to recalculate student SGPA/CGPA.' });
    }
  }
);

router.get('/calculations/student/:studentId/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const studentId = String(req.params.studentId);
    const [st] = await db.select().from(students).where(eq(students.id, studentId));
    if (!st) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (!(await canViewStudentAcademics(req, st))) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const items = await db
      .select()
      .from(academicCalculationSnapshots)
      .where(eq(academicCalculationSnapshots.studentId, studentId))
      .orderBy(desc(academicCalculationSnapshots.calculatedAt))
      .limit(40);
    res.json({ items });
  } catch (error) {
    console.error('Calculation history error:', error);
    res.status(500).json({ error: 'Failed to load calculation history.' });
  }
});

// ---------------------------------------------------------------------------
// 6. Role-Specific Academic Analytics Dashboards
// ---------------------------------------------------------------------------

router.get('/analytics/student', requireAuth, requireRoles('STUDENT', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authUser!;
    let targetStudentId = String(req.query.studentId || '').trim();
    if (hasAnyRole(ctx.roles, ['STUDENT']) && !hasAnyRole(ctx.roles, ['ADMIN'])) {
      const [st] = await db.select().from(students).where(eq(students.userId, ctx.userId));
      if (!st) {
        res.status(404).json({ error: 'Student profile not found.' });
        return;
      }
      targetStudentId = st.id;
    }
    if (!targetStudentId) {
      const [st] = await db.select().from(students).limit(1);
      targetStudentId = st?.id ?? '';
    }
    if (!targetStudentId) {
      res.status(404).json({ error: 'No student profile found.' });
      return;
    }

    const profile = await buildStudentAcademicProfile(targetStudentId, { publishedOnly: true });
    if (!profile) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const discrepancies = await db
      .select()
      .from(academicDiscrepancyRequests)
      .where(eq(academicDiscrepancyRequests.studentId, targetStudentId))
      .orderBy(desc(academicDiscrepancyRequests.createdAt));

    res.json({ profile, discrepancies });
  } catch (error) {
    console.error('Student analytics error:', error);
    res.status(500).json({ error: 'Failed to load student academic analytics.' });
  }
});

router.get('/analytics/faculty', requireAuth, requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authUser!;
    const allAssignments = await db
      .select({
        id: facultyAssignments.id,
        facultyId: facultyAssignments.facultyId,
        facultyName: faculty.fullName,
        batchId: facultyAssignments.batchId,
        batchName: batches.batchName,
        sectionId: facultyAssignments.sectionId,
        sectionName: sections.sectionName,
        semesterId: facultyAssignments.semesterId,
        semesterNumber: semesters.semesterNumber,
        academicYear: facultyAssignments.academicYear,
        subjectCode: facultyAssignments.subjectCode,
        subjectName: facultyAssignments.subjectName,
      })
      .from(facultyAssignments)
      .innerJoin(faculty, eq(facultyAssignments.facultyId, faculty.id))
      .innerJoin(batches, eq(facultyAssignments.batchId, batches.id))
      .innerJoin(sections, eq(facultyAssignments.sectionId, sections.id))
      .innerJoin(semesters, eq(facultyAssignments.semesterId, semesters.id))
      .where(eq(facultyAssignments.status, 'ACTIVE'));

    const myAssignments = hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])
      ? allAssignments
      : allAssignments.filter((a) => a.facultyId === ctx.facultyId);

    const allAssessments = await db.select().from(internalAssessments).orderBy(desc(internalAssessments.updatedAt));
    const myAssessments = allAssessments.filter((a) =>
      myAssignments.some((ma) => ma.sectionId === a.sectionId && ma.subjectCode === a.subjectCode)
    );

    const assessmentIds = myAssessments.map((a) => a.id);
    const marksRows =
      assessmentIds.length > 0
        ? await db.select().from(internalMarks).where(inArray(internalMarks.assessmentId, assessmentIds))
        : [];

    const assessmentSummaries = myAssessments.map((a) => {
      const mList = marksRows.filter((m) => m.assessmentId === a.id);
      const marked = mList.filter((m) => m.status === 'MARKED' && m.obtainedMarks !== null);
      const avg =
        marked.length > 0
          ? Math.round((marked.reduce((acc, m) => acc + (m.obtainedMarks ?? 0), 0) / marked.length) * 10) / 10
          : null;
      const pct = avg !== null && a.maxMarks > 0 ? Math.round((avg / a.maxMarks) * 1000) / 10 : null;
      return {
        ...a,
        enteredCount: marked.length,
        absentCount: mList.filter((m) => m.status === 'ABSENT').length,
        averageMarks: avg,
        averagePercentage: pct,
      };
    });

    res.json({
      assignments: myAssignments,
      assessments: assessmentSummaries,
      metrics: {
        assignedSubjects: myAssignments.length,
        totalAssessments: myAssessments.length,
        draftAssessments: myAssessments.filter((a) => a.publicationStatus === 'DRAFT').length,
        pendingReviewAssessments: myAssessments.filter((a) =>
          ['SUBMITTED', 'UNDER_REVIEW'].includes(a.publicationStatus)
        ).length,
        publishedAssessments: myAssessments.filter((a) =>
          ['PUBLISHED', 'LOCKED'].includes(a.publicationStatus)
        ).length,
      },
    });
  } catch (error) {
    console.error('Faculty analytics error:', error);
    res.status(500).json({ error: 'Failed to load faculty academic analytics.' });
  }
});

router.get('/analytics/mentor', requireAuth, requireRoles('MENTOR', 'HOD', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const ctx = req.authUser!;
    const assignedSectionIds = hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])
      ? null
      : (ctx.mentorAssignedSections ?? []).map((s) => s.sectionId);

    const studentRows = await db
      .select({
        id: students.id,
        registerNumber: students.registerNumber,
        fullName: students.fullName,
        batchName: batches.batchName,
        sectionId: students.sectionId,
        sectionName: sections.sectionName,
        currentSemester: students.currentSemester,
      })
      .from(students)
      .innerJoin(batches, eq(students.batchId, batches.id))
      .innerJoin(sections, eq(students.sectionId, sections.id))
      .where(eq(students.enrollmentStatus, 'ACTIVE'))
      .orderBy(asc(students.registerNumber));

    const scopedStudents = assignedSectionIds
      ? studentRows.filter((s) => assignedSectionIds.includes(s.sectionId))
      : studentRows;

    const studentProfiles: Array<{
      studentId: string;
      registerNumber: string;
      fullName: string;
      batchName: string;
      sectionName: string;
      currentSemester: number;
      calculatedCgpa: number | null;
      officialCgpa: number | null;
      averageInternalPercentage: number | null;
      activeBacklogs: number;
      missingInternalMarks: number;
      riskLevel: string;
      riskReasons: string[];
      semesters: Array<{ semesterNumber: number; sgpa: number | null }>;
    }> = [];
    const CONCURRENCY = 6;
    for (let i = 0; i < scopedStudents.length; i += CONCURRENCY) {
      const chunk = scopedStudents.slice(i, i + CONCURRENCY);
      const built = await Promise.all(
        chunk.map((s) => buildStudentAcademicProfile(s.id, { publishedOnly: false }))
      );
      chunk.forEach((s, idx) => {
        const p = built[idx];
        if (p) {
          studentProfiles.push({
            studentId: s.id,
            registerNumber: s.registerNumber,
            fullName: s.fullName,
            batchName: s.batchName,
            sectionName: s.sectionName,
            currentSemester: s.currentSemester,
            calculatedCgpa: p.semesterResults.calculatedCgpa,
            officialCgpa: p.semesterResults.officialCgpa,
            averageInternalPercentage: p.internalMarks.averagePercentage,
            activeBacklogs: p.semesterResults.activeBacklogs,
            missingInternalMarks: p.internalMarks.missingMarksCount,
            riskLevel: p.risk.level,
            riskReasons: p.risk.factors,
            semesters: p.semesterResults.semesters.map((sm) => ({
              semesterNumber: sm.semesterNumber,
              sgpa: sm.sgpa,
            })),
          });
        }
      });
    }

    const cgpas = studentProfiles.map((p) => p.calculatedCgpa).filter((v): v is number => v !== null);
    const avgCgpa = cgpas.length > 0 ? Math.round((cgpas.reduce((a, b) => a + b, 0) / cgpas.length) * 100) / 100 : null;
    const highRisk = studentProfiles.filter((p) => p.riskLevel === 'HIGH');
    const moderateRisk = studentProfiles.filter((p) => p.riskLevel === 'MODERATE');

    res.json({
      metrics: {
        menteeCount: studentProfiles.length,
        averageCgpa: avgCgpa,
        highRiskCount: highRisk.length,
        moderateRiskCount: moderateRisk.length,
        studentsWithBacklogs: studentProfiles.filter((p) => p.activeBacklogs > 0).length,
      },
      students: studentProfiles,
      atRiskShortlist: [...highRisk, ...moderateRisk],
    });
  } catch (error) {
    console.error('Mentor analytics error:', error);
    res.status(500).json({ error: 'Failed to load mentor academic analytics.' });
  }
});

router.get('/analytics/hod', requireAuth, requireRoles('HOD', 'ADMIN'), async (_req, res) => {
  try {
    const [allStudents, allAssessments, pendingDiscrepancies] = await Promise.all([
      db
        .select({
          id: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          batchName: batches.batchName,
          sectionName: sections.sectionName,
        })
        .from(students)
        .innerJoin(batches, eq(students.batchId, batches.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .where(eq(students.enrollmentStatus, 'ACTIVE')),
      db
        .select({
          id: internalAssessments.id,
          subjectCode: internalAssessments.subjectCode,
          subjectName: internalAssessments.subjectName,
          assessmentCode: internalAssessments.assessmentCode,
          assessmentName: internalAssessments.assessmentName,
          maxMarks: internalAssessments.maxMarks,
          weightage: internalAssessments.weightage,
          sectionName: sections.sectionName,
          batchName: batches.batchName,
          publicationStatus: internalAssessments.publicationStatus,
          updatedAt: internalAssessments.updatedAt,
        })
        .from(internalAssessments)
        .innerJoin(sections, eq(internalAssessments.sectionId, sections.id))
        .innerJoin(batches, eq(internalAssessments.batchId, batches.id))
        .orderBy(desc(internalAssessments.updatedAt)),
      db
        .select()
        .from(academicDiscrepancyRequests)
        .where(inArray(academicDiscrepancyRequests.status, ['SUBMITTED', 'UNDER_REVIEW'])),
    ]);

    const profiles: Array<{
      studentId: string;
      registerNumber: string;
      fullName: string;
      batchName: string;
      sectionName: string;
      calculatedCgpa: number | null;
      averageInternalPercentage: number | null;
      activeBacklogs: number;
      riskLevel: string;
      riskReasons: string[];
    }> = [];
    const gradeCounter = new Map<string, number>();
    const sectionCgpaMap = new Map<string, number[]>();

    const CONCURRENCY = 6;
    for (let i = 0; i < allStudents.length; i += CONCURRENCY) {
      const chunk = allStudents.slice(i, i + CONCURRENCY);
      const built = await Promise.all(
        chunk.map((s) => buildStudentAcademicProfile(s.id, { publishedOnly: false }))
      );
      chunk.forEach((s, idx) => {
        const p = built[idx];
        if (!p) return;
        profiles.push({
          studentId: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          batchName: s.batchName,
          sectionName: s.sectionName,
          calculatedCgpa: p.semesterResults.calculatedCgpa,
          averageInternalPercentage: p.internalMarks.averagePercentage,
          activeBacklogs: p.semesterResults.activeBacklogs,
          riskLevel: p.risk.level,
          riskReasons: p.risk.factors,
        });

        if (p.semesterResults.calculatedCgpa !== null) {
          const key = `${s.batchName} · Sec ${s.sectionName}`;
          const arr = sectionCgpaMap.get(key) ?? [];
          arr.push(p.semesterResults.calculatedCgpa);
          sectionCgpaMap.set(key, arr);
        }

        for (const g of p.semesterResults.gradeDistribution) {
          gradeCounter.set(g.grade, (gradeCounter.get(g.grade) ?? 0) + g.count);
        }
      });
    }

    const cgpas = profiles.map((p) => p.calculatedCgpa).filter((v): v is number => v !== null);
    const deptAvgCgpa =
      cgpas.length > 0 ? Math.round((cgpas.reduce((a, b) => a + b, 0) / cgpas.length) * 100) / 100 : null;

    res.json({
      metrics: {
        totalStudents: profiles.length,
        departmentAverageCgpa: deptAvgCgpa,
        highRiskStudents: profiles.filter((p) => p.riskLevel === 'HIGH').length,
        pendingAssessmentApprovals: allAssessments.filter((a) =>
          ['SUBMITTED', 'UNDER_REVIEW'].includes(a.publicationStatus)
        ).length,
        openDiscrepancies: pendingDiscrepancies.length,
      },
      pendingAssessments: allAssessments.filter((a) =>
        ['SUBMITTED', 'UNDER_REVIEW'].includes(a.publicationStatus)
      ),
      allAssessments,
      sectionComparison: Array.from(sectionCgpaMap.entries()).map(([section, vals]) => ({
        section,
        averageCgpa: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100,
        studentCount: vals.length,
      })),
      gradeDistribution: Array.from(gradeCounter.entries()).map(([grade, count]) => ({ grade, count })),
      students: profiles,
    });
  } catch (error) {
    console.error('HOD analytics error:', error);
    res.status(500).json({ error: 'Failed to load HOD academic analytics.' });
  }
});

router.get('/analytics/admin', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
  try {
    const [policy, scales, assessmentsList, resultsList, openDiscrepancies, auditEntries] = await Promise.all([
      getAcademicPolicy(),
      db.select().from(gradeScales),
      db.select().from(internalAssessments),
      db.select().from(semesterResults).where(eq(semesterResults.isLatestVersion, true)),
      db.select().from(academicDiscrepancyRequests).where(inArray(academicDiscrepancyRequests.status, ['SUBMITTED', 'UNDER_REVIEW'])),
      db.select().from(academicRecordAuditLogs).orderBy(desc(academicRecordAuditLogs.performedAt)).limit(20),
    ]);

    res.json({
      metrics: {
        activeGradeScaleRows: scales.filter((s) => s.isActive).length,
        totalAssessments: assessmentsList.length,
        publishedAssessments: assessmentsList.filter((a) => ['PUBLISHED', 'LOCKED'].includes(a.publicationStatus)).length,
        publishedSemesterResults: resultsList.filter((r) => ['PUBLISHED', 'LOCKED'].includes(r.publicationStatus)).length,
        openDiscrepancies: openDiscrepancies.length,
        calculationPolicyVersion: policy.calculationVersion,
      },
      policy,
      recentAudit: auditEntries,
    });
  } catch (error) {
    console.error('Admin analytics error:', error);
    res.status(500).json({ error: 'Failed to load Admin academic overview.' });
  }
});

// ---------------------------------------------------------------------------
// 7. Student Discrepancy Request Workflow
// ---------------------------------------------------------------------------

const createDiscrepancySchema = z.object({
  semesterId: z.string().uuid(),
  academicYear: z.string().default('2025-2026'),
  subjectCode: z.string().min(2).max(30),
  subjectName: z.string().min(2).max(150),
  requestType: z.enum(['INTERNAL_MARK', 'SEMESTER_RESULT']),
  assessmentId: z.string().uuid().optional().nullable(),
  semesterResultId: z.string().uuid().optional().nullable(),
  description: z.string().min(10, 'Please explain the discrepancy in at least 10 characters.').max(1000),
});

router.post('/discrepancies', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const parsed = createDiscrepancySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid discrepancy payload.' });
      return;
    }

    const [st] = await db.select().from(students).where(eq(students.userId, req.authUser!.userId));
    if (!st) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const policy = await getAcademicPolicy(st.departmentId);
    if (!policy.studentDiscrepancyEnabled) {
      res.status(403).json({ error: 'Student discrepancy requests are currently disabled by department policy.' });
      return;
    }

    const [created] = await db
      .insert(academicDiscrepancyRequests)
      .values({
        studentId: st.id,
        academicYear: parsed.data.academicYear,
        semesterId: parsed.data.semesterId,
        subjectCode: parsed.data.subjectCode.trim().toUpperCase(),
        subjectName: parsed.data.subjectName.trim(),
        assessmentId: parsed.data.assessmentId ?? null,
        semesterResultId: parsed.data.semesterResultId ?? null,
        requestType: parsed.data.requestType,
        description: parsed.data.description.trim(),
        status: 'SUBMITTED',
      })
      .returning();

    await writeAcademicAudit({
      recordType: 'DISCREPANCY_REQUEST',
      recordId: created.id,
      studentId: st.id,
      action: 'SUBMIT_DISCREPANCY',
      newValue: created,
      reason: `Student submitted ${created.requestType} discrepancy for ${created.subjectCode}`,
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: 'STUDENT',
    });

    res.status(201).json({ discrepancy: created });
  } catch (error) {
    console.error('Create discrepancy error:', error);
    res.status(500).json({ error: 'Failed to submit discrepancy request.' });
  }
});

router.get('/discrepancies/my-requests', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const [st] = await db.select().from(students).where(eq(students.userId, req.authUser!.userId));
    if (!st) {
      res.json({ items: [] });
      return;
    }
    const items = await db
      .select()
      .from(academicDiscrepancyRequests)
      .where(eq(academicDiscrepancyRequests.studentId, st.id))
      .orderBy(desc(academicDiscrepancyRequests.createdAt));
    res.json({ items });
  } catch (error) {
    console.error('My discrepancies error:', error);
    res.status(500).json({ error: 'Failed to load discrepancy requests.' });
  }
});

router.get(
  '/discrepancies/assigned',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rows = await db
        .select({
          id: academicDiscrepancyRequests.id,
          studentId: academicDiscrepancyRequests.studentId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          sectionId: students.sectionId,
          sectionName: sections.sectionName,
          batchName: batches.batchName,
          academicYear: academicDiscrepancyRequests.academicYear,
          semesterId: academicDiscrepancyRequests.semesterId,
          semesterNumber: semesters.semesterNumber,
          subjectCode: academicDiscrepancyRequests.subjectCode,
          subjectName: academicDiscrepancyRequests.subjectName,
          requestType: academicDiscrepancyRequests.requestType,
          description: academicDiscrepancyRequests.description,
          status: academicDiscrepancyRequests.status,
          reviewComment: academicDiscrepancyRequests.reviewComment,
          createdAt: academicDiscrepancyRequests.createdAt,
          resolvedAt: academicDiscrepancyRequests.resolvedAt,
        })
        .from(academicDiscrepancyRequests)
        .innerJoin(students, eq(academicDiscrepancyRequests.studentId, students.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .innerJoin(batches, eq(students.batchId, batches.id))
        .innerJoin(semesters, eq(academicDiscrepancyRequests.semesterId, semesters.id))
        .orderBy(desc(academicDiscrepancyRequests.createdAt));

      const filtered = rows.filter((r) => {
        if (hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])) return true;
        if (hasAnyRole(ctx.roles, ['MENTOR'])) {
          return (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === r.sectionId);
        }
        return (ctx.facultyAssignedSections ?? []).some((s) => s.sectionId === r.sectionId);
      });

      res.json({ items: filtered });
    } catch (error) {
      console.error('Assigned discrepancies error:', error);
      res.status(500).json({ error: 'Failed to load discrepancy queue.' });
    }
  }
);

router.patch(
  '/discrepancies/:requestId/review',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const requestId = String(req.params.requestId);
      const status = String(req.body?.status || '').toUpperCase();
      const reviewComment = String(req.body?.reviewComment || '').trim();

      if (!['UNDER_REVIEW', 'RESOLVED', 'REJECTED', 'CLOSED'].includes(status)) {
        res.status(400).json({ error: 'Invalid review status.' });
        return;
      }
      if (!reviewComment) {
        res.status(400).json({ error: 'A review comment is required.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(academicDiscrepancyRequests)
        .where(eq(academicDiscrepancyRequests.id, requestId));
      if (!existing) {
        res.status(404).json({ error: 'Discrepancy request not found.' });
        return;
      }

      const [updated] = await db
        .update(academicDiscrepancyRequests)
        .set({
          status,
          reviewComment,
          reviewedBy: req.authUser!.userId,
          resolvedAt: ['RESOLVED', 'REJECTED', 'CLOSED'].includes(status) ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(academicDiscrepancyRequests.id, requestId))
        .returning();

      await writeAcademicAudit({
        recordType: 'DISCREPANCY_REQUEST',
        recordId: updated.id,
        studentId: existing.studentId,
        action: `REVIEW_${status}`,
        previousValue: { status: existing.status },
        newValue: { status: updated.status, reviewComment },
        reason: reviewComment,
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, existing.studentId));
      if (st?.userId) {
        await createNotification({
          userId: st.userId,
          title: `Discrepancy ${status} — ${existing.subjectCode}`,
          message: reviewComment,
          category: 'ACADEMICS',
        });
      }

      res.json({ discrepancy: updated });
    } catch (error) {
      console.error('Review discrepancy error:', error);
      res.status(500).json({ error: 'Failed to review discrepancy request.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 8. Formula-Sanitized Exports & Audit Logs
// ---------------------------------------------------------------------------

router.get(
  '/reports/export',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const type = String(req.query.type || 'combined').toLowerCase();
      const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';

      const rows: Array<Record<string, unknown>> = [];

      if (type === 'internal') {
        const list = await db
          .select({
            registerNumber: students.registerNumber,
            studentName: students.fullName,
            subjectCode: internalAssessments.subjectCode,
            subjectName: internalAssessments.subjectName,
            assessmentCode: internalAssessments.assessmentCode,
            maxMarks: internalAssessments.maxMarks,
            weightage: internalAssessments.weightage,
            obtainedMarks: internalMarks.obtainedMarks,
            normalizedScore: internalMarks.normalizedScore,
            status: internalMarks.status,
            publicationStatus: internalAssessments.publicationStatus,
          })
          .from(internalMarks)
          .innerJoin(students, eq(internalMarks.studentId, students.id))
          .innerJoin(internalAssessments, eq(internalMarks.assessmentId, internalAssessments.id))
          .orderBy(asc(students.registerNumber), asc(internalAssessments.subjectCode));

        for (const r of list) {
          rows.push({
            Register_Number: sanitizeSpreadsheetCell(r.registerNumber),
            Student_Name: sanitizeSpreadsheetCell(r.studentName),
            Subject_Code: sanitizeSpreadsheetCell(r.subjectCode),
            Subject_Name: sanitizeSpreadsheetCell(r.subjectName),
            Assessment: sanitizeSpreadsheetCell(r.assessmentCode),
            Max_Marks: r.maxMarks,
            Weightage: r.weightage,
            Obtained_Marks: r.obtainedMarks ?? '',
            Normalized_Score: r.normalizedScore ?? '',
            Mark_Status: sanitizeSpreadsheetCell(r.status),
            Publication_Status: sanitizeSpreadsheetCell(r.publicationStatus),
          });
        }
      } else {
        const list = await db
          .select({
            registerNumber: students.registerNumber,
            studentName: students.fullName,
            semesterNumber: semesters.semesterNumber,
            examinationSession: semesterResults.examinationSession,
            subjectCode: semesterResults.subjectCode,
            subjectName: semesterResults.subjectName,
            credits: semesterResults.credits,
            grade: semesterResults.grade,
            gradePoint: semesterResults.gradePoint,
            resultStatus: semesterResults.resultStatus,
            officialSgpa: semesterResults.officialSgpa,
            officialCgpa: semesterResults.officialCgpa,
          })
          .from(semesterResults)
          .innerJoin(students, eq(semesterResults.studentId, students.id))
          .innerJoin(semesters, eq(semesterResults.semesterId, semesters.id))
          .where(eq(semesterResults.isLatestVersion, true))
          .orderBy(asc(students.registerNumber), asc(semesters.semesterNumber));

        for (const r of list) {
          rows.push({
            Register_Number: sanitizeSpreadsheetCell(r.registerNumber),
            Student_Name: sanitizeSpreadsheetCell(r.studentName),
            Semester: r.semesterNumber,
            Session: sanitizeSpreadsheetCell(r.examinationSession),
            Subject_Code: sanitizeSpreadsheetCell(r.subjectCode),
            Subject_Name: sanitizeSpreadsheetCell(r.subjectName),
            Credits: r.credits,
            Grade: sanitizeSpreadsheetCell(r.grade),
            Grade_Point: r.gradePoint,
            Result_Status: sanitizeSpreadsheetCell(r.resultStatus),
            Official_SGPA: r.officialSgpa ?? '',
            Official_CGPA: r.officialCgpa ?? '',
          });
        }
      }

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, 'AcademicsReport');

      if (format === 'csv') {
        const csv = XLSX.utils.sheet_to_csv(ws);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="studsrm-academics-${type}.csv"`);
        res.send(csv);
        return;
      }

      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="studsrm-academics-${type}.xlsx"`);
      res.send(buf);
    } catch (error) {
      console.error('Academics report export error:', error);
      res.status(500).json({ error: 'Failed to export academic report.' });
    }
  }
);

router.get('/audit-logs', requireAuth, requireRoles('HOD', 'ADMIN'), async (_req, res) => {
  try {
    const items = await db
      .select()
      .from(academicRecordAuditLogs)
      .orderBy(desc(academicRecordAuditLogs.performedAt))
      .limit(120);
    res.json({ items });
  } catch (error) {
    console.error('Academic audit logs error:', error);
    res.status(500).json({ error: 'Failed to load academic audit logs.' });
  }
});

export default router;
