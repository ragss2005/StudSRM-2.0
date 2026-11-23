import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { smartQueryHistory } from '../../db/schema.ts';
import { getClientIp, requireAuth, type AuthRequest } from '../middleware.ts';
import { writeAuditLog } from '../audit.ts';
import {
  checkOllamaHealth,
  explainSmartQueryResult,
  planSmartQueryWithFallback,
} from '../services/ollamaService.ts';
import {
  loadAuthorizedStudentDataset,
  type EnrichedStudentRecord,
} from '../services/studentDatasetService.ts';
import {
  buildCsvReportBuffer,
  buildXlsxReportBuffer,
} from '../services/reportGeneratorService.ts';
import {
  detectMaliciousQueryInput,
  SMART_QUERY_ALLOWED_FIELDS,
  validateSmartQueryPlan,
  type SmartQueryFilter,
  type SmartQueryPlan,
} from '../../utils/smartQueryEngine.ts';
import { hasAnyRole } from '../../utils/rbac.ts';

const router = Router();

const executeBodySchema = z.object({
  question: z.string().min(2).max(500),
  page: z.number().int().min(1).max(50).optional().default(1),
  pageSize: z.number().int().min(5).max(100).optional().default(25),
});

function compareNumeric(actual: number | null, op: SmartQueryFilter['operator'], val: SmartQueryFilter['value']): boolean {
  if (op === 'IS_NULL') return actual === null;
  if (op === 'IS_NOT_NULL') return actual !== null;
  if (actual === null) return false;
  if (op === 'BETWEEN' && Array.isArray(val) && val.length === 2) {
    return actual >= Number(val[0]) && actual <= Number(val[1]);
  }
  if (op === 'IN' && Array.isArray(val)) {
    return val.map(Number).includes(actual);
  }
  const n = Number(val);
  switch (op) {
    case 'EQUALS':
      return actual === n;
    case 'NOT_EQUALS':
      return actual !== n;
    case 'GREATER_THAN':
      return actual > n;
    case 'LESS_THAN':
      return actual < n;
    case 'GREATER_THAN_OR_EQUAL':
      return actual >= n;
    case 'LESS_THAN_OR_EQUAL':
      return actual <= n;
    default:
      return false;
  }
}

function compareString(actual: string | null | undefined, op: SmartQueryFilter['operator'], val: SmartQueryFilter['value']): boolean {
  const a = String(actual ?? '').trim().toLowerCase();
  if (op === 'IS_NULL') return a === '';
  if (op === 'IS_NOT_NULL') return a !== '';
  if (op === 'IN' && Array.isArray(val)) {
    return val.map((v) => String(v).trim().toLowerCase()).includes(a);
  }
  const b = String(val ?? '').trim().toLowerCase();
  switch (op) {
    case 'EQUALS':
      return a === b;
    case 'NOT_EQUALS':
      return a !== b;
    case 'CONTAINS':
      return a.includes(b);
    default:
      return false;
  }
}

