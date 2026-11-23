import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  classSessions,
  departments,
  faculty,
  importJobs,
  internalAssessments,
  internalMarkImportJobs,
  internalMarks,
  mentorAssignments,
  odApplications,
  placementEligibilityCriteria,
  scorecardPolicies,
  semesterResultImportJobs,
  semesterResults,
  smartQueryHistory,
  studentCustomFields,
  studentCustomFieldValues,
  studentServiceRequests,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { writeAuditLog } from '../audit.ts';
import {
  loadAuthorizedStudentDataset,
  type EnrichedStudentRecord,
} from '../services/studentDatasetService.ts';
import { hasAnyRole } from '../../utils/rbac.ts';

const router = Router();

function filterDatasetStudents(
  list: EnrichedStudentRecord[],
  query: Record<string, unknown>
): EnrichedStudentRecord[] {
  const batch = String(query.batch || '').trim();
  const section = String(query.section || '').trim().toUpperCase();
  const semester = query.semester ? Number(query.semester) : null;
  return list.filter((s) => {
    if (batch && s.batchName !== batch) return false;
    if (section && s.sectionName.toUpperCase() !== section) return false;
    if (semester && Number.isFinite(semester) && s.currentSemester !== semester) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// 1. Department Overview Analytics
// ---------------------------------------------------------------------------

router.get(
  '/overview',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const filtered = filterDatasetStudents(dataset.students, req.query as Record<string, unknown>);

      const [facRows, mentorRows] = await Promise.all([
        db.select({ id: faculty.id }).from(faculty),
        db.select({ mentorId: mentorAssignments.mentorId }).from(mentorAssignments),
      ]);

      const totalStudents = filtered.length;
      const activeStudents = filtered.filter((s) => s.enrollmentStatus === 'ACTIVE').length;
      const cgpas = filtered.map((s) => s.cgpa).filter((v): v is number => v !== null);
      const avgCgpa =
        cgpas.length > 0
          ? Math.round((cgpas.reduce((a, b) => a + b, 0) / cgpas.length) * 100) / 100
          : null;

      const internals = filtered
        .map((s) => s.averageInternalPercentage)
        .filter((v): v is number => v !== null);
      const avgInternalMarks =
        internals.length > 0
          ? Math.round((internals.reduce((a, b) => a + b, 0) / internals.length) * 10) / 10
          : null;

      const atts = filtered
        .map((s) => s.attendancePercentage)
        .filter((v): v is number => v !== null);
      const overallAttendance =
        atts.length > 0
          ? Math.round((atts.reduce((a, b) => a + b, 0) / atts.length) * 10) / 10
          : null;

      const belowThresholdCount = filtered.filter(
        (s) => s.attendancePercentage !== null && s.attendancePercentage < dataset.attendanceThreshold
      ).length;
      const studentsWithBacklogs = filtered.filter((s) => s.activeBacklogs > 0).length;
      const studentsWithVerifiedInternship = filtered.filter(
        (s) => s.verifiedInternshipsCount > 0
      ).length;
      const studentsWithVerifiedCert = filtered.filter(
        (s) => s.verifiedCertificationsCount > 0
      ).length;

      const batchesSet = Array.from(new Set(dataset.students.map((s) => s.batchName))).sort();
      const sectionsSet = Array.from(new Set(dataset.students.map((s) => s.sectionName))).sort();
      const semestersSet = Array.from(new Set(dataset.students.map((s) => s.currentSemester))).sort(
        (a, b) => a - b
      );

      res.json({
        scopeDescription: dataset.scopeDescription,
        attendanceThreshold: dataset.attendanceThreshold,
        filters: { batches: batchesSet, sections: sectionsSet, semesters: semestersSet },
        kpis: {
          totalStudents,
          activeStudents,
          totalFaculty: facRows.length,
          totalMentors: new Set(mentorRows.map((m) => m.mentorId)).size,
          averageCgpa: avgCgpa,
          averageInternalPercentage: avgInternalMarks,
          overallAttendancePercentage: overallAttendance,
          studentsBelowAttendanceThreshold: belowThresholdCount,
          studentsWithBacklogs,
          internshipCompletionRate:
            totalStudents > 0
              ? Math.round((studentsWithVerifiedInternship / totalStudents) * 1000) / 10
              : 0,
          certificationCompletionRate:
            totalStudents > 0
              ? Math.round((studentsWithVerifiedCert / totalStudents) * 1000) / 10
              : 0,
          placementEligibleCount: filtered.filter((s) => s.isPlacementEligibleAny).length,
        },
        generatedAt: dataset.generatedAt,
      });
    } catch (error) {
      console.error('Analytics overview error:', error);
      res.status(500).json({ error: 'Failed to load department analytics overview.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 2. Advanced Academic Performance Analytics
// ---------------------------------------------------------------------------

router.get(
  '/academic',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const filtered = filterDatasetStudents(dataset.students, req.query as Record<string, unknown>);
      const allowedIds = new Set(filtered.map((s) => s.id));

      // CGPA distribution buckets
      const buckets = [
        { range: '9.0 – 10.0', count: 0 },
        { range: '8.0 – 8.99', count: 0 },
        { range: '7.0 – 7.99', count: 0 },
        { range: '6.0 – 6.99', count: 0 },
        { range: 'Below 6.0', count: 0 },
      ];
      for (const s of filtered) {
        if (s.cgpa === null) continue;
        if (s.cgpa >= 9) buckets[0].count += 1;
        else if (s.cgpa >= 8) buckets[1].count += 1;
        else if (s.cgpa >= 7) buckets[2].count += 1;
        else if (s.cgpa >= 6) buckets[3].count += 1;
        else buckets[4].count += 1;
      }

      // Section-wise & Batch-wise comparison
      const bySection = new Map<string, EnrichedStudentRecord[]>();
      const byBatch = new Map<string, EnrichedStudentRecord[]>();
      for (const s of filtered) {
        const sKey = `Section ${s.sectionName}`;
        bySection.set(sKey, [...(bySection.get(sKey) || []), s]);
        byBatch.set(s.batchName, [...(byBatch.get(s.batchName) || []), s]);
      }

      const summarizeGroup = (label: string, arr: EnrichedStudentRecord[]) => {
        const c = arr.map((x) => x.cgpa).filter((v): v is number => v !== null);
        const a = arr.map((x) => x.attendancePercentage).filter((v): v is number => v !== null);
        const im = arr.map((x) => x.averageInternalPercentage).filter((v): v is number => v !== null);
        return {
          label,
          studentCount: arr.length,
          avgCgpa: c.length ? Math.round((c.reduce((p, q) => p + q, 0) / c.length) * 100) / 100 : 0,
          avgAttendance: a.length ? Math.round((a.reduce((p, q) => p + q, 0) / a.length) * 10) / 10 : 0,
          avgInternalPct: im.length ? Math.round((im.reduce((p, q) => p + q, 0) / im.length) * 10) / 10 : 0,
        };
      };

      const sectionComparison = Array.from(bySection.entries()).map(([k, v]) => summarizeGroup(k, v));
      const batchComparison = Array.from(byBatch.entries()).map(([k, v]) => summarizeGroup(k, v));

      // Internal assessments: Subject-wise averages, CLA-1 vs CLA-2, Task-wise
      const [assessRows, markRows, semResRows] = await Promise.all([
        db.select().from(internalAssessments),
        db.select().from(internalMarks),
        db.select().from(semesterResults),
      ]);

      const assessById = new Map(assessRows.map((a) => [a.id, a]));
      const subjectPctMap = new Map<string, { subjectCode: string; subjectName: string; vals: number[] }>();
      const assessmentCompareMap = new Map<string, { assessmentCode: string; assessmentType: string; vals: number[] }>();

      for (const m of markRows) {
        if (!allowedIds.has(m.studentId)) continue;
        if (m.status !== 'MARKED' || m.obtainedMarks === null) continue;
        const a = assessById.get(m.assessmentId);
        if (!a || a.maxMarks <= 0) continue;
        if (a.publicationStatus !== 'PUBLISHED' && a.publicationStatus !== 'LOCKED') continue;
        const pct = (m.obtainedMarks / a.maxMarks) * 100;

        const subEntry = subjectPctMap.get(a.subjectCode) || {
          subjectCode: a.subjectCode,
          subjectName: a.subjectName,
          vals: [],
        };
        subEntry.vals.push(pct);
        subjectPctMap.set(a.subjectCode, subEntry);

        const codeKey = a.assessmentCode.toUpperCase();
        const cmpEntry = assessmentCompareMap.get(codeKey) || {
          assessmentCode: codeKey,
          assessmentType: a.assessmentType,
          vals: [],
        };
        cmpEntry.vals.push(pct);
        assessmentCompareMap.set(codeKey, cmpEntry);
      }

      const subjectAverages = Array.from(subjectPctMap.values()).map((x) => ({
        subjectCode: x.subjectCode,
        subjectName: x.subjectName,
        averagePercentage:
          Math.round((x.vals.reduce((p, q) => p + q, 0) / x.vals.length) * 10) / 10,
        entriesCount: x.vals.length,
      }));

      const assessmentComparison = Array.from(assessmentCompareMap.values())
        .sort((a, b) => a.assessmentCode.localeCompare(b.assessmentCode))
        .map((x) => ({
          assessmentCode: x.assessmentCode,
          assessmentType: x.assessmentType,
          averagePercentage:
            Math.round((x.vals.reduce((p, q) => p + q, 0) / x.vals.length) * 10) / 10,
          submissions: x.vals.length,
        }));

      // Subject failure analysis from published semester results
      const failureMap = new Map<
        string,
        { subjectCode: string; subjectName: string; total: number; failed: number }
      >();
      for (const r of semResRows) {
        if (!allowedIds.has(r.studentId)) continue;
        if (r.publicationStatus !== 'PUBLISHED' && r.publicationStatus !== 'LOCKED') continue;
        const cur = failureMap.get(r.subjectCode) || {
          subjectCode: r.subjectCode,
          subjectName: r.subjectName,
          total: 0,
          failed: 0,
        };
        cur.total += 1;
        if (r.resultStatus === 'FAIL' || r.resultStatus === 'ABSENT') cur.failed += 1;
        failureMap.set(r.subjectCode, cur);
      }

      const subjectFailureAnalysis = Array.from(failureMap.values()).map((x) => ({
        ...x,
        passRate: x.total > 0 ? Math.round(((x.total - x.failed) / x.total) * 1000) / 10 : 100,
      }));

      // Top performers & Students needing support
      const topPerformers = [...filtered]
        .filter((s) => s.cgpa !== null)
        .sort((a, b) => (b.cgpa ?? 0) - (a.cgpa ?? 0))
        .slice(0, 10)
        .map((s) => ({
          id: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          section: s.sectionName,
          semester: s.currentSemester,
          cgpa: s.cgpa,
          attendancePercentage: s.attendancePercentage,
        }));

      const supportRequired = filtered
        .filter((s) => s.risk.riskLevel !== 'LOW')
        .sort((a, b) => b.risk.score - a.risk.score)
        .slice(0, 20)
        .map((s) => ({
          id: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          section: s.sectionName,
          cgpa: s.cgpa,
          attendancePercentage: s.attendancePercentage,
          activeBacklogs: s.activeBacklogs,
          riskLevel: s.risk.riskLevel,
          factors: s.risk.factors,
        }));

      res.json({
        cgpaDistribution: buckets,
        subjectAverages,
        assessmentComparison,
        sectionComparison,
        batchComparison,
        subjectFailureAnalysis,
        topPerformers,
        supportRequired,
      });
    } catch (error) {
      console.error('Academic analytics error:', error);
      res.status(500).json({ error: 'Failed to load academic analytics.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 3. Attendance Intelligence
// ---------------------------------------------------------------------------

router.get(
  '/attendance',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const filtered = filterDatasetStudents(dataset.students, req.query as Record<string, unknown>);

      const atts = filtered
        .map((s) => s.attendancePercentage)
        .filter((v): v is number => v !== null);
      const departmentAttendance =
        atts.length > 0
          ? Math.round((atts.reduce((a, b) => a + b, 0) / atts.length) * 10) / 10
          : null;

      const below75 = filtered.filter(
        (s) => s.attendancePercentage !== null && s.attendancePercentage < dataset.attendanceThreshold
      );
      const between75And80 = filtered.filter(
        (s) =>
          s.attendancePercentage !== null &&
          s.attendancePercentage >= dataset.attendanceThreshold &&
          s.attendancePercentage < dataset.warningThreshold
      );
      const above90 = filtered.filter(
        (s) => s.attendancePercentage !== null && s.attendancePercentage >= 90
      );

      // Subject-wise aggregation
      const subMap = new Map<string, { subjectCode: string; subjectName: string; conducted: number; attended: number; shortageStudents: number }>();
      for (const s of filtered) {
        for (const sub of s.subjectAttendance) {
          const cur = subMap.get(sub.subjectCode) || {
            subjectCode: sub.subjectCode,
            subjectName: sub.subjectName,
            conducted: 0,
            attended: 0,
            shortageStudents: 0,
          };
          cur.conducted += sub.conducted;
          cur.attended += sub.attended;
          if (sub.intelligence.isShortage) cur.shortageStudents += 1;
          subMap.set(sub.subjectCode, cur);
        }
      }

      const subjectWise = Array.from(subMap.values()).map((x) => ({
        ...x,
        averagePercentage: x.conducted > 0 ? Math.round((x.attended / x.conducted) * 1000) / 10 : 0,
      }));

      // Daily & Monthly trends from class_sessions
      const sessions = await db
        .select({
          id: classSessions.id,
          sessionDate: classSessions.sessionDate,
          subjectCode: classSessions.subjectCode,
          facultyId: classSessions.facultyId,
          status: classSessions.status,
          facultyName: faculty.fullName,
        })
        .from(classSessions)
        .leftJoin(faculty, eq(classSessions.facultyId, faculty.id))
        .orderBy(desc(classSessions.sessionDate))
        .limit(120);

      const dailyMap = new Map<string, number>();
      const monthlyMap = new Map<string, number>();
      const facultySessionsMap = new Map<string, { facultyName: string; sessionsCount: number }>();
      for (const sess of sessions) {
        if (sess.status === 'CANCELLED') continue;
        dailyMap.set(sess.sessionDate, (dailyMap.get(sess.sessionDate) || 0) + 1);
        const ym = sess.sessionDate.slice(0, 7);
        monthlyMap.set(ym, (monthlyMap.get(ym) || 0) + 1);
        const fKey = sess.facultyName || 'Department Faculty';
        const cur = facultySessionsMap.get(fKey) || { facultyName: fKey, sessionsCount: 0 };
        cur.sessionsCount += 1;
        facultySessionsMap.set(fKey, cur);
      }

      const sectionMap = new Map<string, number[]>();
      for (const s of filtered) {
        if (s.attendancePercentage === null) continue;
        const k = `Section ${s.sectionName}`;
        sectionMap.set(k, [...(sectionMap.get(k) || []), s.attendancePercentage]);
      }

      res.json({
        threshold: dataset.attendanceThreshold,
        warningThreshold: dataset.warningThreshold,
        departmentAttendancePercentage: departmentAttendance,
        brackets: {
          belowThreshold: below75.length,
          warningBand: between75And80.length,
          healthyBand: filtered.length - below75.length - between75And80.length - above90.length,
          above90: above90.length,
        },
        subjectWise,
        sectionComparison: Array.from(sectionMap.entries()).map(([section, vals]) => ({
          section,
          averagePercentage: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10,
          studentsCount: vals.length,
        })),
        facultySessionStats: Array.from(facultySessionsMap.values()),
        dailySessionTrend: Array.from(dailyMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .slice(-14)
          .map(([date, sessionsConducted]) => ({ date, sessionsConducted })),
        monthlySessionTrend: Array.from(monthlyMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([month, sessionsConducted]) => ({ month, sessionsConducted })),
        studentShortageAnalysis: filtered.map((s) => ({
          studentId: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          section: s.sectionName,
          conductedClasses: s.attendanceIntelligence.conductedClasses,
          attendedClasses: s.attendanceIntelligence.attendedClasses,
          currentPercentage: s.attendanceIntelligence.currentPercentage,
          isShortage: s.attendanceIntelligence.isShortage,
          isWarning: s.attendanceIntelligence.isWarning,
          classesNeededToReachThreshold: s.attendanceIntelligence.classesNeededToReachThreshold,
          maxClassesCanMiss: s.attendanceIntelligence.maxClassesCanMiss,
          projectedPercentageAt90Percent: s.attendanceIntelligence.projectedPercentageAt90Percent,
          projectionNote: s.attendanceIntelligence.projectionNote,
        })),
      });
    } catch (error) {
      console.error('Attendance intelligence error:', error);
      res.status(500).json({ error: 'Failed to load attendance intelligence.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. Internship & Certification Intelligence + Student Development Scorecard
// ---------------------------------------------------------------------------

router.get(
  '/internships',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const filtered = filterDatasetStudents(dataset.students, req.query as Record<string, unknown>);

      let total = 0;
      let completedVerified = 0;
      let ongoing = 0;
      let pendingVerification = 0;
      const byCompany = new Map<string, number>();
      const byDomain = new Map<string, number>();
      const byDuration = new Map<string, number>();

      for (const s of filtered) {
        total += s.totalInternshipsCount;
        completedVerified += s.verifiedInternshipsCount;
        ongoing += s.ongoingInternshipsCount;
        pendingVerification += s.pendingInternshipsCount;
        for (const i of s.internships) {
          byCompany.set(i.organization, (byCompany.get(i.organization) || 0) + 1);
          byDomain.set(i.domain, (byDomain.get(i.domain) || 0) + 1);
          byDuration.set(i.duration, (byDuration.get(i.duration) || 0) + 1);
        }
      }

      const studentsWithoutInternships = filtered
        .filter((s) => s.verifiedInternshipsCount === 0)
        .map((s) => ({
          id: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          batchName: s.batchName,
          sectionName: s.sectionName,
          pendingSubmissions: s.pendingInternshipsCount,
        }));

      res.json({
        summary: {
          totalSubmissions: total,
          completedVerified,
          ongoing,
          pendingVerification,
          studentsWithoutVerifiedInternship: studentsWithoutInternships.length,
        },
        byCompany: Array.from(byCompany.entries()).map(([name, count]) => ({ name, count })),
        byDomain: Array.from(byDomain.entries()).map(([name, count]) => ({ name, count })),
        byDuration: Array.from(byDuration.entries()).map(([name, count]) => ({ name, count })),
        studentsWithoutInternships,
      });
    } catch (error) {
      console.error('Internship analytics error:', error);
      res.status(500).json({ error: 'Failed to load internship intelligence.' });
    }
  }
);

router.get(
  '/certifications',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const filtered = filterDatasetStudents(dataset.students, req.query as Record<string, unknown>);
      const providerFilter = String(req.query.provider || '').trim().toLowerCase();
      const categoryFilter = String(req.query.category || '').trim().toLowerCase();
      const statusFilter = String(req.query.verificationStatus || '').trim().toUpperCase();

      let verifiedTotal = 0;
      let pendingTotal = 0;
      const byProvider = new Map<string, number>();
      const byCategory = new Map<string, number>();
      const byBatch = new Map<string, number>();

      for (const s of filtered) {
        for (const c of s.certifications) {
          if (providerFilter && !c.provider.toLowerCase().includes(providerFilter)) continue;
          if (categoryFilter && !c.category.toLowerCase().includes(categoryFilter)) continue;
          if (statusFilter && c.verificationStatus !== statusFilter) continue;

          if (c.verificationStatus === 'VERIFIED') verifiedTotal += 1;
          if (c.verificationStatus === 'PENDING_VERIFICATION') pendingTotal += 1;
          byProvider.set(c.provider, (byProvider.get(c.provider) || 0) + 1);
          byCategory.set(c.category, (byCategory.get(c.category) || 0) + 1);
          byBatch.set(s.batchName, (byBatch.get(s.batchName) || 0) + 1);
        }
      }

      const studentsWithoutCertifications = filtered
        .filter((s) => s.verifiedCertificationsCount === 0)
        .map((s) => ({
          id: s.id,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          batchName: s.batchName,
          sectionName: s.sectionName,
          hasGlobalisationVerified: s.hasGlobalisationVerified,
        }));

      const scorecards = filtered.map((s) => ({
        studentId: s.id,
        registerNumber: s.registerNumber,
        fullName: s.fullName,
        section: s.sectionName,
        ...s.scorecard,
      }));

      res.json({
        summary: {
          verifiedCertifications: verifiedTotal,
          pendingVerification: pendingTotal,
          studentsWithoutCertifications: studentsWithoutCertifications.length,
          studentsWithGlobalisation: filtered.filter((s) => s.hasGlobalisationVerified).length,
          meetingConfiguredCertTarget: filtered.filter(
            (s) => s.verifiedCertificationsCount >= dataset.scorecardPolicy.requiredCertificationsCount
          ).length,
        },
        byProvider: Array.from(byProvider.entries()).map(([name, count]) => ({ name, count })),
        byCategory: Array.from(byCategory.entries()).map(([name, count]) => ({ name, count })),
        byBatch: Array.from(byBatch.entries()).map(([name, count]) => ({ name, count })),
        studentsWithoutCertifications,
        scorecardPolicy: dataset.scorecardPolicy,
        scorecards,
      });
    } catch (error) {
      console.error('Certification analytics error:', error);
      res.status(500).json({ error: 'Failed to load certification intelligence.' });
    }
  }
);

const scorecardPolicySchema = z.object({
  academicWeight: z.number().int().min(0).max(100),
  attendanceWeight: z.number().int().min(0).max(100),
  internshipWeight: z.number().int().min(0).max(100),
  certificationWeight: z.number().int().min(0).max(100),
  requiredCertificationsCount: z.number().int().min(1).max(20),
  requiredInternshipsCount: z.number().int().min(1).max(10),
});

router.put(
  '/scorecard-policy',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = scorecardPolicySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid scorecard weights.' });
        return;
      }
      const d = parsed.data;
      if (d.academicWeight + d.attendanceWeight + d.internshipWeight + d.certificationWeight !== 100) {
        res.status(400).json({ error: 'Scorecard weights must sum to exactly 100.' });
        return;
      }
      const [dept] = await db.select().from(departments).limit(1);
      const deptId = req.authUser!.departmentId || dept?.id;
      if (!deptId) {
        res.status(400).json({ error: 'Department not configured.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(scorecardPolicies)
        .where(eq(scorecardPolicies.departmentId, deptId));

      if (existing) {
        await db
          .update(scorecardPolicies)
          .set({ ...d, updatedBy: req.authUser!.userId, updatedAt: new Date() })
          .where(eq(scorecardPolicies.id, existing.id));
      } else {
        await db.insert(scorecardPolicies).values({
          departmentId: deptId,
          ...d,
          updatedBy: req.authUser!.userId,
        });
      }

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'SCORECARD_POLICY_UPDATED',
        entityType: 'SCORECARD_POLICY',
        newValues: d,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true, policy: d });
    } catch (error) {
      console.error('Update scorecard policy error:', error);
      res.status(500).json({ error: 'Failed to update scorecard policy.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. Placement Readiness Analytics & Configurable Eligibility Engine
// ---------------------------------------------------------------------------

router.get(
  '/placement',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const filtered = filterDatasetStudents(dataset.students, req.query as Record<string, unknown>);
      const selectedCriteriaId =
        String(req.query.criteriaId || '').trim() || dataset.placementCriteria[0]?.id || null;
      const activeRule =
        dataset.placementCriteria.find((c) => c.id === selectedCriteriaId) || null;

      const evaluations = activeRule
        ? filtered
            .map((s) => s.placementEvaluations[activeRule.id])
            .filter((e): e is NonNullable<typeof e> => Boolean(e))
        : [];

      const eligible = evaluations.filter((e) => e.status === 'ELIGIBLE');
      const conditional = evaluations.filter((e) => e.status === 'CONDITIONAL');
      const notEligible = evaluations.filter((e) => e.status === 'NOT_ELIGIBLE');

      // Gap breakdowns
      const gaps = {
        cgpaGap: evaluations.filter((e) => e.reasons.some((r) => r.includes('CGPA'))).length,
        backlogGap: evaluations.filter((e) => e.reasons.some((r) => r.includes('backlog'))).length,
        attendanceGap: evaluations.filter((e) => e.reasons.some((r) => r.includes('Attendance'))).length,
        internshipGap: evaluations.filter((e) => e.reasons.some((r) => r.includes('internship'))).length,
        certificationGap: evaluations.filter((e) =>
          e.reasons.some((r) => r.includes('certification') || r.includes('Globalisation'))
        ).length,
      };

      const sectionBreakdownMap = new Map<string, { section: string; eligible: number; conditional: number; notEligible: number }>();
      for (const ev of evaluations) {
        const key = `Section ${ev.sectionName}`;
        const cur = sectionBreakdownMap.get(key) || {
          section: key,
          eligible: 0,
          conditional: 0,
          notEligible: 0,
        };
        if (ev.status === 'ELIGIBLE') cur.eligible += 1;
        else if (ev.status === 'CONDITIONAL') cur.conditional += 1;
        else cur.notEligible += 1;
        sectionBreakdownMap.set(key, cur);
      }

      res.json({
        criteriaList: dataset.placementCriteria,
        selectedCriteria: activeRule,
        summary: {
          totalEvaluated: evaluations.length,
          eligibleCount: eligible.length,
          conditionalCount: conditional.length,
          notEligibleCount: notEligible.length,
          eligibilityRate:
            evaluations.length > 0
              ? Math.round((eligible.length / evaluations.length) * 1000) / 10
              : 0,
        },
        gaps,
        sectionBreakdown: Array.from(sectionBreakdownMap.values()),
        evaluations,
      });
    } catch (error) {
      console.error('Placement analytics error:', error);
      res.status(500).json({ error: 'Failed to load placement readiness analytics.' });
    }
  }
);

const placementCriteriaSchema = z.object({
  companyName: z.string().min(2).max(120),
  roleTitle: z.string().max(120).optional().nullable(),
  minimumCgpa: z.number().min(0).max(10),
  maximumActiveBacklogs: z.number().int().min(0).max(10),
  minimumAttendance: z.number().min(0).max(100),
  requiredCertifications: z.array(z.string().max(80)).max(10).default([]),
  requiredInternship: z.boolean().default(false),
  requiredGlobalisation: z.boolean().default(false),
  eligibleBatches: z.array(z.string().max(40)).max(10).default([]),
  notes: z.string().max(500).optional().nullable(),
});

router.post(
  '/placement/criteria',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = placementCriteriaSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid eligibility criteria.' });
        return;
      }
      const [dept] = await db.select().from(departments).limit(1);
      const deptId = req.authUser!.departmentId || dept?.id;
      if (!deptId) {
        res.status(400).json({ error: 'Department not configured.' });
        return;
      }

      const [created] = await db
        .insert(placementEligibilityCriteria)
        .values({
          departmentId: deptId,
          ...parsed.data,
          createdBy: req.authUser!.userId,
          updatedBy: req.authUser!.userId,
        })
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'PLACEMENT_CRITERIA_CREATED',
        entityType: 'PLACEMENT_CRITERIA',
        entityId: created.id,
        newValues: parsed.data,
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ criteria: created });
    } catch (error) {
      console.error('Create placement criteria error:', error);
      res.status(500).json({ error: 'Failed to save placement criteria.' });
    }
  }
);

router.delete(
  '/placement/criteria/:id',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      await db
        .update(placementEligibilityCriteria)
        .set({ isActive: false, updatedBy: req.authUser!.userId, updatedAt: new Date() })
        .where(eq(placementEligibilityCriteria.id, String(req.params.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Deactivate placement criteria error:', error);
      res.status(500).json({ error: 'Failed to deactivate placement criteria.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 6. Academic Risk & Single-Student Performance Profile
// ---------------------------------------------------------------------------

router.get(
  '/academic-risk',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const filtered = filterDatasetStudents(dataset.students, req.query as Record<string, unknown>);
      const counts = { LOW: 0, MODERATE: 0, HIGH: 0, CRITICAL: 0 };
      for (const s of filtered) counts[s.risk.riskLevel] += 1;

      res.json({
        counts,
        disclaimer:
          'Rule-based departmental support indicators for authorized staff review, not definitive academic judgments.',
        students: filtered
          .map((s) => ({
            studentId: s.id,
            registerNumber: s.registerNumber,
            fullName: s.fullName,
            batchName: s.batchName,
            sectionName: s.sectionName,
            cgpa: s.cgpa,
            attendancePercentage: s.attendancePercentage,
            activeBacklogs: s.activeBacklogs,
            riskLevel: s.risk.riskLevel,
            riskScore: s.risk.score,
            factors: s.risk.factors,
          }))
          .sort((a, b) => b.riskScore - a.riskScore),
      });
    } catch (error) {
      console.error('Academic risk analytics error:', error);
      res.status(500).json({ error: 'Failed to load academic risk analytics.' });
    }
  }
);

router.get('/student-profile/:studentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dataset = await loadAuthorizedStudentDataset(req.authUser!);
    const targetId = String(req.params.studentId);
    const student = dataset.students.find((s) => s.id === targetId);
    if (!student) {
      res.status(403).json({ error: 'Student record not found or outside your authorized scope.' });
      return;
    }
    res.json({ student });
  } catch (error) {
    console.error('Student performance profile error:', error);
    res.status(500).json({ error: 'Failed to load student performance profile.' });
  }
});

// ---------------------------------------------------------------------------
// 7. HOD & Admin Insights + Data Quality Dashboard
// ---------------------------------------------------------------------------

router.get(
  '/admin-insights',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const allStudents = dataset.students;

      const [
        pendingOds,
        pendingServices,
        studentImports,
        marksImports,
        resultImports,
        recentQueries,
        cfDefs,
        cfVals,
      ] = await Promise.all([
        db.select().from(odApplications),
        db.select().from(studentServiceRequests),
        db.select().from(importJobs).orderBy(desc(importJobs.createdAt)).limit(20),
        db.select().from(internalMarkImportJobs).orderBy(desc(internalMarkImportJobs.uploadedAt)).limit(20),
        db.select().from(semesterResultImportJobs).orderBy(desc(semesterResultImportJobs.uploadedAt)).limit(20),
        db.select().from(smartQueryHistory).orderBy(desc(smartQueryHistory.createdAt)).limit(50),
        db.select().from(studentCustomFields).where(eq(studentCustomFields.isActive, true)),
        db.select().from(studentCustomFieldValues),
      ]);

      const pendingOdCount = pendingOds.filter((o) =>
        ['PENDING_MENTOR', 'PENDING_HOD', 'PENDING_FINAL_APPROVAL', 'NEEDS_INFORMATION'].includes(
          o.workflowStatus
        )
      ).length;
      const pendingServiceCount = pendingServices.filter((sr) =>
        ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION'].includes(sr.status)
      ).length;

      // Data Quality Checks (Actionable, never silently mutating source records)
      const missingContacts = allStudents.filter((s) => !s.phoneNumber || !s.personalEmail);
      const missingAttendance = allStudents.filter((s) => s.totalConductedClasses === 0);
      const missingMarks = allStudents.filter((s) => s.internalMarksCount === 0);
      const missingResults = allStudents.filter(
        (s) => s.currentSemester > 1 && s.sgpaBySemester.length === 0
      );
      const unverifiedCertsCount = allStudents.reduce(
        (acc, s) => acc + s.pendingCertificationsCount,
        0
      );
      const unverifiedInternsCount = allStudents.reduce(
        (acc, s) => acc + s.pendingInternshipsCount,
        0
      );

      // Required custom fields completeness
      const requiredCfs = cfDefs.filter((f) => f.isRequired);
      const cfSet = new Set(cfVals.map((v) => `${v.studentId}:${v.fieldId}`));
      let missingRequiredCustomFields = 0;
      for (const s of allStudents) {
        for (const f of requiredCfs) {
          if (!cfSet.has(`${s.id}:${f.id}`)) missingRequiredCustomFields += 1;
        }
      }

      const dataQualityChecks = [
        {
          key: 'missing_contacts',
          title: 'Incomplete Student Contact Details',
          description: 'Students missing phone number or personal recovery email.',
          count: missingContacts.length,
          severity: missingContacts.length > 0 ? 'WARNING' : 'OK',
          actionPath: '/students',
          actionLabel: 'Review Student Directory',
        },
        {
          key: 'missing_attendance',
          title: 'Students Without Attendance Sessions',
          description: 'Enrolled students with zero recorded attendance sessions.',
          count: missingAttendance.length,
          severity: missingAttendance.length > 0 ? 'WARNING' : 'OK',
          actionPath: hasAnyRole(req.authUser!.roles, ['ADMIN']) ? '/admin/attendance' : '/hod/attendance',
          actionLabel: 'Inspect Attendance',
        },
        {
          key: 'missing_internal_marks',
          title: 'Missing Published Internal Marks',
          description: 'Students with no published CLA or Task internal mark entries.',
          count: missingMarks.length,
          severity: missingMarks.length > 0 ? 'WARNING' : 'OK',
          actionPath: '/faculty/academics/internal-marks/upload',
          actionLabel: 'Upload Internal Marks',
        },
        {
          key: 'missing_semester_results',
          title: 'Incomplete Semester Result Imports',
          description: 'Semester 2+ students without published semester examination results.',
          count: missingResults.length,
          severity: missingResults.length > 0 ? 'WARNING' : 'OK',
          actionPath: '/hod/academics/semester-results/upload',
          actionLabel: 'Upload Semester Results',
        },
        {
          key: 'unverified_certifications',
          title: 'Unverified Student Certifications',
          description: 'Submitted certifications pending staff verification.',
          count: unverifiedCertsCount,
          severity: unverifiedCertsCount > 0 ? 'INFO' : 'OK',
          actionPath: '/hod/services',
          actionLabel: 'Verify Certifications',
        },
        {
          key: 'unverified_internships',
          title: 'Unverified Internship Submissions',
          description: 'Student internship records awaiting staff verification.',
          count: unverifiedInternsCount,
          severity: unverifiedInternsCount > 0 ? 'INFO' : 'OK',
          actionPath: '/hod/services',
          actionLabel: 'Verify Internships',
        },
        {
          key: 'missing_custom_fields',
          title: 'Missing Required Custom Attributes',
          description: 'Required department custom fields without recorded values.',
          count: missingRequiredCustomFields,
          severity: missingRequiredCustomFields > 0 ? 'WARNING' : 'OK',
          actionPath: '/custom-fields',
          actionLabel: 'Review Custom Fields',
        },
      ];

      res.json({
        operations: {
          pendingOdApprovals: pendingOdCount,
          pendingServiceRequests: pendingServiceCount,
          totalStudentImports: studentImports.length,
          totalInternalMarksImports: marksImports.length,
          totalSemesterResultImports: resultImports.length,
          totalSmartQueriesLogged: recentQueries.length,
          smartQuerySuccessRate:
            recentQueries.length > 0
              ? Math.round(
                  (recentQueries.filter((q) => q.executionStatus === 'SUCCESS').length /
                    recentQueries.length) *
                    100
                )
              : 100,
        },
        dataQualityChecks,
        generatedAt: dataset.generatedAt,
      });
    } catch (error) {
      console.error('Admin insights error:', error);
      res.status(500).json({ error: 'Failed to load administrative insights.' });
    }
  }
);

export default router;
