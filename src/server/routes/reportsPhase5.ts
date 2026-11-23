import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  aiServiceHealthLogs,
  alertDispatchLogs,
  generatedReports,
  notifications,
  odApplications,
  students,
  userDashboardPreferences,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { createNotification, writeAuditLog } from '../audit.ts';
import { checkOllamaHealth } from '../services/ollamaService.ts';
import {
  loadAuthorizedStudentDataset,
  type EnrichedStudentRecord,
} from '../services/studentDatasetService.ts';
import {
  buildCsvReportBuffer,
  buildPdfReportBuffer,
  buildXlsxReportBuffer,
  type ReportTableSpec,
} from '../services/reportGeneratorService.ts';
import { hasAnyRole } from '../../utils/rbac.ts';

const router = Router();

export const REPORT_TYPES = [
  { key: 'STUDENT_ACADEMIC', label: 'Student Academic Report', description: 'CGPA, latest SGPA, internal average, and backlog status per student.' },
  { key: 'STUDENT_ATTENDANCE', label: 'Student Attendance Report', description: 'Overall conducted/attended classes, percentage, shortage status, and recovery math.' },
  { key: 'SUBJECT_ATTENDANCE', label: 'Subject-Wise Attendance Report', description: 'Per-student, per-subject attendance counts and shortage classification.' },
  { key: 'CLASS_ATTENDANCE_SUMMARY', label: 'Class Attendance Summary', description: 'Section-level attendance averages and shortage counts.' },
  { key: 'INTERNAL_MARKS', label: 'Internal Marks Report', description: 'Published CLA and Task internal performance summary per student.' },
  { key: 'SEMESTER_RESULTS', label: 'Semester Result Report', description: 'Semester-by-semester SGPA, credits earned, and backlog count.' },
  { key: 'CGPA_REPORT', label: 'CGPA Standing Report', description: 'Ranked cumulative GPA standing across authorized students.' },
  { key: 'CERTIFICATION_REPORT', label: 'Certification Report', description: 'Verified and pending technical & globalisation certifications.' },
  { key: 'INTERNSHIP_REPORT', label: 'Internship Report', description: 'Verified completed, ongoing, and pending internship records.' },
  { key: 'OD_APPLICATION_REPORT', label: 'OD Application Report', description: 'Online Duty applications, workflow status, and exception requests.' },
  { key: 'PLACEMENT_ELIGIBILITY', label: 'Placement Eligibility Report', description: 'Student eligibility against configured placement company criteria.' },
  { key: 'DEPARTMENT_PERFORMANCE', label: 'Department Performance Report', description: 'Section-wise comparison of CGPA, attendance, internships, and certifications.' },
  { key: 'ACADEMIC_RISK', label: 'Academic Risk Report', description: 'Students flagged LOW/MODERATE/HIGH/CRITICAL with explainable factors.' },
  { key: 'CUSTOM_FILTERED_STUDENTS', label: 'Custom Filtered Student Report', description: 'Filtered roster combining CGPA, attendance, batch, section, internship, and certification filters.' },
] as const;

const generateReportSchema = z.object({
  reportType: z.enum([
    'STUDENT_ACADEMIC',
    'STUDENT_ATTENDANCE',
    'SUBJECT_ATTENDANCE',
    'CLASS_ATTENDANCE_SUMMARY',
    'INTERNAL_MARKS',
    'SEMESTER_RESULTS',
    'CGPA_REPORT',
    'CERTIFICATION_REPORT',
    'INTERNSHIP_REPORT',
    'OD_APPLICATION_REPORT',
    'PLACEMENT_ELIGIBILITY',
    'DEPARTMENT_PERFORMANCE',
    'ACADEMIC_RISK',
    'CUSTOM_FILTERED_STUDENTS',
  ]),
  format: z.enum(['PDF', 'XLSX', 'CSV']).default('PDF'),
  filters: z
    .object({
      batch: z.string().optional(),
      section: z.string().optional(),
      semester: z.union([z.number(), z.string()]).optional(),
      subject: z.string().optional(),
      attendanceThreshold: z.union([z.number(), z.string()]).optional(),
      cgpaMin: z.union([z.number(), z.string()]).optional(),
      cgpaMax: z.union([z.number(), z.string()]).optional(),
      certificationStatus: z.string().optional(),
      internshipStatus: z.string().optional(),
      criteriaId: z.string().optional(),
    })
    .optional()
    .default({}),
});