function matchesSmartFilter(
  student: EnrichedStudentRecord,
  filter: SmartQueryFilter,
  allFilters: SmartQueryFilter[]
): boolean {
  const { field, operator, value } = filter;

  switch (field) {
    case 'year_of_study':
      return compareNumeric(student.yearOfStudy, operator, value);
    case 'current_semester':
    case 'semester_filter':
      return compareNumeric(student.currentSemester, operator, value);
    case 'section_name':
      return compareString(student.sectionName, operator, value);
    case 'batch_name':
      return compareString(student.batchName, operator, value);
    case 'register_number':
      return compareString(student.registerNumber, operator, value);
    case 'full_name':
      return compareString(student.fullName, operator, value);
    case 'cgpa':
      return compareNumeric(student.cgpa, operator, value);
    case 'sgpa':
      return compareNumeric(student.latestSgpa, operator, value);
    case 'active_backlogs':
      return compareNumeric(student.activeBacklogs, operator, value);
    case 'attendance_percentage':
      return compareNumeric(student.attendancePercentage, operator, value);
    case 'subject_attendance_percentage': {
      const subjectFilter = allFilters.find((f) => f.field === 'subject_query');
      const needle = subjectFilter ? String(subjectFilter.value ?? '').toLowerCase() : '';
      const candidateSubjects = needle
        ? student.subjectAttendance.filter(
            (s) =>
              s.subjectCode.toLowerCase().includes(needle) ||
              s.subjectName.toLowerCase().includes(needle)
          )
        : student.subjectAttendance;
      if (candidateSubjects.length === 0) return false;
      return candidateSubjects.some((s) => compareNumeric(s.percentage, operator, value));
    }
    case 'subject_query': {
      // Handled alongside subject_attendance_percentage; if standalone, check student is enrolled in subject
      const needle = String(value ?? '').toLowerCase();
      if (!needle) return true;
      return student.subjectAttendance.some(
        (s) =>
          s.subjectCode.toLowerCase().includes(needle) ||
          s.subjectName.toLowerCase().includes(needle)
      );
    }
    case 'internship_status': {
      const target = String(value ?? '').toUpperCase();
      if (target === 'COMPLETED' || target === 'VERIFIED') return student.verifiedInternshipsCount > 0;
      if (target === 'ONGOING') return student.ongoingInternshipsCount > 0;
      if (target === 'PENDING') return student.pendingInternshipsCount > 0;
      if (target === 'NONE') return student.totalInternshipsCount === 0;
      return false;
    }
    case 'verified_internships_count':
      return compareNumeric(student.verifiedInternshipsCount, operator, value);
    case 'certification_provider': {
      const needle = String(value ?? '').toLowerCase();
      return student.certifications.some(
        (c) =>
          c.verificationStatus === 'VERIFIED' &&
          (c.provider.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle))
      );
    }
    case 'certification_count':
      return compareNumeric(student.verifiedCertificationsCount, operator, value);
    case 'globalisation_completed':
      return student.hasGlobalisationVerified === Boolean(value);
    case 'pending_od_count':
      return compareNumeric(student.pendingOdCount, operator, value);
    case 'placement_eligible':
      return student.isPlacementEligibleAny === Boolean(value);
    case 'placement_company': {
      const needle = String(value ?? '').toLowerCase();
      return Object.values(student.placementEvaluations).some(
        (e) => e.status === 'ELIGIBLE' && e.studentId === student.id && needle.length > 0
      );
    }
    case 'risk_level':
      return compareString(student.risk.riskLevel, operator, value);
    case 'tuition_fee_status': {
      const feeEntry = Object.entries(student.customFields).find(([k]) =>
        /fee|tuition/i.test(k)
      );
      if (!feeEntry) return false;
      return compareString(feeEntry[1], operator, value);
    }
    case 'custom_field_query': {
      const needle = String(value ?? '').toLowerCase();
      return Object.entries(student.customFields).some(
        ([k, v]) => k.toLowerCase().includes(needle) || v.toLowerCase().includes(needle)
      );
    }
    default:
      return false;
  }
}

