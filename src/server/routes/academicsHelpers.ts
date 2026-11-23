import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicCalculationSnapshots,
  academicPolicies,
  academicRecordAuditLogs,
  batches,
  departments,
  faculty,
  facultyAssignments,
  gradeScales,
  internalAssessments,
  internalMarks,
  programmes,
  sections,
  semesters,
  semesterResults,
  students,
} from '../../db/schema.ts';
import {
  calculateCumulativeCgpa,
  calculateSubjectInternalSummary,
  DEFAULT_ACADEMIC_POLICY,
  evaluateAcademicRisk,
  type AbsentInternalPolicy,
  type AcademicCalculationPolicy,
  type CalculationMethod,
  type FailedSubjectPolicy,
  type GradeScaleEntry,
  type MarkStatus,
  type RepeatSubjectPolicy,
  type SemesterResultStatus,
} from '../../utils/academicEngine.ts';
import type { AuthRequest } from '../middleware.ts';
import { hasAnyRole } from '../../utils/rbac.ts';

export async function getAcademicPolicy(departmentId?: string | null) {
  let row;
  if (departmentId) {
    [row] = await db
      .select()
      .from(academicPolicies)
      .where(eq(academicPolicies.departmentId, departmentId));
  }
  if (!row) {
    [row] = await db.select().from(academicPolicies).limit(1);
  }
  if (!row) {
    return {
      id: null as string | null,
      departmentId: departmentId || null,
      ...DEFAULT_ACADEMIC_POLICY,
      internalMarksApprovalRequired: true,
      internalMarksAllowPostPubCorrection: true,
      semesterResultsApprovalRequired: true,
      semesterResultsAllowPostPubCorrection: true,
      mentorInternalCorrectionEnabled: false,
      studentDiscrepancyEnabled: true,
    };
  }
  return {
    ...row,
    cgpaMethod: row.cgpaMethod as CalculationMethod,
    failedSubjectPolicy: row.failedSubjectPolicy as FailedSubjectPolicy,
    repeatSubjectPolicy: row.repeatSubjectPolicy as RepeatSubjectPolicy,
    absentInternalPolicy: row.absentInternalPolicy as AbsentInternalPolicy,
  };
}

export function toCalcPolicy(
  p: Awaited<ReturnType<typeof getAcademicPolicy>>
): AcademicCalculationPolicy {
  return {
    regulationCode: p.regulationCode,
    isConfigured: p.isConfigured,
    sgpaEnabled: p.sgpaEnabled,
    cgpaEnabled: p.cgpaEnabled,
    cgpaMethod: p.cgpaMethod,
    failedSubjectPolicy: p.failedSubjectPolicy,
    repeatSubjectPolicy: p.repeatSubjectPolicy,
    absentInternalPolicy: p.absentInternalPolicy,
    roundingDecimals: p.roundingDecimals,
    calculationVersion: p.calculationVersion,
    lowInternalThresholdPct: p.lowInternalThresholdPct,
    lowCgpaThreshold: p.lowCgpaThreshold,
    sgpaDropAlertDelta: p.sgpaDropAlertDelta,
    failCountHighRisk: p.failCountHighRisk,
  };
}

export async function getActiveGradeScaleForProgramme(
  programmeId: string
): Promise<GradeScaleEntry[]> {
  const rows = await db
    .select()
    .from(gradeScales)
    .where(and(eq(gradeScales.programmeId, programmeId), eq(gradeScales.isActive, true)))
    .orderBy(desc(gradeScales.gradePoint));

  if (rows.length > 0) {
    return rows.map((r) => ({
      gradeCode: r.gradeCode,
      gradeName: r.gradeName,
      minimumScore: r.minimumScore,
      maximumScore: r.maximumScore,
      gradePoint: r.gradePoint,
      isPass: r.isPass,
      isActive: r.isActive,
    }));
  }

  // Fallback to any active department scale
  const fallback = await db
    .select()
    .from(gradeScales)
    .where(eq(gradeScales.isActive, true))
    .orderBy(desc(gradeScales.gradePoint));

  return fallback.map((r) => ({
    gradeCode: r.gradeCode,
    gradeName: r.gradeName,
    minimumScore: r.minimumScore,
    maximumScore: r.maximumScore,
    gradePoint: r.gradePoint,
    isPass: r.isPass,
    isActive: r.isActive,
  }));
}

