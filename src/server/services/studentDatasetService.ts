import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  attendanceEnrollmentSnapshots,
  attendancePolicies,
  attendanceRecords,
  batches,
  classSessions,
  departments,
  internalAssessments,
  internalMarks,
  odApplications,
  placementEligibilityCriteria,
  programmes,
  scorecardPolicies,
  sections,
  semesterResults,
  semesters,
  studentCertifications,
  studentCustomFields,
  studentCustomFieldValues,
  studentInternships,
  students,
  users,
} from '../../db/schema.ts';
import {
  calculateAttendanceSummary,
  type AttendancePolicyConfig,
  type AttendanceStatus,
  type SessionStatus,
} from '../../utils/attendanceEngine.ts';
import {
  computeAttendanceIntelligence,
  computeStudentDevelopmentScorecard,
  DEFAULT_SCORECARD_POLICY,
  evaluatePhase5AcademicRisk,
  evaluateStudentPlacementEligibility,
  type AttendanceShortageAnalytics,
  type Phase5RiskAssessment,
  type PlacementCriteriaRule,
  type ScorecardPolicyConfig,
  type StudentPlacementEvaluation,
  type StudentScorecardBreakdown,
} from '../../utils/phase5AnalyticsEngine.ts';
import { canReadStudentRecord, hasAnyRole, type AccessContext } from '../../utils/rbac.ts';

export interface SubjectAttendanceMetric {
  subjectCode: string;
  subjectName: string;
  conducted: number;
  attended: number;
  percentage: number;
  intelligence: AttendanceShortageAnalytics;
}

export interface EnrichedStudentRecord {
  id: string;
  userId: string | null;
  registerNumber: string;
  fullName: string;
  institutionalEmail: string;
  phoneNumber: string | null;
  personalEmail: string | null;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  programmeId: string;
  programmeCode: string;
  batchId: string;
  batchName: string;
  sectionId: string;
  sectionName: string;
  currentSemester: number;
  yearOfStudy: number;
  admissionYear: number;
  enrollmentStatus: string;
  accountStatus: string;
  // Attendance
  totalConductedClasses: number;
  totalAttendedClasses: number;
  attendancePercentage: number | null;
  attendanceIntelligence: AttendanceShortageAnalytics;
  subjectAttendance: SubjectAttendanceMetric[];
  // Academics
  cgpa: number | null;
  latestSgpa: number | null;
  sgpaBySemester: Array<{ semesterNumber: number; sgpa: number; credits: number; backlogs: number }>;
  activeBacklogs: number;
  averageInternalPercentage: number | null;
  internalMarksCount: number;
  // Phase 4 OD, Internships, Certifications
  pendingOdCount: number;
  approvedOdCount: number;
  totalOdCount: number;
  verifiedInternshipsCount: number;
  ongoingInternshipsCount: number;
  pendingInternshipsCount: number;
  totalInternshipsCount: number;
  internships: Array<{
    id: string;
    organization: string;
    title: string;
    type: string;
    duration: string;
    domain: string;
    verificationStatus: string;
  }>;
  verifiedCertificationsCount: number;
  pendingCertificationsCount: number;
  hasGlobalisationVerified: boolean;
  certifications: Array<{
    id: string;
    name: string;
    provider: string;
    category: string;
    verificationStatus: string;
  }>;
  // Dynamic custom fields
  customFields: Record<string, string>;
  // Phase 5 Derived Intelligence
  risk: Phase5RiskAssessment;
  scorecard: StudentScorecardBreakdown;
  placementEvaluations: Record<string, StudentPlacementEvaluation>;
  isPlacementEligibleAny: boolean;
}

export interface ScopedDatasetContext {
  scopeDescription: string;
  attendanceThreshold: number;
  warningThreshold: number;
  scorecardPolicy: ScorecardPolicyConfig;
  placementCriteria: PlacementCriteriaRule[];
  students: EnrichedStudentRecord[];
  generatedAt: string;
}