function executeValidatedPlan(
  plan: SmartQueryPlan,
  dataset: Awaited<ReturnType<typeof loadAuthorizedStudentDataset>>,
  actorRoles: string[]
) {
  const isStaff = hasAnyRole(actorRoles as never, ['ADMIN', 'HOD', 'MENTOR', 'FACULTY']);

  if (plan.intent === 'UNSUPPORTED') {
    return {
      columns: [],
      rows: [],
      totalCount: 0,
      extraSummary: plan.unsupportedReason,
    };
  }

  // Check if tuition fee custom field exists before querying it
  const hasTuitionFilter = plan.filters.some((f) => f.field === 'tuition_fee_status');
  if (hasTuitionFilter) {
    const anyFeeField = dataset.students.some((s) =>
      Object.keys(s.customFields).some((k) => /fee|tuition/i.test(k))
    );
    if (!anyFeeField) {
      return {
        columns: [],
        rows: [],
        totalCount: 0,
        extraSummary:
          'No authorized tuition fee custom field has been imported into StudSRM yet. Add a "Tuition Fee Status" dynamic custom field and import values via Excel/CSV to query fee records.',
      };
    }
  }

  // Section comparison intent
  if (plan.intent === 'COMPARE_SECTIONS') {
    const targetSections = plan.compareSections && plan.compareSections.length > 0
      ? plan.compareSections.map((s) => s.toUpperCase())
      : Array.from(new Set(dataset.students.map((s) => s.sectionName.toUpperCase()))).sort();

    const rows = targetSections.map((sec) => {
      const grp = dataset.students.filter((s) => s.sectionName.toUpperCase() === sec);
      const cgpas = grp.map((s) => s.cgpa).filter((v): v is number => v !== null);
      const atts = grp.map((s) => s.attendancePercentage).filter((v): v is number => v !== null);
      const avgCgpa = cgpas.length > 0 ? Math.round((cgpas.reduce((a, b) => a + b, 0) / cgpas.length) * 100) / 100 : null;
      const avgAtt = atts.length > 0 ? Math.round((atts.reduce((a, b) => a + b, 0) / atts.length) * 10) / 10 : null;
      const below75 = grp.filter((s) => s.attendancePercentage !== null && s.attendancePercentage < dataset.attendanceThreshold).length;
      const internDone = grp.filter((s) => s.verifiedInternshipsCount > 0).length;
      const certDone = grp.filter((s) => s.verifiedCertificationsCount > 0).length;
      return {
        section: `Section ${sec}`,
        students: grp.length,
        avgCgpa: avgCgpa !== null ? avgCgpa.toFixed(2) : 'N/A',
        avgAttendance: avgAtt !== null ? `${avgAtt.toFixed(1)}%` : 'N/A',
        belowThreshold: below75,
        verifiedInternships: internDone,
        verifiedCertifications: certDone,
      };
    });

    return {
      columns: [
        { key: 'section', label: 'Section' },
        { key: 'students', label: 'Students' },
        { key: 'avgCgpa', label: 'Avg CGPA' },
        { key: 'avgAttendance', label: 'Avg Attendance' },
        { key: 'belowThreshold', label: `Below ${dataset.attendanceThreshold}%` },
        { key: 'verifiedInternships', label: 'With Verified Internship' },
        { key: 'verifiedCertifications', label: 'With Verified Cert' },
      ],
      rows,
      totalCount: rows.length,
      extraSummary:
        rows.length > 0
          ? rows.map((r) => `${r.section}: ${r.students} students, Avg CGPA ${r.avgCgpa}, Avg Attendance ${r.avgAttendance}`).join(' | ')
          : 'No matching sections in your authorized scope.',
    };
  }

  // Standard student filtering / ranking / attendance / placement
  let matched = dataset.students.filter((student) =>
    plan.filters.every((f) => matchesSmartFilter(student, f, plan.filters))
  );

  // Sorting
  if (plan.sort) {
    const dir = plan.sort.direction === 'DESC' ? -1 : 1;
    const sf = plan.sort.field;
    matched = [...matched].sort((a, b) => {
      const getVal = (st: EnrichedStudentRecord): number | string => {
        switch (sf) {
          case 'cgpa':
            return st.cgpa ?? -1;
          case 'sgpa':
            return st.latestSgpa ?? -1;
          case 'attendance_percentage':
            return st.attendancePercentage ?? -1;
          case 'year_of_study':
            return st.yearOfStudy;
          case 'current_semester':
            return st.currentSemester;
          case 'active_backlogs':
            return st.activeBacklogs;
          case 'pending_od_count':
            return st.pendingOdCount;
          case 'verified_internships_count':
            return st.verifiedInternshipsCount;
          case 'certification_count':
            return st.verifiedCertificationsCount;
          case 'section_name':
            return st.sectionName;
          case 'full_name':
            return st.fullName;
          default:
            return st.registerNumber;
        }
      };
      const va = getVal(a);
      const vb = getVal(b);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb)) * dir;
    });
  }

  const totalCount = matched.length;
  const limited = matched.slice(0, plan.limit);

  // Field-level privacy: students only see their own fields; staff see academic columns without exposing secrets
  const rows = limited.map((s) => ({
    studentId: s.id,
    registerNumber: s.registerNumber,
    fullName: s.fullName,
    batch: s.batchName,
    section: s.sectionName,
    semester: `Sem ${s.currentSemester}`,
    cgpa: s.cgpa !== null ? s.cgpa.toFixed(2) : '—',
    attendance: s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : '—',
    backlogs: s.activeBacklogs,
    internships: s.verifiedInternshipsCount,
    certifications: s.verifiedCertificationsCount,
    globalisation: s.hasGlobalisationVerified ? 'Completed' : 'Pending',
    pendingOd: s.pendingOdCount,
    placementStatus: s.isPlacementEligibleAny ? 'Eligible' : 'Not Eligible',
    riskLevel: s.risk.riskLevel,
  }));

  const columns = [
    { key: 'registerNumber', label: 'Register No.' },
    { key: 'fullName', label: 'Student Name' },
    { key: 'section', label: 'Section' },
    { key: 'semester', label: 'Semester' },
    { key: 'cgpa', label: 'CGPA' },
    { key: 'attendance', label: 'Attendance' },
    { key: 'internships', label: 'Verified Internships' },
    { key: 'certifications', label: 'Verified Certs' },
    { key: 'globalisation', label: 'Globalisation' },
    { key: 'pendingOd', label: 'Pending OD' },
    ...(isStaff
      ? [
          { key: 'placementStatus', label: 'Placement' },
          { key: 'riskLevel', label: 'Risk' },
        ]
      : []),
  ];

  return {
    columns,
    rows,
    totalCount,
    extraSummary:
      plan.intent === 'PLACEMENT_ELIGIBILITY' && dataset.placementCriteria.length === 0
        ? 'No active placement eligibility rules are configured yet. Configure company criteria in Placement Insights.'
        : undefined,
  };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