export async function writeAcademicAudit(opts: {
  recordType: string;
  recordId: string;
  studentId?: string | null;
  action: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason: string;
  actorUserId?: string | null;
  actorEmail: string;
  actorRole: string;
  metadata?: unknown;
}) {
  await db.insert(academicRecordAuditLogs).values({
    recordType: opts.recordType,
    recordId: opts.recordId,
    studentId: opts.studentId ?? null,
    action: opts.action,
    previousValue: opts.previousValue ?? null,
    newValue: opts.newValue ?? null,
    reason: opts.reason,
    performedBy: opts.actorUserId ?? null,
    performedByEmail: opts.actorEmail,
    performedByRole: opts.actorRole,
    metadata: opts.metadata ?? null,
  });
}

export async function canFacultyManageSubjectScope(
  req: AuthRequest,
  scope: { sectionId: string; subjectCode: string; semesterId?: string }
): Promise<boolean> {
  const ctx = req.authUser!;
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (!ctx.facultyId) return false;

  const matches = await db
    .select({ id: facultyAssignments.id })
    .from(facultyAssignments)
    .where(
      and(
        eq(facultyAssignments.facultyId, ctx.facultyId),
        eq(facultyAssignments.sectionId, scope.sectionId),
        eq(facultyAssignments.subjectCode, scope.subjectCode),
        eq(facultyAssignments.status, 'ACTIVE')
      )
    );
  return matches.length > 0;
}