function applyReportFilters(
  list: EnrichedStudentRecord[],
  filters: z.infer<typeof generateReportSchema>['filters']
): EnrichedStudentRecord[] {
  return list.filter((s) => {
    if (filters.batch && s.batchName !== filters.batch) return false;
    if (filters.section && s.sectionName.toUpperCase() !== filters.section.toUpperCase()) return false;
    if (filters.semester && Number(filters.semester) > 0 && s.currentSemester !== Number(filters.semester)) {
      return false;
    }
    if (filters.attendanceThreshold !== undefined && filters.attendanceThreshold !== '') {
      const th = Number(filters.attendanceThreshold);
      if (Number.isFinite(th) && (s.attendancePercentage === null || s.attendancePercentage >= th)) {
        return false;
      }
    }
    if (filters.cgpaMin !== undefined && filters.cgpaMin !== '') {
      const min = Number(filters.cgpaMin);
      if (Number.isFinite(min) && (s.cgpa === null || s.cgpa < min)) return false;
    }
    if (filters.cgpaMax !== undefined && filters.cgpaMax !== '') {
      const max = Number(filters.cgpaMax);
      if (Number.isFinite(max) && (s.cgpa === null || s.cgpa > max)) return false;
    }
    if (filters.certificationStatus === 'VERIFIED' && s.verifiedCertificationsCount === 0) return false;
    if (filters.certificationStatus === 'NONE' && s.verifiedCertificationsCount > 0) return false;
    if (filters.internshipStatus === 'VERIFIED' && s.verifiedInternshipsCount === 0) return false;
    if (filters.internshipStatus === 'NONE' && s.totalInternshipsCount > 0) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Reports Routes
// ---------------------------------------------------------------------------

router.get('/reports/catalog', requireAuth, (_req, res) => {
  res.json({ reportTypes: REPORT_TYPES });
});

router.post('/reports/generate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = generateReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid report configuration.' });
      return;
    }

    const { reportType, format, filters } = parsed.data;
    const ctx = req.authUser!;
    const dataset = await loadAuthorizedStudentDataset(ctx);
    const filtered = applyReportFilters(dataset.students, filters);
    const meta = REPORT_TYPES.find((r) => r.key === reportType)!;

    const filterPairs = Object.entries(filters)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k}=${v}`);
    const filtersSummary = filterPairs.length > 0 ? filterPairs.join(', ') : 'All authorized records';

    let columns: ReportTableSpec['columns'] = [];
    let rows: ReportTableSpec['rows'] = [];
    let totalsSummary: ReportTableSpec['totalsSummary'] = [];

    switch (reportType) {
      case 'STUDENT_ACADEMIC':
      case 'INTERNAL_MARKS':
      case 'CGPA_REPORT':
      case 'CUSTOM_FILTERED_STUDENTS': {
        const sorted =
          reportType === 'CGPA_REPORT'
            ? [...filtered].sort((a, b) => (b.cgpa ?? -1) - (a.cgpa ?? -1))
            : filtered;
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.3 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.6 },
          { key: 'batchSection', label: 'Batch / Sec', widthWeight: 1 },
          { key: 'semester', label: 'Sem', widthWeight: 0.6 },
          { key: 'cgpa', label: 'CGPA', widthWeight: 0.7 },
          { key: 'internalAvg', label: 'Internal Avg', widthWeight: 0.9 },
          { key: 'attendance', label: 'Attendance', widthWeight: 0.9 },
          { key: 'backlogs', label: 'Backlogs', widthWeight: 0.7 },
        ];
        rows = sorted.map((s) => ({
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          batchSection: `${s.batchName} · ${s.sectionName}`,
          semester: s.currentSemester,
          cgpa: s.cgpa !== null ? s.cgpa.toFixed(2) : '—',
          internalAvg: s.averageInternalPercentage !== null ? `${s.averageInternalPercentage.toFixed(1)}%` : '—',
          attendance: s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : '—',
          backlogs: s.activeBacklogs,
        }));
        const cgpas = sorted.map((s) => s.cgpa).filter((v): v is number => v !== null);
        totalsSummary = [
          { label: 'Total Students', value: sorted.length },
          {
            label: 'Average CGPA',
            value: cgpas.length ? (cgpas.reduce((a, b) => a + b, 0) / cgpas.length).toFixed(2) : 'N/A',
          },
        ];
        break;
      }

      case 'STUDENT_ATTENDANCE': {
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.3 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.5 },
          { key: 'section', label: 'Sec', widthWeight: 0.5 },
          { key: 'conducted', label: 'Conducted', widthWeight: 0.8 },
          { key: 'attended', label: 'Attended', widthWeight: 0.8 },
          { key: 'percentage', label: 'Attendance %', widthWeight: 0.9 },
          { key: 'needed', label: 'Classes Needed', widthWeight: 0.9 },
          { key: 'status', label: 'Status', widthWeight: 0.9 },
        ];
        rows = filtered.map((s) => ({
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          section: s.sectionName,
          conducted: s.attendanceIntelligence.conductedClasses,
          attended: s.attendanceIntelligence.attendedClasses,
          percentage: s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : '—',
          needed: s.attendanceIntelligence.classesNeededToReachThreshold ?? 'N/A',
          status: s.attendanceIntelligence.isShortage
            ? 'SHORTAGE'
            : s.attendanceIntelligence.isWarning
              ? 'WARNING'
              : 'SAFE',
        }));
        totalsSummary = [
          { label: 'Students', value: filtered.length },
          { label: `Below ${dataset.attendanceThreshold}%`, value: filtered.filter((s) => s.attendanceIntelligence.isShortage).length },
        ];
        break;
      }

      case 'SUBJECT_ATTENDANCE': {
        const subjectFilter = String(filters.subject || '').trim().toLowerCase();
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.2 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.4 },
          { key: 'subjectCode', label: 'Subject Code', widthWeight: 0.9 },
          { key: 'subjectName', label: 'Subject', widthWeight: 1.5 },
          { key: 'attendedConducted', label: 'Attended / Total', widthWeight: 0.9 },
          { key: 'percentage', label: 'Attendance %', widthWeight: 0.8 },
          { key: 'status', label: 'Status', widthWeight: 0.8 },
        ];
        for (const s of filtered) {
          for (const sub of s.subjectAttendance) {
            if (
              subjectFilter &&
              !sub.subjectCode.toLowerCase().includes(subjectFilter) &&
              !sub.subjectName.toLowerCase().includes(subjectFilter)
            ) {
              continue;
            }
            rows.push({
              registerNumber: s.registerNumber,
              fullName: s.fullName,
              subjectCode: sub.subjectCode,
              subjectName: sub.subjectName,
              attendedConducted: `${sub.attended} / ${sub.conducted}`,
              percentage: `${sub.percentage.toFixed(1)}%`,
              status: sub.intelligence.isShortage ? 'SHORTAGE' : 'SAFE',
            });
          }
        }
        totalsSummary = [{ label: 'Subject Records', value: rows.length }];
        break;
      }

      case 'CLASS_ATTENDANCE_SUMMARY':
      case 'DEPARTMENT_PERFORMANCE': {
        const bySec = new Map<string, EnrichedStudentRecord[]>();
        for (const s of filtered) {
          const key = `${s.batchName} · Section ${s.sectionName}`;
          bySec.set(key, [...(bySec.get(key) || []), s]);
        }
        columns = [
          { key: 'group', label: 'Batch & Section', widthWeight: 1.6 },
          { key: 'students', label: 'Students', widthWeight: 0.7 },
          { key: 'avgCgpa', label: 'Avg CGPA', widthWeight: 0.8 },
          { key: 'avgAttendance', label: 'Avg Attendance', widthWeight: 0.9 },
          { key: 'shortage', label: 'Below 75%', widthWeight: 0.8 },
          { key: 'internships', label: 'With Internship', widthWeight: 0.9 },
          { key: 'certs', label: 'With Certs', widthWeight: 0.8 },
        ];
        rows = Array.from(bySec.entries()).map(([group, grp]) => {
          const cg = grp.map((x) => x.cgpa).filter((v): v is number => v !== null);
          const at = grp.map((x) => x.attendancePercentage).filter((v): v is number => v !== null);
          return {
            group,
            students: grp.length,
            avgCgpa: cg.length ? (cg.reduce((a, b) => a + b, 0) / cg.length).toFixed(2) : '—',
            avgAttendance: at.length ? `${(at.reduce((a, b) => a + b, 0) / at.length).toFixed(1)}%` : '—',
            shortage: grp.filter((x) => x.attendanceIntelligence.isShortage).length,
            internships: grp.filter((x) => x.verifiedInternshipsCount > 0).length,
            certs: grp.filter((x) => x.verifiedCertificationsCount > 0).length,
          };
        });
        totalsSummary = [{ label: 'Sections Summarized', value: rows.length }];
        break;
      }

      case 'SEMESTER_RESULTS': {
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.3 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.5 },
          { key: 'semester', label: 'Semester', widthWeight: 0.7 },
          { key: 'sgpa', label: 'SGPA', widthWeight: 0.7 },
          { key: 'credits', label: 'Credits', widthWeight: 0.7 },
          { key: 'backlogs', label: 'Backlogs', widthWeight: 0.7 },
          { key: 'cgpa', label: 'Cumulative CGPA', widthWeight: 0.9 },
        ];
        for (const s of filtered) {
          if (s.sgpaBySemester.length === 0) {
            rows.push({
              registerNumber: s.registerNumber,
              fullName: s.fullName,
              semester: `Sem ${s.currentSemester}`,
              sgpa: 'Pending',
              credits: 0,
              backlogs: 0,
              cgpa: '—',
            });
          } else {
            for (const term of s.sgpaBySemester) {
              rows.push({
                registerNumber: s.registerNumber,
                fullName: s.fullName,
                semester: `Sem ${term.semesterNumber}`,
                sgpa: term.sgpa.toFixed(2),
                credits: term.credits,
                backlogs: term.backlogs,
                cgpa: s.cgpa !== null ? s.cgpa.toFixed(2) : '—',
              });
            }
          }
        }
        totalsSummary = [{ label: 'Term Records', value: rows.length }];
        break;
      }

      case 'CERTIFICATION_REPORT': {
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.2 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.3 },
          { key: 'certificate', label: 'Certification', widthWeight: 1.6 },
          { key: 'provider', label: 'Provider', widthWeight: 1.1 },
          { key: 'category', label: 'Category', widthWeight: 1 },
          { key: 'status', label: 'Verification', widthWeight: 1 },
        ];
        for (const s of filtered) {
          for (const c of s.certifications) {
            rows.push({
              registerNumber: s.registerNumber,
              fullName: s.fullName,
              certificate: c.name,
              provider: c.provider,
              category: c.category,
              status: c.verificationStatus,
            });
          }
        }
        totalsSummary = [{ label: 'Certifications Listed', value: rows.length }];
        break;
      }

      case 'INTERNSHIP_REPORT': {
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.2 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.3 },
          { key: 'organization', label: 'Company', widthWeight: 1.3 },
          { key: 'title', label: 'Internship Role', widthWeight: 1.4 },
          { key: 'duration', label: 'Duration', widthWeight: 0.9 },
          { key: 'status', label: 'Verification', widthWeight: 0.9 },
        ];
        for (const s of filtered) {
          for (const i of s.internships) {
            rows.push({
              registerNumber: s.registerNumber,
              fullName: s.fullName,
              organization: i.organization,
              title: i.title,
              duration: i.duration,
              status: i.verificationStatus,
            });
          }
        }
        totalsSummary = [{ label: 'Internships Listed', value: rows.length }];
        break;
      }

      case 'OD_APPLICATION_REPORT': {
        const permittedStudentIds = new Set(filtered.map((s) => s.id));
        const studentById = new Map(filtered.map((s) => [s.id, s]));
        const ods = await db.select().from(odApplications).orderBy(desc(odApplications.createdAt));
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.2 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.3 },
          { key: 'odTitle', label: 'OD Title / Event', widthWeight: 1.6 },
          { key: 'dates', label: 'Date Range', widthWeight: 1.1 },
          { key: 'eligibility', label: 'Eligibility', widthWeight: 0.9 },
          { key: 'status', label: 'Workflow Status', widthWeight: 1 },
        ];
        for (const o of ods) {
          if (!permittedStudentIds.has(o.studentId)) continue;
          const st = studentById.get(o.studentId)!;
          rows.push({
            registerNumber: st.registerNumber,
            fullName: st.fullName,
            odTitle: o.odTitle,
            dates: `${o.startDate} to ${o.endDate}`,
            eligibility: o.eligibilityStatus,
            status: o.workflowStatus,
          });
        }
        totalsSummary = [{ label: 'OD Applications', value: rows.length }];
        break;
      }

      case 'PLACEMENT_ELIGIBILITY': {
        const rule =
          dataset.placementCriteria.find((c) => c.id === filters.criteriaId) ||
          dataset.placementCriteria[0];
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.2 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.4 },
          { key: 'section', label: 'Sec', widthWeight: 0.5 },
          { key: 'cgpa', label: 'CGPA', widthWeight: 0.7 },
          { key: 'attendance', label: 'Attendance', widthWeight: 0.8 },
          { key: 'status', label: 'Eligibility', widthWeight: 0.9 },
          { key: 'gaps', label: 'Gap / Notes', widthWeight: 2 },
        ];
        if (rule) {
          rows = filtered.map((s) => {
            const ev = s.placementEvaluations[rule.id];
            return {
              registerNumber: s.registerNumber,
              fullName: s.fullName,
              section: s.sectionName,
              cgpa: s.cgpa !== null ? s.cgpa.toFixed(2) : '—',
              attendance: s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : '—',
              status: ev?.status ?? 'N/A',
              gaps:
                ev?.reasons.join('; ') ||
                ev?.missingData.join('; ') ||
                `Meets ${rule.companyName} criteria`,
            };
          });
          totalsSummary = [
            { label: 'Company Criteria', value: rule.companyName },
            { label: 'Eligible', value: rows.filter((r) => r.status === 'ELIGIBLE').length },
          ];
        }
        break;
      }

      case 'ACADEMIC_RISK': {
        columns = [
          { key: 'registerNumber', label: 'Register No.', widthWeight: 1.2 },
          { key: 'fullName', label: 'Student Name', widthWeight: 1.3 },
          { key: 'section', label: 'Sec', widthWeight: 0.5 },
          { key: 'cgpa', label: 'CGPA', widthWeight: 0.6 },
          { key: 'attendance', label: 'Attendance', widthWeight: 0.8 },
          { key: 'riskLevel', label: 'Risk Level', widthWeight: 0.8 },
          { key: 'factors', label: 'Explained Factors', widthWeight: 2.2 },
        ];
        rows = [...filtered]
          .sort((a, b) => b.risk.score - a.risk.score)
          .map((s) => ({
            registerNumber: s.registerNumber,
            fullName: s.fullName,
            section: s.sectionName,
            cgpa: s.cgpa !== null ? s.cgpa.toFixed(2) : '—',
            attendance: s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : '—',
            riskLevel: s.risk.riskLevel,
            factors: s.risk.factors.join('; ') || 'No risk indicators active',
          }));
        totalsSummary = [
          { label: 'High/Critical Risk', value: filtered.filter((s) => s.risk.riskLevel === 'HIGH' || s.risk.riskLevel === 'CRITICAL').length },
        ];
        break;
      }
    }

    const spec: ReportTableSpec = {
      title: meta.label,
      subtitle: `${meta.description} (${dataset.scopeDescription})`,
      generatedBy: `${ctx.email} (${ctx.primaryRole})`,
      generatedAt: dataset.generatedAt,
      filtersSummary,
      columns,
      rows,
      totalsSummary,
    };

    let buffer: Buffer;
    let mimeType: string;
    let ext: string;

    if (format === 'PDF') {
      buffer = await buildPdfReportBuffer(spec);
      mimeType = 'application/pdf';
      ext = 'pdf';
    } else if (format === 'XLSX') {
      buffer = buildXlsxReportBuffer(spec);
      mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      ext = 'xlsx';
    } else {
      buffer = buildCsvReportBuffer(spec);
      mimeType = 'text/csv; charset=utf-8';
      ext = 'csv';
    }

    const fileName = `studsrm-${reportType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.${ext}`;
    const retentionDays = Math.min(30, Math.max(1, Number(process.env.REPORT_RETENTION_DAYS || 7)));
    const expiresAt = new Date(Date.now() + retentionDays * 86_400_000);

    const [saved] = await db
      .insert(generatedReports)
      .values({
        requestedBy: ctx.userId,
        requestedByRole: ctx.primaryRole,
        reportType,
        reportTitle: meta.label,
        format,
        filterConfiguration: filters,
        rowCount: rows.length,
        fileName,
        mimeType,
        fileSize: buffer.length,
        contentBase64: buffer.toString('base64'),
        status: 'COMPLETED',
        expiresAt,
      })
      .returning({
        id: generatedReports.id,
        reportType: generatedReports.reportType,
        reportTitle: generatedReports.reportTitle,
        format: generatedReports.format,
        rowCount: generatedReports.rowCount,
        fileName: generatedReports.fileName,
        fileSize: generatedReports.fileSize,
        status: generatedReports.status,
        createdAt: generatedReports.createdAt,
        expiresAt: generatedReports.expiresAt,
      });

    await createNotification({
      userId: ctx.userId,
      title: `Report Ready: ${meta.label}`,
      message: `${format} export (${rows.length} rows) generated and available for download.`,
      category: 'REPORT',
      relatedEntityType: 'GENERATED_REPORT',
      relatedEntityId: saved.id,
      actionUrl: '/reports',
    });

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorEmail: ctx.email,
      actorRole: ctx.primaryRole,
      action: 'REPORT_GENERATED',
      entityType: 'GENERATED_REPORT',
      entityId: saved.id,
      newValues: { reportType, format, rowCount: rows.length },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ report: saved });
  } catch (error) {
    console.error('Generate report error:', error);
    res.status(500).json({ error: 'Failed to generate report.' });
  }
});

router.get('/reports', requireAuth, async (req: AuthRequest, res) => {
  try {
    const isAdminOrHod = hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD']);
    const query = db
      .select({
        id: generatedReports.id,
        requestedBy: generatedReports.requestedBy,
        requestedByRole: generatedReports.requestedByRole,
        reportType: generatedReports.reportType,
        reportTitle: generatedReports.reportTitle,
        format: generatedReports.format,
        filterConfiguration: generatedReports.filterConfiguration,
        rowCount: generatedReports.rowCount,
        fileName: generatedReports.fileName,
        fileSize: generatedReports.fileSize,
        status: generatedReports.status,
        createdAt: generatedReports.createdAt,
        expiresAt: generatedReports.expiresAt,
      })
      .from(generatedReports);

    const items = isAdminOrHod
      ? await query.orderBy(desc(generatedReports.createdAt)).limit(40)
      : await query
          .where(eq(generatedReports.requestedBy, req.authUser!.userId))
          .orderBy(desc(generatedReports.createdAt))
          .limit(40);

    res.json({ items });
  } catch (error) {
    console.error('List reports error:', error);
    res.status(500).json({ error: 'Failed to load report history.' });
  }
});

router.get('/reports/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [row] = await db
      .select({
        id: generatedReports.id,
        requestedBy: generatedReports.requestedBy,
        reportType: generatedReports.reportType,
        reportTitle: generatedReports.reportTitle,
        format: generatedReports.format,
        filterConfiguration: generatedReports.filterConfiguration,
        rowCount: generatedReports.rowCount,
        fileName: generatedReports.fileName,
        fileSize: generatedReports.fileSize,
        status: generatedReports.status,
        createdAt: generatedReports.createdAt,
        expiresAt: generatedReports.expiresAt,
      })
      .from(generatedReports)
      .where(eq(generatedReports.id, String(req.params.id)));

    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (row.requestedBy !== req.authUser!.userId && !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD'])) {
      res.status(403).json({ error: 'You are not authorized to access this report.' });
      return;
    }
    res.json({ report: row });
  } catch (error) {
    console.error('Report detail error:', error);
    res.status(500).json({ error: 'Failed to load report metadata.' });
  }
});

router.get('/reports/:id/download', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [row] = await db
      .select()
      .from(generatedReports)
      .where(eq(generatedReports.id, String(req.params.id)));

    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (row.requestedBy !== req.authUser!.userId && !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD'])) {
      res.status(403).json({ error: 'You are not authorized to download this report.' });
      return;
    }

    const buf = Buffer.from(row.contentBase64, 'base64');
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${row.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  } catch (error) {
    console.error('Report download error:', error);
    res.status(500).json({ error: 'Failed to download report.' });
  }
});

// ---------------------------------------------------------------------------
// Smart Notifications & Duplicate-Suppressed Alert Engine
// ---------------------------------------------------------------------------

router.get('/notifications/unread-count', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, req.authUser!.userId), eq(notifications.isRead, false)));
    res.json({ unreadCount: rows.length });
  } catch (error) {
    console.error('Unread count error:', error);
    res.status(500).json({ error: 'Failed to load unread count.' });
  }
});

router.patch('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.authUser!.userId));
    res.json({ ok: true });
  } catch (error) {
    console.error('Read all notifications error:', error);
    res.status(500).json({ error: 'Failed to mark notifications read.' });
  }
});

async function dispatchDeduplicatedAlert(params: {
  dedupKey: string;
  recipientUserId: string;
  alertType: string;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  actionUrl?: string;
}): Promise<boolean> {
  const [existing] = await db
    .select()
    .from(alertDispatchLogs)
    .where(eq(alertDispatchLogs.dedupKey, params.dedupKey));

  // Suppress duplicate alert within 24 hours
  if (existing && Date.now() - new Date(existing.lastSentAt).getTime() < 24 * 60 * 60 * 1000) {
    return false;
  }

  await createNotification({
    userId: params.recipientUserId,
    title: params.title,
    message: params.message,
    category: params.alertType,
    relatedEntityType: params.relatedEntityType,
    relatedEntityId: params.relatedEntityId,
    actionUrl: params.actionUrl,
  });

  if (existing) {
    await db
      .update(alertDispatchLogs)
      .set({ lastSentAt: new Date() })
      .where(eq(alertDispatchLogs.id, existing.id));
  } else {
    await db.insert(alertDispatchLogs).values({
      dedupKey: params.dedupKey,
      recipientUserId: params.recipientUserId,
      alertType: params.alertType,
    });
  }
  return true;
}

router.post(
  '/notifications/scan-alerts',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const dataset = await loadAuthorizedStudentDataset(req.authUser!);
      const dayKey = new Date().toISOString().slice(0, 10);
      let dispatched = 0;
      let suppressed = 0;

      for (const s of dataset.students) {
        if (s.userId && s.attendanceIntelligence.isShortage) {
          const sent = await dispatchDeduplicatedAlert({
            dedupKey: `ATT_SHORTAGE:${s.id}:${dayKey}`,
            recipientUserId: s.userId,
            alertType: 'ATTENDANCE_ALERT',
            title: 'Attendance Below Department Threshold',
            message: `Your overall attendance is ${s.attendancePercentage?.toFixed(1)}% (below ${dataset.attendanceThreshold}%). Attend upcoming sessions to recover eligibility.`,
            relatedEntityType: 'STUDENT',
            relatedEntityId: s.id,
            actionUrl: '/student/attendance/alerts',
          });
          if (sent) dispatched += 1;
          else suppressed += 1;
        } else if (s.userId && s.attendanceIntelligence.isWarning) {
          const sent = await dispatchDeduplicatedAlert({
            dedupKey: `ATT_WARNING:${s.id}:${dayKey}`,
            recipientUserId: s.userId,
            alertType: 'ATTENDANCE_WARNING',
            title: 'Attendance Approaching Minimum Threshold',
            message: `Your overall attendance is ${s.attendancePercentage?.toFixed(1)}%, close to the ${dataset.attendanceThreshold}% minimum requirement.`,
            relatedEntityType: 'STUDENT',
            relatedEntityId: s.id,
            actionUrl: '/student/attendance',
          });
          if (sent) dispatched += 1;
          else suppressed += 1;
        }

        if (s.risk.riskLevel === 'HIGH' || s.risk.riskLevel === 'CRITICAL') {
          const sent = await dispatchDeduplicatedAlert({
            dedupKey: `ACADEMIC_RISK:${s.id}:${req.authUser!.userId}:${dayKey}`,
            recipientUserId: req.authUser!.userId,
            alertType: 'ACADEMIC_RISK',
            title: `${s.risk.riskLevel} Academic Risk Flag: ${s.fullName}`,
            message: `${s.registerNumber} — ${s.risk.factors[0] || 'Multiple risk indicators detected.'}`,
            relatedEntityType: 'STUDENT',
            relatedEntityId: s.id,
            actionUrl: `/students/${s.id}`,
          });
          if (sent) dispatched += 1;
          else suppressed += 1;
        }
      }

      const pendingVerifCount = dataset.students.reduce(
        (acc, s) => acc + s.pendingInternshipsCount + s.pendingCertificationsCount,
        0
      );
      if (pendingVerifCount > 0) {
        const sent = await dispatchDeduplicatedAlert({
          dedupKey: `PENDING_VERIF:${req.authUser!.userId}:${dayKey}`,
          recipientUserId: req.authUser!.userId,
          alertType: 'VERIFICATION_PENDING',
          title: `${pendingVerifCount} Internship / Certification Submission(s) Pending Review`,
          message: 'Review submitted student credentials to update verified counts and placement eligibility.',
          actionUrl: hasAnyRole(req.authUser!.roles, ['HOD', 'ADMIN']) ? '/hod/services' : '/mentor/services',
        });
        if (sent) dispatched += 1;
        else suppressed += 1;
      }

      res.json({
        ok: true,
        dispatched,
        suppressedDuplicates: suppressed,
        scannedStudents: dataset.students.length,
      });
    } catch (error) {
      console.error('Smart alert scan error:', error);
      res.status(500).json({ error: 'Failed to scan and dispatch smart alerts.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Dashboard Preferences (Widget Order, Visibility, View Mode)
// ---------------------------------------------------------------------------

const preferencesSchema = z.object({
  widgetOrder: z.array(z.string().max(60)).max(20).optional(),
  hiddenWidgets: z.array(z.string().max(60)).max(20).optional(),
  preferredViewMode: z.enum(['CHARTS', 'TABLES']).optional(),
  defaultBatch: z.string().max(40).optional(),
  defaultSection: z.string().max(20).optional(),
});

router.get('/dashboard/preferences', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [row] = await db
      .select()
      .from(userDashboardPreferences)
      .where(eq(userDashboardPreferences.userId, req.authUser!.userId));
    res.json({ preferences: row?.preferencesJson ?? {} });
  } catch (error) {
    console.error('Get dashboard preferences error:', error);
    res.status(500).json({ error: 'Failed to load dashboard preferences.' });
  }
});

router.put('/dashboard/preferences', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = preferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid preferences payload.' });
      return;
    }
    const [existing] = await db
      .select()
      .from(userDashboardPreferences)
      .where(eq(userDashboardPreferences.userId, req.authUser!.userId));

    if (existing) {
      await db
        .update(userDashboardPreferences)
        .set({ preferencesJson: parsed.data, updatedAt: new Date() })
        .where(eq(userDashboardPreferences.id, existing.id));
    } else {
      await db.insert(userDashboardPreferences).values({
        userId: req.authUser!.userId,
        preferencesJson: parsed.data,
      });
    }
    res.json({ ok: true, preferences: parsed.data });
  } catch (error) {
    console.error('Save dashboard preferences error:', error);
    res.status(500).json({ error: 'Failed to save preferences.' });
  }
});

// ---------------------------------------------------------------------------
// Production Health Endpoints (System, Database, Ollama)
// ---------------------------------------------------------------------------

router.get('/health/ollama', requireAuth, async (_req, res) => {
  const health = await checkOllamaHealth(true);
  res.json(health);
});

router.get('/health/database', requireAuth, requireRoles('HOD', 'ADMIN'), async (_req, res) => {
  const started = Date.now();
  try {
    const countResult = await db.select({ count: sql<number>`count(*)::int` }).from(students);
    const elapsed = Date.now() - started;
    res.json({
      service: 'POSTGRESQL',
      status: 'UP',
      responseTimeMs: elapsed,
      studentRecordsCount: countResult[0]?.count ?? 0,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      service: 'POSTGRESQL',
      status: 'DOWN',
      responseTimeMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    });
  }
});

router.get('/health/history', requireAuth, requireRoles('HOD', 'ADMIN'), async (_req, res) => {
  try {
    const logs = await db
      .select()
      .from(aiServiceHealthLogs)
      .orderBy(desc(aiServiceHealthLogs.checkedAt))
      .limit(20);
    res.json({ items: logs });
  } catch (error) {
    console.error('Health history error:', error);
    res.status(500).json({ error: 'Failed to load service health history.' });
  }
});

export default router;