router.get('/health', requireAuth, async (_req, res) => {
  try {
    const health = await checkOllamaHealth(true);
    res.json(health);
  } catch {
    res.status(503).json({
      service: 'OLLAMA',
      status: 'DOWN',
      message: 'Unable to check AI service status.',
    });
  }
});

router.get('/suggestions', requireAuth, (req: AuthRequest, res) => {
  const isStudent = !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD', 'MENTOR', 'FACULTY']);

  const categories = isStudent
    ? [
        {
          category: 'Academic Performance',
          prompts: [
            'Show my academic summary and CGPA',
            'Show my semester records and active backlogs',
          ],
        },
        {
          category: 'Attendance Analysis',
          prompts: [
            'Check if my attendance is below 75%',
            'Show my subject attendance below 80%',
          ],
        },
        {
          category: 'Internship & Certifications',
          prompts: [
            'Show my verified internships and certifications',
            'Check my globalisation requirement status',
          ],
        },
        {
          category: 'OD & Placement',
          prompts: [
            'Show my pending OD applications',
            'Check if I am eligible for placement',
          ],
        },
      ]
    : [
        {
          category: 'Academic Performance',
          prompts: [
            'List students with CGPA above 8.5',
            'Show the top 10 students in semester 3',
            'Compare the academic performance of section A and section B',
          ],
        },
        {
          category: 'Attendance Analysis',
          prompts: [
            'Find students with attendance below 75%',
            'List students with attendance below 80% in Data Structures',
          ],
        },
        {
          category: 'Internship Tracking',
          prompts: [
            'Find students who have completed internships',
            'Show students without internships',
          ],
        },
        {
          category: 'Certification Tracking',
          prompts: [
            'Show students who have not completed their globalisation requirements',
            'Find students with no certifications',
            'Show students who have completed an AWS certification',
          ],
        },
        {
          category: 'Placement Eligibility',
          prompts: [
            'Show students who are eligible for placement',
            'Find students with high academic risk',
          ],
        },
        {
          category: 'Student Records & OD',
          prompts: [
            'Find students who have pending OD applications',
            'Show students in section A',
          ],
        },
      ];

  res.json({ categories, allowlistedFields: Object.values(SMART_QUERY_ALLOWED_FIELDS) });
});