export function describeUserDataScope(ctx: AccessContext): string {
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return 'Platform-wide authorized department records';
  if (hasAnyRole(ctx.roles, ['HOD'])) return 'Department-wide CSE student records';
  if (hasAnyRole(ctx.roles, ['MENTOR'])) return 'Assigned mentor class sections only';
  if (hasAnyRole(ctx.roles, ['FACULTY'])) return 'Assigned faculty subject sections only';
  return 'Your own personal student record only';
}

/**
 * Loads live PostgreSQL data across Phases 1–4 and enforces strict server-side row-level authorization.
 * Never trusts frontend filters; every record passes `canReadStudentRecord(ctx, student)`.
 */
export async function loadAuthorizedStudentDataset(
  ctx: AccessContext
): Promise<ScopedDatasetContext> {
  const [
    rawStudents,
    attPolicyRows,
    scorecardPolicyRows,
    criteriaRows,
    enrollmentRows,
    attRecRows,
    semResultRows,
    internalAssessRows,
    internalMarkRows,
    odRows,
    internshipRows,
    certRows,
    cfDefs,
    cfVals,
  ] = await Promise.all([
    db
      .select({
        id: students.id,
        userId: students.userId,
        registerNumber: students.registerNumber,
        fullName: students.fullName,
        institutionalEmail: students.institutionalEmail,
        phoneNumber: students.phoneNumber,
        personalEmail: students.personalEmail,
        departmentId: students.departmentId,
        departmentCode: departments.departmentCode,
        departmentName: departments.departmentName,
        programmeId: students.programmeId,
        programmeCode: programmes.programmeCode,
        batchId: students.batchId,
        batchName: batches.batchName,
        sectionId: students.sectionId,
        sectionName: sections.sectionName,
        currentSemester: students.currentSemester,
        admissionYear: students.admissionYear,
        enrollmentStatus: students.enrollmentStatus,
        accountStatus: users.accountStatus,
      })
      .from(students)
      .innerJoin(departments, eq(students.departmentId, departments.id))
      .innerJoin(programmes, eq(students.programmeId, programmes.id))
      .innerJoin(batches, eq(students.batchId, batches.id))
      .innerJoin(sections, eq(students.sectionId, sections.id))
      .leftJoin(users, eq(students.userId, users.id)),
    db.select().from(attendancePolicies),
    db.select().from(scorecardPolicies),
    db.select().from(placementEligibilityCriteria).where(eq(placementEligibilityCriteria.isActive, true)),
    db
      .select({
        studentId: attendanceEnrollmentSnapshots.studentId,
        sessionId: classSessions.id,
        subjectCode: classSessions.subjectCode,
        subjectName: classSessions.subjectName,
        sessionStatus: classSessions.status,
      })
      .from(attendanceEnrollmentSnapshots)
      .innerJoin(classSessions, eq(attendanceEnrollmentSnapshots.sessionId, classSessions.id)),
    db
      .select({
        sessionId: attendanceRecords.sessionId,
        studentId: attendanceRecords.studentId,
        status: attendanceRecords.status,
      })
      .from(attendanceRecords),
    db
      .select({
        studentId: semesterResults.studentId,
        semesterNumber: semesters.semesterNumber,
        subjectCode: semesterResults.subjectCode,
        credits: semesterResults.credits,
        gradePoint: semesterResults.gradePoint,
        resultStatus: semesterResults.resultStatus,
        publicationStatus: semesterResults.publicationStatus,
      })
      .from(semesterResults)
      .innerJoin(semesters, eq(semesterResults.semesterId, semesters.id)),
    db
      .select({
        id: internalAssessments.id,
        maxMarks: internalAssessments.maxMarks,
        publicationStatus: internalAssessments.publicationStatus,
      })
      .from(internalAssessments),
    db
      .select({
        assessmentId: internalMarks.assessmentId,
        studentId: internalMarks.studentId,
        obtainedMarks: internalMarks.obtainedMarks,
        status: internalMarks.status,
      })
      .from(internalMarks),
    db
      .select({
        studentId: odApplications.studentId,
        workflowStatus: odApplications.workflowStatus,
      })
      .from(odApplications),
    db.select().from(studentInternships),
    db.select().from(studentCertifications),
    db.select().from(studentCustomFields).where(eq(studentCustomFields.isActive, true)),
    db.select().from(studentCustomFieldValues),
  ]);

  // STRICT SERVER-SIDE ROW-LEVEL AUTHORIZATION
  const permittedStudents = rawStudents.filter((s) =>
    canReadStudentRecord(ctx, {
      id: s.id,
      userId: s.userId,
      departmentId: s.departmentId,
      batchId: s.batchId,
      sectionId: s.sectionId,
    })
  );

  const permittedIds = new Set(permittedStudents.map((s) => s.id));

  const primaryDeptId = ctx.departmentId || permittedStudents[0]?.departmentId || null;
  const attPolicyRow =
    attPolicyRows.find((p) => p.departmentId === primaryDeptId) || attPolicyRows[0];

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

  const scRow =
    scorecardPolicyRows.find((p) => p.departmentId === primaryDeptId) || scorecardPolicyRows[0];
  const scorecardPolicy: ScorecardPolicyConfig = scRow
    ? {
        academicWeight: scRow.academicWeight,
        attendanceWeight: scRow.attendanceWeight,
        internshipWeight: scRow.internshipWeight,
        certificationWeight: scRow.certificationWeight,
        requiredCertificationsCount: scRow.requiredCertificationsCount,
        requiredInternshipsCount: scRow.requiredInternshipsCount,
      }
    : DEFAULT_SCORECARD_POLICY;

  const placementCriteria: PlacementCriteriaRule[] = criteriaRows.map((c) => ({
    id: c.id,
    companyName: c.companyName,
    roleTitle: c.roleTitle,
    minimumCgpa: c.minimumCgpa,
    maximumActiveBacklogs: c.maximumActiveBacklogs,
    minimumAttendance: c.minimumAttendance,
    requiredCertifications: Array.isArray(c.requiredCertifications)
      ? (c.requiredCertifications as string[])
      : [],
    requiredInternship: c.requiredInternship,
    requiredGlobalisation: c.requiredGlobalisation,
    eligibleBatches: Array.isArray(c.eligibleBatches) ? (c.eligibleBatches as string[]) : [],
  }));

  // Index attendance records by student+session
  const attStatusMap = new Map<string, string>();
  for (const r of attRecRows) {
    if (!permittedIds.has(r.studentId)) continue;
    attStatusMap.set(`${r.studentId}:${r.sessionId}`, r.status);
  }

  const enrollByStudent = new Map<
    string,
    Array<{
      sessionId: string;
      subjectCode: string;
      subjectName: string;
      sessionStatus: SessionStatus;
      status: AttendanceStatus;
    }>
  >();
  for (const e of enrollmentRows) {
    if (!permittedIds.has(e.studentId)) continue;
    const status = (attStatusMap.get(`${e.studentId}:${e.sessionId}`) || 'ABSENT') as AttendanceStatus;
    const list = enrollByStudent.get(e.studentId) || [];
    list.push({
      sessionId: e.sessionId,
      subjectCode: e.subjectCode,
      subjectName: e.subjectName,
      sessionStatus: e.sessionStatus as SessionStatus,
      status,
    });
    enrollByStudent.set(e.studentId, list);
  }

  // Index semester results (published/locked only)
  const resultsByStudent = new Map<string, typeof semResultRows>();
  for (const r of semResultRows) {
    if (!permittedIds.has(r.studentId)) continue;
    if (r.publicationStatus !== 'PUBLISHED' && r.publicationStatus !== 'LOCKED') continue;
    const list = resultsByStudent.get(r.studentId) || [];
    list.push(r);
    resultsByStudent.set(r.studentId, list);
  }

  // Index published internal marks
  const assessMap = new Map(internalAssessRows.map((a) => [a.id, a]));
  const marksByStudent = new Map<string, number[]>();
  for (const m of internalMarkRows) {
    if (!permittedIds.has(m.studentId)) continue;
    const assess = assessMap.get(m.assessmentId);
    if (!assess || (assess.publicationStatus !== 'PUBLISHED' && assess.publicationStatus !== 'LOCKED')) {
      continue;
    }
    if (m.status === 'MARKED' && m.obtainedMarks !== null && assess.maxMarks > 0) {
      const pct = (m.obtainedMarks / assess.maxMarks) * 100;
      const list = marksByStudent.get(m.studentId) || [];
      list.push(pct);
      marksByStudent.set(m.studentId, list);
    }
  }

  // Index OD counts
  const odByStudent = new Map<string, { pending: number; approved: number; total: number }>();
  for (const o of odRows) {
    if (!permittedIds.has(o.studentId)) continue;
    const cur = odByStudent.get(o.studentId) || { pending: 0, approved: 0, total: 0 };
    cur.total += 1;
    if (
      o.workflowStatus === 'PENDING_MENTOR' ||
      o.workflowStatus === 'PENDING_HOD' ||
      o.workflowStatus === 'PENDING_FINAL_APPROVAL' ||
      o.workflowStatus === 'NEEDS_INFORMATION'
    ) {
      cur.pending += 1;
    } else if (o.workflowStatus === 'APPROVED') {
      cur.approved += 1;
    }
    odByStudent.set(o.studentId, cur);
  }

  // Index internships
  const internByStudent = new Map<string, typeof internshipRows>();
  for (const i of internshipRows) {
    if (!permittedIds.has(i.studentId)) continue;
    const list = internByStudent.get(i.studentId) || [];
    list.push(i);
    internByStudent.set(i.studentId, list);
  }

  // Index certifications
  const certByStudent = new Map<string, typeof certRows>();
  for (const c of certRows) {
    if (!permittedIds.has(c.studentId)) continue;
    const list = certByStudent.get(c.studentId) || [];
    list.push(c);
    certByStudent.set(c.studentId, list);
  }

  // Index custom fields
  const cfNameMap = new Map(cfDefs.map((d) => [d.id, d.internalKey || d.fieldName]));
  const cfByStudent = new Map<string, Record<string, string>>();
  for (const v of cfVals) {
    if (!permittedIds.has(v.studentId)) continue;
    const key = cfNameMap.get(v.fieldId);
    if (!key) continue;
    const rec = cfByStudent.get(v.studentId) || {};
    rec[key] = v.valueText ?? '';
    cfByStudent.set(v.studentId, rec);
  }

  const enriched: EnrichedStudentRecord[] = permittedStudents.map((s) => {
    // 1. Attendance calculation
    const attEntries = enrollByStudent.get(s.id) || [];
    const overallAtt = calculateAttendanceSummary(attEntries, attPolicy);
    const hasAttendanceSessions = overallAtt.applicableTotal > 0;
    const attendancePercentage = hasAttendanceSessions ? overallAtt.percentage : null;

    const bySubject = new Map<
      string,
      { subjectCode: string; subjectName: string; rows: typeof attEntries }
    >();
    for (const row of attEntries) {
      const grp = bySubject.get(row.subjectCode);
      if (grp) grp.rows.push(row);
      else bySubject.set(row.subjectCode, { subjectCode: row.subjectCode, subjectName: row.subjectName, rows: [row] });
    }
    const subjectAttendance: SubjectAttendanceMetric[] = Array.from(bySubject.values())
      .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode))
      .map((grp) => {
        const subStats = calculateAttendanceSummary(grp.rows, attPolicy);
        const intel = computeAttendanceIntelligence({
          conductedClasses: subStats.applicableTotal,
          attendedClasses: subStats.attendedEffective,
          minimumRequiredPercentage: attPolicy.minimumAttendancePercentage,
          warningThresholdPercentage: attPolicy.warningThresholdPercentage,
          estimatedRemainingClasses: 10,
        });
        return {
          subjectCode: grp.subjectCode,
          subjectName: grp.subjectName,
          conducted: subStats.applicableTotal,
          attended: subStats.attendedEffective,
          percentage: subStats.percentage,
          intelligence: intel,
        };
      });

    const attendanceIntelligence = computeAttendanceIntelligence({
      conductedClasses: overallAtt.applicableTotal,
      attendedClasses: overallAtt.attendedEffective,
      minimumRequiredPercentage: attPolicy.minimumAttendancePercentage,
      warningThresholdPercentage: attPolicy.warningThresholdPercentage,
      estimatedRemainingClasses: 15,
    });

    // 2. Semester results & CGPA calculation
    const sResults = resultsByStudent.get(s.id) || [];
    const bySem = new Map<number, typeof sResults>();
    for (const r of sResults) {
      const list = bySem.get(r.semesterNumber) || [];
      list.push(r);
      bySem.set(r.semesterNumber, list);
    }

    const sgpaBySemester: EnrichedStudentRecord['sgpaBySemester'] = [];
    let totalWeightedPoints = 0;
    let totalCredits = 0;
    let activeBacklogs = 0;

    for (const [semNum, list] of Array.from(bySem.entries()).sort((a, b) => a[0] - b[0])) {
      let semPts = 0;
      let semCred = 0;
      let semBacklogs = 0;
      for (const r of list) {
        if (r.resultStatus === 'FAIL' || r.resultStatus === 'ABSENT') {
          semBacklogs += 1;
          activeBacklogs += 1;
        }
        if (r.gradePoint !== null && r.credits > 0 && r.resultStatus !== 'WITHHELD') {
          semPts += r.gradePoint * r.credits;
          semCred += r.credits;
          totalWeightedPoints += r.gradePoint * r.credits;
          totalCredits += r.credits;
        }
      }
      if (semCred > 0) {
        sgpaBySemester.push({
          semesterNumber: semNum,
          sgpa: Math.round((semPts / semCred) * 100) / 100,
          credits: semCred,
          backlogs: semBacklogs,
        });
      }
    }

    const cgpa = totalCredits > 0 ? Math.round((totalWeightedPoints / totalCredits) * 100) / 100 : null;
    const latestSgpa =
      sgpaBySemester.length > 0 ? sgpaBySemester[sgpaBySemester.length - 1].sgpa : null;

    // 3. Internal marks average
    const mList = marksByStudent.get(s.id) || [];
    const averageInternalPercentage =
      mList.length > 0
        ? Math.round((mList.reduce((acc, v) => acc + v, 0) / mList.length) * 10) / 10
        : null;

    // 4. OD, Internships, Certifications
    const odStats = odByStudent.get(s.id) || { pending: 0, approved: 0, total: 0 };
    const sInterns = internByStudent.get(s.id) || [];
    const verifiedInternshipsCount = sInterns.filter(
      (i) => i.verificationStatus === 'VERIFIED' || i.verificationStatus === 'COMPLETED'
    ).length;
    const pendingInternshipsCount = sInterns.filter(
      (i) => i.verificationStatus === 'SUBMITTED' || i.verificationStatus === 'UNDER_REVIEW'
    ).length;
    const todayStr = new Date().toISOString().slice(0, 10);
    const ongoingInternshipsCount = sInterns.filter(
      (i) => i.startDate <= todayStr && i.endDate >= todayStr && i.verificationStatus !== 'REJECTED'
    ).length;

    const sCerts = certByStudent.get(s.id) || [];
    const verifiedCerts = sCerts.filter((c) => c.verificationStatus === 'VERIFIED');
    const pendingCertificationsCount = sCerts.filter(
      (c) => c.verificationStatus === 'PENDING_VERIFICATION'
    ).length;
    const hasGlobalisationVerified = verifiedCerts.some((c) =>
      c.category.toUpperCase().includes('GLOBAL')
    );

    // 5. Academic Risk
    const risk = evaluatePhase5AcademicRisk({
      attendancePercentage,
      minimumAttendanceThreshold: attPolicy.minimumAttendancePercentage,
      cgpa,
      sgpaHistory: sgpaBySemester.map((x) => x.sgpa),
      averageInternalPercentage,
      activeBacklogs,
      missingSemesterResults: s.currentSemester > 1 && sgpaBySemester.length === 0,
      verifiedCertificationsCount: verifiedCerts.length,
    });

    // 6. Student Development Scorecard
    const scorecard = computeStudentDevelopmentScorecard(
      {
        cgpa,
        attendancePercentage,
        verifiedInternshipsCount,
        verifiedCertificationsCount: verifiedCerts.length,
      },
      scorecardPolicy
    );

    // 7. Placement Eligibility against all active criteria
    const placementEvaluations: Record<string, StudentPlacementEvaluation> = {};
    let isPlacementEligibleAny = false;
    for (const rule of placementCriteria) {
      const ev = evaluateStudentPlacementEligibility(
        {
          studentId: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          batchName: s.batchName,
          sectionName: s.sectionName,
          currentSemester: s.currentSemester,
          cgpa,
          activeBacklogs: sgpaBySemester.length > 0 ? activeBacklogs : null,
          attendancePercentage,
          verifiedInternshipsCount,
          verifiedCertifications: verifiedCerts.map((c) => ({
            name: c.certificateName,
            provider: c.issuingOrganization,
            category: c.category,
          })),
          hasGlobalisationVerified,
        },
        rule
      );
      placementEvaluations[rule.id] = ev;
      if (ev.status === 'ELIGIBLE') isPlacementEligibleAny = true;
    }

    const yearOfStudy = Math.max(1, Math.min(4, Math.ceil(s.currentSemester / 2)));

    return {
      id: s.id,
      userId: s.userId,
      registerNumber: s.registerNumber,
      fullName: s.fullName,
      institutionalEmail: s.institutionalEmail,
      phoneNumber: s.phoneNumber,
      personalEmail: s.personalEmail,
      departmentId: s.departmentId,
      departmentCode: s.departmentCode,
      departmentName: s.departmentName,
      programmeId: s.programmeId,
      programmeCode: s.programmeCode,
      batchId: s.batchId,
      batchName: s.batchName,
      sectionId: s.sectionId,
      sectionName: s.sectionName,
      currentSemester: s.currentSemester,
      yearOfStudy,
      admissionYear: s.admissionYear,
      enrollmentStatus: s.enrollmentStatus,
      accountStatus: s.accountStatus || 'PENDING_VERIFICATION',
      totalConductedClasses: overallAtt.applicableTotal,
      totalAttendedClasses: overallAtt.attendedEffective,
      attendancePercentage,
      attendanceIntelligence,
      subjectAttendance,
      cgpa,
      latestSgpa,
      sgpaBySemester,
      activeBacklogs,
      averageInternalPercentage,
      internalMarksCount: mList.length,
      pendingOdCount: odStats.pending,
      approvedOdCount: odStats.approved,
      totalOdCount: odStats.total,
      verifiedInternshipsCount,
      ongoingInternshipsCount,
      pendingInternshipsCount,
      totalInternshipsCount: sInterns.length,
      internships: sInterns.map((i) => ({
        id: i.id,
        organization: i.organization,
        title: i.internshipTitle,
        type: i.internshipType,
        duration: i.duration,
        domain: i.domain,
        verificationStatus: i.verificationStatus,
      })),
      verifiedCertificationsCount: verifiedCerts.length,
      pendingCertificationsCount,
      hasGlobalisationVerified,
      certifications: sCerts.map((c) => ({
        id: c.id,
        name: c.certificateName,
        provider: c.issuingOrganization,
        category: c.category,
        verificationStatus: c.verificationStatus,
      })),
      customFields: cfByStudent.get(s.id) || {},
      risk,
      scorecard,
      placementEvaluations,
      isPlacementEligibleAny,
    };
  });

  return {
    scopeDescription: describeUserDataScope(ctx),
    attendanceThreshold: attPolicy.minimumAttendancePercentage,
    warningThreshold: attPolicy.warningThresholdPercentage,
    scorecardPolicy,
    placementCriteria,
    students: enriched.sort((a, b) => a.registerNumber.localeCompare(b.registerNumber)),
    generatedAt: new Date().toISOString(),
  };
}