export async function canViewStudentAcademics(
  req: AuthRequest,
  studentRow: { id: string; userId: string | null; departmentId: string; batchId: string; sectionId: string }
): Promise<boolean> {
  const ctx = req.authUser!;
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (hasAnyRole(ctx.roles, ['HOD']) && ctx.departmentId === studentRow.departmentId) return true;
  if (hasAnyRole(ctx.roles, ['STUDENT']) && studentRow.userId === ctx.userId) return true;
  if (
    hasAnyRole(ctx.roles, ['MENTOR']) &&
    (ctx.mentorAssignedSections ?? []).some(
      (a) => a.batchId === studentRow.batchId && a.sectionId === studentRow.sectionId
    )
  ) {
    return true;
  }
  if (
    hasAnyRole(ctx.roles, ['FACULTY']) &&
    (ctx.facultyAssignedSections ?? []).some(
      (a) => a.batchId === studentRow.batchId && a.sectionId === studentRow.sectionId
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Computes complete student academic performance profile from real PostgreSQL rows:
 * - Published (or all, for staff) internal marks grouped by subject
 * - Official published (or all, for staff) semester results grouped by semester
 * - StudSRM-calculated SGPA/CGPA alongside any officially imported SGPA/CGPA
 * - Explainable Academic Risk Indicator
 */
export async function buildStudentAcademicProfile(
  studentId: string,
  opts: { publishedOnly: boolean }
) {
  const [st] = await db
    .select({
      id: students.id,
      userId: students.userId,
      registerNumber: students.registerNumber,
      fullName: students.fullName,
      institutionalEmail: students.institutionalEmail,
      departmentId: students.departmentId,
      departmentCode: departments.departmentCode,
      programmeId: students.programmeId,
      programmeCode: programmes.programmeCode,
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
    .where(eq(students.id, studentId));

  if (!st) return null;

  const policy = await getAcademicPolicy(st.departmentId);
  const calcPolicy = toCalcPolicy(policy);

  // 1. Internal Assessments for student's section
  const allSectionAssessments = await db
    .select({
      id: internalAssessments.id,
      semesterId: internalAssessments.semesterId,
      semesterNumber: semesters.semesterNumber,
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
    })
    .from(internalAssessments)
    .innerJoin(semesters, eq(internalAssessments.semesterId, semesters.id))
    .where(eq(internalAssessments.sectionId, st.sectionId))
    .orderBy(asc(internalAssessments.subjectCode), asc(internalAssessments.assessmentCode));

  const visibleAssessments = opts.publishedOnly
    ? allSectionAssessments.filter(
        (a) => a.publicationStatus === 'PUBLISHED' || a.publicationStatus === 'LOCKED'
      )
    : allSectionAssessments;

  const studentMarks =
    visibleAssessments.length > 0
      ? await db
          .select()
          .from(internalMarks)
          .where(
            and(
              eq(internalMarks.studentId, st.id),
              inArray(
                internalMarks.assessmentId,
                visibleAssessments.map((a) => a.id)
              )
            )
          )
      : [];

  const markByAssessment = new Map(studentMarks.map((m) => [m.assessmentId, m]));

  // Group internal marks by subject
  const subjMap = new Map<
    string,
    {
      subjectCode: string;
      subjectName: string;
      semesterId: string;
      semesterNumber: number;
      academicYear: string;
      assessments: Array<{
        assessmentId: string;
        assessmentCode: string;
        assessmentName: string;
        assessmentType: string;
        maxMarks: number;
        weightage: number;
        assessmentDate: string | null;
        publicationStatus: string;
        markId: string | null;
        obtainedMarks: number | null;
        normalizedScore: number | null;
        status: MarkStatus;
      }>;
    }
  >();

  for (const a of visibleAssessments) {
    const key = `${a.semesterId}::${a.subjectCode}`;
    const m = markByAssessment.get(a.id);
    const entry = {
      assessmentId: a.id,
      assessmentCode: a.assessmentCode,
      assessmentName: a.assessmentName,
      assessmentType: a.assessmentType,
      maxMarks: a.maxMarks,
      weightage: a.weightage,
      assessmentDate: a.assessmentDate,
      publicationStatus: a.publicationStatus,
      markId: m?.id ?? null,
      obtainedMarks: m?.obtainedMarks ?? null,
      normalizedScore: m?.normalizedScore ?? null,
      status: (m?.status ?? 'NOT_ENTERED') as MarkStatus,
    };
    const grp = subjMap.get(key);
    if (grp) {
      grp.assessments.push(entry);
    } else {
      subjMap.set(key, {
        subjectCode: a.subjectCode,
        subjectName: a.subjectName,
        semesterId: a.semesterId,
        semesterNumber: a.semesterNumber,
        academicYear: a.academicYear,
        assessments: [entry],
      });
    }
  }

  let totalMissingInternal = 0;
  const internalSubjects = Array.from(subjMap.values()).map((grp) => {
    const summary = calculateSubjectInternalSummary(
      grp.assessments.map((x) => ({
        assessmentId: x.assessmentId,
        assessmentCode: x.assessmentCode,
        maxMarks: x.maxMarks,
        weightage: x.weightage,
        obtainedMarks: x.obtainedMarks,
        status: x.status,
      })),
      calcPolicy.absentInternalPolicy
    );
    totalMissingInternal += summary.missingCount;
    return {
      ...grp,
      summary,
    };
  });

  const evaluatedInternalSubjs = internalSubjects.filter((s) => s.summary.percentage !== null);
  const averageInternalPercentage =
    evaluatedInternalSubjs.length > 0
      ? Math.round(
          (evaluatedInternalSubjs.reduce((acc, s) => acc + (s.summary.percentage ?? 0), 0) /
            evaluatedInternalSubjs.length) *
            10
        ) / 10
      : null;

  // 2. Semester Results (latest versions)
  const rawResults = await db
    .select({
      id: semesterResults.id,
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
      importedAt: semesterResults.importedAt,
    })
    .from(semesterResults)
    .innerJoin(semesters, eq(semesterResults.semesterId, semesters.id))
    .where(and(eq(semesterResults.studentId, st.id), eq(semesterResults.isLatestVersion, true)))
    .orderBy(asc(semesters.semesterNumber), asc(semesterResults.subjectCode));

  const visibleResults = opts.publishedOnly
    ? rawResults.filter(
        (r) => r.publicationStatus === 'PUBLISHED' || r.publicationStatus === 'LOCKED'
      )
    : rawResults;

  const cgpaCalc = calculateCumulativeCgpa(
    visibleResults.map((r) => ({
      semesterId: r.semesterId,
      semesterNumber: r.semesterNumber,
      subjectCode: r.subjectCode,
      credits: r.credits,
      grade: r.grade,
      gradePoint: r.gradePoint,
      resultStatus: r.resultStatus as SemesterResultStatus,
      version: r.version,
      isLatestVersion: r.isLatestVersion,
      publicationStatus: r.publicationStatus,
    })),
    calcPolicy
  );

  // Attach any official imported SGPA/CGPA separately so official & calculated are always clearly distinguished
  const officialSgpaBySem = new Map<string, number>();
  let officialCgpa: number | null = null;
  let withheldOrAbsentCount = 0;

  for (const r of visibleResults) {
    if (r.officialSgpa !== null && r.officialSgpa !== undefined) {
      officialSgpaBySem.set(r.semesterId, r.officialSgpa);
    }
    if (r.officialCgpa !== null && r.officialCgpa !== undefined) {
      officialCgpa = r.officialCgpa;
    }
    if (r.resultStatus === 'WITHHELD' || r.resultStatus === 'ABSENT') {
      withheldOrAbsentCount += 1;
    }
  }

  const semestersDetailed = cgpaCalc.semesters.map((sem) => {
    const courses = visibleResults.filter((r) => r.semesterId === sem.semesterId);
    return {
      ...sem,
      academicYear: courses[0]?.academicYear ?? '',
      examinationSession: courses[0]?.examinationSession ?? '',
      officialSgpa: officialSgpaBySem.get(sem.semesterId) ?? null,
      courses,
    };
  });

  // Grade distribution
  const gradeCounts = new Map<string, number>();
  for (const r of visibleResults) {
    gradeCounts.set(r.grade, (gradeCounts.get(r.grade) ?? 0) + 1);
  }
  const gradeDistribution = Array.from(gradeCounts.entries()).map(([grade, count]) => ({
    grade,
    count,
  }));

  // Risk assessment
  const sgpaSeries = semestersDetailed
    .map((s) => s.sgpa)
    .filter((v): v is number => v !== null);

  const risk = evaluateAcademicRisk({
    averageInternalPercentage,
    cgpa: cgpaCalc.cgpa,
    sgpaHistory: sgpaSeries,
    failedSubjectsCount: cgpaCalc.totalFailedActiveSubjects,
    missingInternalMarksCount: totalMissingInternal,
    withheldOrAbsentResultsCount: withheldOrAbsentCount,
    policy: calcPolicy,
  });

  // Recent snapshots
  const snapshots = await db
    .select()
    .from(academicCalculationSnapshots)
    .where(eq(academicCalculationSnapshots.studentId, st.id))
    .orderBy(desc(academicCalculationSnapshots.calculatedAt))
    .limit(20);

  return {
    student: st,
    policy,
    internalMarks: {
      averagePercentage: averageInternalPercentage,
      totalSubjects: internalSubjects.length,
      missingMarksCount: totalMissingInternal,
      subjects: internalSubjects,
    },
    semesterResults: {
      calculatedCgpa: cgpaCalc.cgpa,
      officialCgpa,
      isProvisional: cgpaCalc.isProvisional,
      statusReason: cgpaCalc.statusReason,
      totalApplicableCredits: cgpaCalc.totalApplicableCredits,
      totalEarnedCredits: cgpaCalc.totalEarnedCredits,
      activeBacklogs: cgpaCalc.totalFailedActiveSubjects,
      semesters: semestersDetailed,
      gradeDistribution,
    },
    risk,
    calculationHistory: snapshots,
  };
}

export async function recordCalculationSnapshots(
  studentId: string,
  actorUserId: string | null
) {
  const profile = await buildStudentAcademicProfile(studentId, { publishedOnly: false });
  if (!profile) return null;

  const rows: Array<typeof academicCalculationSnapshots.$inferInsert> = [];
  for (const sem of profile.semesterResults.semesters) {
    rows.push({
      studentId,
      academicYear: sem.academicYear || '2025-2026',
      semesterId: sem.semesterId,
      calculationType: 'SGPA',
      calculatedValue: sem.sgpa,
      officialValue: sem.officialSgpa,
      totalCredits: sem.totalApplicableCredits,
      earnedCredits: sem.earnedCredits,
      isProvisional: sem.isProvisional,
      calculationVersion: profile.policy.calculationVersion,
      gradingPolicyVersion: profile.policy.regulationCode,
      source: sem.isProvisional ? 'PROVISIONAL' : 'STUDSRM_CALCULATED',
      calculatedBy: actorUserId,
    });
  }

  if (profile.semesterResults.semesters.length > 0) {
    const latestSem = profile.semesterResults.semesters[profile.semesterResults.semesters.length - 1];
    rows.push({
      studentId,
      academicYear: latestSem.academicYear || '2025-2026',
      semesterId: null,
      calculationType: 'CGPA',
      calculatedValue: profile.semesterResults.calculatedCgpa,
      officialValue: profile.semesterResults.officialCgpa,
      totalCredits: profile.semesterResults.totalApplicableCredits,
      earnedCredits: profile.semesterResults.totalEarnedCredits,
      isProvisional: profile.semesterResults.isProvisional,
      calculationVersion: profile.policy.calculationVersion,
      gradingPolicyVersion: profile.policy.regulationCode,
      source: profile.semesterResults.isProvisional ? 'PROVISIONAL' : 'STUDSRM_CALCULATED',
      calculatedBy: actorUserId,
    });
  }

  if (rows.length > 0) {
    await db.insert(academicCalculationSnapshots).values(rows);
  }
  return profile;
}