router.post('/execute', requireAuth, async (req: AuthRequest, res) => {
  const started = Date.now();
  try {
    const parsedBody = executeBodySchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid Smart Query request.' });
      return;
    }

    const { question, page, pageSize } = parsedBody.data;
    const ctx = req.authUser!;

    // 1. Prompt-injection & SQL-injection check
    const safety = detectMaliciousQueryInput(question);
    if (!safety.safe) {
      const duration = Date.now() - started;
      await db.insert(smartQueryHistory).values({
        userId: ctx.userId,
        actorRole: ctx.primaryRole,
        originalQuestion: question.slice(0, 500),
        intent: 'DENIED',
        structuredQueryPlan: null,
        aiProvider: 'SECURITY_GUARD',
        executionStatus: 'DENIED',
        resultCount: 0,
        executionDurationMs: duration,
        errorMessage: safety.reason || 'Blocked by security guard',
      });
      await writeAuditLog({
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
        action: 'SMART_QUERY_DENIED',
        entityType: 'SMART_QUERY',
        newValues: { question: question.slice(0, 200), reason: safety.reason },
        ipAddress: getClientIp(req),
      });
      res.status(400).json({
        error: safety.reason || 'Query rejected by StudSRM security policy.',
        code: 'QUERY_BLOCKED',
      });
      return;
    }

    // 2. Plan via Ollama (if reachable) or Deterministic Structured Planner
    const planned = await planSmartQueryWithFallback(question);
    const validated = validateSmartQueryPlan(planned.plan);
    if (!validated.valid || !validated.plan) {
      res.status(422).json({
        error: 'Generated query plan failed schema validation.',
        details: validated.errors,
      });
      return;
    }

    const plan = validated.plan;

    // 3. Load STRICTLY role-scoped live PostgreSQL dataset
    const dataset = await loadAuthorizedStudentDataset(ctx);

    // 4. Execute validated read-only query plan
    const exec = executeValidatedPlan(plan, dataset, ctx.roles);

    // 5. Generate factual explanation (zero raw PII sent to AI)
    const explanation = await explainSmartQueryResult({
      question,
      plan,
      resultCount: exec.totalCount,
      scopeDescription: dataset.scopeDescription,
      providerUsed: planned.provider,
      ollamaAvailable: planned.ollamaAvailable,
      extraSummary: exec.extraSummary,
    });

    const duration = Date.now() - started;
    const executionStatus = plan.intent === 'UNSUPPORTED' ? 'UNSUPPORTED' : 'SUCCESS';

    const [historyRow] = await db
      .insert(smartQueryHistory)
      .values({
        userId: ctx.userId,
        actorRole: ctx.primaryRole,
        originalQuestion: question,
        intent: plan.intent,
        structuredQueryPlan: plan,
        aiProvider: planned.provider,
        executionStatus,
        resultCount: exec.totalCount,
        executionDurationMs: duration,
      })
      .returning();

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorEmail: ctx.email,
      actorRole: ctx.primaryRole,
      action: 'SMART_QUERY_EXECUTED',
      entityType: 'SMART_QUERY',
      entityId: historyRow?.id ?? null,
      newValues: {
        intent: plan.intent,
        aiProvider: planned.provider,
        resultCount: exec.totalCount,
        executionStatus,
      },
      ipAddress: getClientIp(req),
    });

    const startIdx = (page - 1) * pageSize;
    const pagedRows = exec.rows.slice(startIdx, startIdx + pageSize);

    res.json({
      historyId: historyRow?.id,
      question,
      intent: plan.intent,
      interpretation: plan.interpretation,
      explanation,
      executionStatus,
      aiProvider: planned.provider,
      ollamaAvailable: planned.ollamaAvailable,
      notice: planned.notice ?? null,
      scopeDescription: dataset.scopeDescription,
      filtersApplied: plan.filters.map((f) => ({
        field: f.field,
        label: SMART_QUERY_ALLOWED_FIELDS[f.field]?.label ?? f.field,
        operator: f.operator,
        value: f.value ?? null,
      })),
      structuredQueryPlan: plan,
      columns: exec.columns,
      rows: pagedRows,
      totalCount: exec.totalCount,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(exec.rows.length / pageSize)),
      executionDurationMs: duration,
      dataFreshness: dataset.generatedAt,
      canExport: true,
    });
  } catch (error) {
    console.error('Smart Query execute error:', error);
    res.status(500).json({ error: 'Unable to execute Smart Query right now.' });
  }
});

router.post('/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      question: z.string().min(2).max(500),
      format: z.enum(['CSV', 'XLSX']).default('XLSX'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export request.' });
      return;
    }

    const safety = detectMaliciousQueryInput(parsed.data.question);
    if (!safety.safe) {
      res.status(400).json({ error: safety.reason || 'Query rejected.' });
      return;
    }

    const planned = await planSmartQueryWithFallback(parsed.data.question);
    const validated = validateSmartQueryPlan(planned.plan);
    if (!validated.valid || !validated.plan) {
      res.status(422).json({ error: 'Invalid query plan.' });
      return;
    }

    const dataset = await loadAuthorizedStudentDataset(req.authUser!);
    const exec = executeValidatedPlan(validated.plan, dataset, req.authUser!.roles);

    const spec = {
      title: 'StudSRM Smart Query Export',
      subtitle: parsed.data.question,
      generatedBy: `${req.authUser!.email} (${req.authUser!.primaryRole})`,
      generatedAt: dataset.generatedAt,
      filtersSummary: validated.plan.interpretation,
      columns: exec.columns,
      rows: exec.rows as Array<Record<string, string | number | null>>,
      totalsSummary: [{ label: 'Matching Records', value: exec.totalCount }],
    };

    const buf =
      parsed.data.format === 'CSV'
        ? buildCsvReportBuffer(spec)
        : buildXlsxReportBuffer(spec);

    const ext = parsed.data.format === 'CSV' ? 'csv' : 'xlsx';
    const mime =
      parsed.data.format === 'CSV'
        ? 'text/csv; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="studsrm-smart-query-${Date.now()}.${ext}"`
    );
    res.send(buf);
  } catch (error) {
    console.error('Smart Query export error:', error);
    res.status(500).json({ error: 'Failed to export Smart Query results.' });
  }
});

router.get('/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const items = await db
      .select({
        id: smartQueryHistory.id,
        originalQuestion: smartQueryHistory.originalQuestion,
        intent: smartQueryHistory.intent,
        structuredQueryPlan: smartQueryHistory.structuredQueryPlan,
        aiProvider: smartQueryHistory.aiProvider,
        executionStatus: smartQueryHistory.executionStatus,
        resultCount: smartQueryHistory.resultCount,
        executionDurationMs: smartQueryHistory.executionDurationMs,
        createdAt: smartQueryHistory.createdAt,
      })
      .from(smartQueryHistory)
      .where(eq(smartQueryHistory.userId, req.authUser!.userId))
      .orderBy(desc(smartQueryHistory.createdAt))
      .limit(30);

    res.json({ items });
  } catch (error) {
    console.error('Smart Query history error:', error);
    res.status(500).json({ error: 'Failed to load query history.' });
  }
});

router.get('/history/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [row] = await db
      .select()
      .from(smartQueryHistory)
      .where(
        and(
          eq(smartQueryHistory.id, String(req.params.id)),
          eq(smartQueryHistory.userId, req.authUser!.userId)
        )
      );
    if (!row) {
      res.status(404).json({ error: 'Query history item not found.' });
      return;
    }
    res.json({ item: row });
  } catch (error) {
    console.error('Smart Query history detail error:', error);
    res.status(500).json({ error: 'Failed to load history item.' });
  }
});

router.delete('/history/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .delete(smartQueryHistory)
      .where(
        and(
          eq(smartQueryHistory.id, String(req.params.id)),
          eq(smartQueryHistory.userId, req.authUser!.userId)
        )
      );
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete Smart Query history error:', error);
    res.status(500).json({ error: 'Failed to delete history entry.' });
  }
});

router.delete('/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .delete(smartQueryHistory)
      .where(eq(smartQueryHistory.userId, req.authUser!.userId));
    res.json({ ok: true });
  } catch (error) {
    console.error('Clear Smart Query history error:', error);
    res.status(500).json({ error: 'Failed to clear query history.' });
  }
});

export default router;
