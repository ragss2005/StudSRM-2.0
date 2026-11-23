import { Router } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  academicImportErrors,
  internalAssessments,
  internalMarkImportErrors,
  internalMarkImportJobs,
  internalMarks,
  programmes,
  sections,
  semesters,
  semesterResultImportJobs,
  semesterResults,
  students,
  users,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { createNotification, writeAuditLog } from '../audit.ts';
import { hasAnyRole } from '../../utils/rbac.ts';
import { normalizeRegisterNumber } from '../../utils/importEngine.ts';
import {
  autoMapInternalMarkColumns,
  autoMapSemesterResultColumns,
  calculateNormalizedAssessmentScore,
  sanitizeSpreadsheetCell,
  validateGradeAgainstScale,
  validateInternalMarkValue,
  type MarkStatus,
} from '../../utils/academicEngine.ts';
import {
  canFacultyManageSubjectScope,
  getAcademicPolicy,
  getActiveGradeScaleForProgramme,
  recordCalculationSnapshots,
  writeAcademicAudit,
} from './academicsHelpers.ts';

const router = Router();

const MAX_MB = Math.min(20, Math.max(5, Number(process.env.ACADEMIC_IMPORT_MAX_FILE_SIZE_MB || 15)));
const MAX_ROWS = Math.min(10000, Math.max(500, Number(process.env.ACADEMIC_IMPORT_MAX_ROWS || 10000)));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')) {
      cb(null, true);
    } else {
      cb(new Error('Only .xlsx, .xls, and .csv files are permitted.'));
    }
  },
});

function parseSpreadsheetBuffer(buffer: Buffer): {
  headers: string[];
  rows: Array<Record<string, unknown>>;
} {
  const wb = XLSX.read(buffer, { type: 'buffer', cellFormula: false, cellHTML: false });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return { headers: [], rows: [] };
  const sheet = wb.Sheets[sheetName];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });
  if (raw.length > MAX_ROWS) {
    throw new Error(`Uploaded file exceeds the maximum permitted limit of ${MAX_ROWS} rows.`);
  }
  const headers = raw.length > 0 ? Object.keys(raw[0]) : [];
  return { headers, rows: raw };
}

// ===========================================================================
// SECTION 2: INTERNAL MARKS EXCEL/CSV IMPORT ENGINE
// ===========================================================================

router.get(
  '/internal-marks/template',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
      const sectionId = String(req.query.sectionId || '').trim();
      const subjectCode = String(req.query.subjectCode || '').trim();
      const semesterId = String(req.query.semesterId || '').trim();

      let assessmentsList: Array<{ assessmentCode: string; maxMarks: number }> = [];
      let enrolledRows: Array<{ registerNumber: string; fullName: string }> = [];

      if (sectionId && subjectCode && semesterId) {
        assessmentsList = await db
          .select({
            assessmentCode: internalAssessments.assessmentCode,
            maxMarks: internalAssessments.maxMarks,
          })
          .from(internalAssessments)
          .where(
            and(
              eq(internalAssessments.sectionId, sectionId),
              eq(internalAssessments.subjectCode, subjectCode),
              eq(internalAssessments.semesterId, semesterId)
            )
          )
          .orderBy(asc(internalAssessments.assessmentCode));

        enrolledRows = await db
          .select({
            registerNumber: students.registerNumber,
            fullName: students.fullName,
          })
          .from(students)
          .where(and(eq(students.sectionId, sectionId), eq(students.enrollmentStatus, 'ACTIVE')))
          .orderBy(asc(students.registerNumber));
      }

      const codes =
        assessmentsList.length > 0
          ? assessmentsList.map((a) => a.assessmentCode)
          : ['CLA-1', 'CLA-2', 'TASK-1', 'TASK-2', 'TASK-3'];

      // Never prefill fake marks; populate enrolled Register Numbers with blank mark cells if class selected
      const templateRows =
        enrolledRows.length > 0
          ? enrolledRows.map((st) => {
              const r: Record<string, string> = {
                'Register Number': sanitizeSpreadsheetCell(st.registerNumber),
                'Student Name': sanitizeSpreadsheetCell(st.fullName),
              };
              for (const code of codes) r[code] = '';
              return r;
            })
          : [
              codes.reduce<Record<string, string>>(
                (acc, code) => {
                  acc[code] = '';
                  return acc;
                },
                { 'Register Number': '', 'Student Name': '' }
              ),
            ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(templateRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Internal Marks');

      const filename = `studsrm-internal-marks-${subjectCode || 'template'}.${format}`;
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(XLSX.utils.sheet_to_csv(ws));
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
      console.error('Internal marks template error:', error);
      res.status(500).json({ error: 'Failed to generate internal marks template.' });
    }
  }
);

router.post(
  '/internal-marks/import/preview',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  upload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please upload an Excel (.xlsx) or CSV (.csv) file.' });
        return;
      }

      const semesterId = String(req.body.semesterId || '').trim();
      const batchId = String(req.body.batchId || '').trim();
      const sectionId = String(req.body.sectionId || '').trim();
      const subjectCode = String(req.body.subjectCode || '').trim();
      const subjectName = String(req.body.subjectName || subjectCode).trim();
      const academicYear = String(req.body.academicYear || '2025-2026').trim();
      const assessmentId = req.body.assessmentId ? String(req.body.assessmentId).trim() : null;
      const conflictPolicy = String(req.body.conflictPolicy || 'SKIP').toUpperCase() === 'UPDATE' ? 'UPDATE' : 'SKIP';
      let customMapping: Record<string, string> | null = null;
      if (req.body.columnMapping) {
        try {
          customMapping = JSON.parse(String(req.body.columnMapping));
        } catch {
          customMapping = null;
        }
      }

      if (!semesterId || !batchId || !sectionId || !subjectCode) {
        res.status(400).json({
          error: 'Academic semester, batch, section, and subject are required for internal marks import.',
        });
        return;
      }

      // Enforce faculty subject assignment check (Admins & HODs allowed for their scope)
      if (!hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])) {
        const authorized = await canFacultyManageSubjectScope(req, { sectionId, subjectCode, semesterId });
        if (!authorized) {
          res.status(403).json({
            error: 'Unauthorized subject or section. You can only upload internal marks for your assigned classes.',
          });
          return;
        }
      }

      // Load configured assessments for this scope
      const scopeAssessments = await db
        .select()
        .from(internalAssessments)
        .where(
          and(
            eq(internalAssessments.semesterId, semesterId),
            eq(internalAssessments.sectionId, sectionId),
            eq(internalAssessments.subjectCode, subjectCode)
          )
        );

      const targetAssessments = assessmentId
        ? scopeAssessments.filter((a) => a.id === assessmentId)
        : scopeAssessments;

      if (targetAssessments.length === 0) {
        res.status(400).json({
          error: 'No internal assessments are configured for this subject and section. Configure assessments first.',
        });
        return;
      }

      const { headers, rows } = parseSpreadsheetBuffer(file.buffer);
      if (rows.length === 0) {
        res.status(400).json({ error: 'The uploaded file contains no data rows.' });
        return;
      }

      const auto = autoMapInternalMarkColumns(
        headers,
        targetAssessments.map((a) => a.assessmentCode)
      );
      const columnMapping = customMapping || auto.mapping;

      // Build reverse lookup
      const regHeader = Object.entries(columnMapping).find(([, v]) => v === 'registerNumber')?.[0];
      if (!regHeader) {
        res.status(400).json({
          error: 'Could not detect a Register Number column. Please map the Register Number column explicitly.',
          detectedHeaders: headers,
          suggestedMapping: auto.mapping,
        });
        return;
      }

      // Load eligible students in this section
      const enrolledStudents = await db
        .select({
          id: students.id,
          registerNumber: students.registerNumber,
          fullName: students.fullName,
          departmentId: students.departmentId,
        })
        .from(students)
        .where(and(eq(students.sectionId, sectionId), eq(students.batchId, batchId)));

      const studentByReg = new Map(
        enrolledStudents.map((s) => [normalizeRegisterNumber(s.registerNumber), s])
      );

      // Load existing marks for these assessments
      const existingMarks = await db
        .select()
        .from(internalMarks)
        .where(inArray(internalMarks.assessmentId, targetAssessments.map((a) => a.id)));
      const existingMap = new Map(existingMarks.map((m) => [`${m.studentId}::${m.assessmentId}`, m]));

      // Determine mapped assessment columns
      const assessmentColumns: Array<{
        header: string;
        assessment: typeof internalAssessments.$inferSelect;
      }> = [];

      for (const [header, target] of Object.entries(columnMapping)) {
        if (target === 'marks' && targetAssessments.length === 1) {
          assessmentColumns.push({ header, assessment: targetAssessments[0] });
        } else if (target.startsWith('assessment:')) {
          const code = target.slice('assessment:'.length).toUpperCase();
          const matched = targetAssessments.find(
            (a) => a.assessmentCode.toUpperCase() === code
          );
          if (matched) {
            assessmentColumns.push({ header, assessment: matched });
          }
        }
      }

      if (assessmentColumns.length === 0) {
        res.status(400).json({
          error: `No spreadsheet columns matched configured assessments (${targetAssessments.map((a) => a.assessmentCode).join(', ')}).`,
          detectedHeaders: headers,
          suggestedMapping: auto.mapping,
        });
        return;
      }

      const seenRegs = new Set<string>();
      const previewRows: Array<{
        rowNumber: number;
        registerNumber: string;
        studentId: string | null;
        studentName: string;
        action: 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT';
        entries: Array<{
          assessmentId: string;
          assessmentCode: string;
          maxMarks: number;
          previousMarks: number | null;
          previousStatus: string | null;
          newMarks: number | null;
          newStatus: MarkStatus;
          cellAction: 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT';
        }>;
        errors: string[];
      }> = [];

      const errorRecords: Array<{
        rowNumber: number;
        registerNumber: string;
        fieldName: string;
        errorCode: string;
        errorMessage: string;
        rawValue: string;
      }> = [];

      let newCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let rejectedCount = 0;

      for (let i = 0; i < rows.length; i++) {
        const rowNum = i + 2;
        const raw = rows[i];
        const rawReg = String(raw[regHeader] ?? '').trim();
        const regNo = normalizeRegisterNumber(rawReg);
        const rowErrs: string[] = [];

        if (!regNo) {
          rowErrs.push('Missing Register Number.');
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: '',
            fieldName: 'Register Number',
            errorCode: 'MISSING_REG_NO',
            errorMessage: 'Register Number is required.',
            rawValue: rawReg,
          });
        } else if (seenRegs.has(regNo)) {
          rowErrs.push(`Duplicate Register Number ${regNo} in uploaded file.`);
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Register Number',
            errorCode: 'DUPLICATE_IN_FILE',
            errorMessage: `Duplicate student row for ${regNo} inside spreadsheet.`,
            rawValue: rawReg,
          });
        } else {
          seenRegs.add(regNo);
        }

        const student = regNo ? studentByReg.get(regNo) : undefined;
        if (regNo && !student) {
          rowErrs.push(`Student ${regNo} is not enrolled in the selected batch & section.`);
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Register Number',
            errorCode: 'NOT_ENROLLED_IN_SCOPE',
            errorMessage: `Register Number ${regNo} was not found in the selected section.`,
            rawValue: rawReg,
          });
        }

        const entries: typeof previewRows[number]['entries'] = [];

        for (const col of assessmentColumns) {
          const rawCell = String(raw[col.header] ?? '').trim();
          const upper = rawCell.toUpperCase();

          let markStatus: MarkStatus = 'MARKED';
          let parsedVal: number | null = null;

          if (!rawCell || upper === 'NE' || upper === 'NOT_ENTERED') {
            markStatus = 'NOT_ENTERED';
          } else if (upper === 'AB' || upper === 'ABSENT') {
            markStatus = 'ABSENT';
          } else if (upper === 'EX' || upper === 'EXEMPTED') {
            markStatus = 'EXEMPTED';
          } else if (upper === 'WH' || upper === 'WITHHELD') {
            markStatus = 'WITHHELD';
          } else {
            const check = validateInternalMarkValue(rawCell, col.assessment.maxMarks, 'MARKED');
            if (!check.valid) {
              rowErrs.push(`${col.assessment.assessmentCode}: ${check.error}`);
              errorRecords.push({
                rowNumber: rowNum,
                registerNumber: regNo,
                fieldName: col.assessment.assessmentCode,
                errorCode: 'INVALID_MARKS',
                errorMessage: check.error || 'Invalid marks value.',
                rawValue: rawCell,
              });
            } else {
              parsedVal = check.numericValue;
            }
          }

          const existing = student ? existingMap.get(`${student.id}::${col.assessment.id}`) : undefined;
          let cellAction: 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT' = 'CREATE';

          if (col.assessment.publicationStatus === 'LOCKED') {
            rowErrs.push(`${col.assessment.assessmentCode} is LOCKED and cannot be imported.`);
            errorRecords.push({
              rowNumber: rowNum,
              registerNumber: regNo,
              fieldName: col.assessment.assessmentCode,
              errorCode: 'ASSESSMENT_LOCKED',
              errorMessage: `Assessment ${col.assessment.assessmentCode} is locked.`,
              rawValue: rawCell,
            });
            cellAction = 'REJECT';
          } else if (existing && existing.status !== 'NOT_ENTERED') {
            cellAction = conflictPolicy === 'UPDATE' ? 'UPDATE' : 'SKIP';
          } else if (markStatus === 'NOT_ENTERED' && !existing) {
            cellAction = 'SKIP';
          }

          entries.push({
            assessmentId: col.assessment.id,
            assessmentCode: col.assessment.assessmentCode,
            maxMarks: col.assessment.maxMarks,
            previousMarks: existing?.obtainedMarks ?? null,
            previousStatus: existing?.status ?? null,
            newMarks: parsedVal,
            newStatus: markStatus,
            cellAction,
          });
        }

        let rowAction: 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT';
        if (rowErrs.length > 0) {
          rowAction = 'REJECT';
          rejectedCount += 1;
        } else if (entries.some((e) => e.cellAction === 'UPDATE')) {
          rowAction = 'UPDATE';
          updatedCount += 1;
        } else if (entries.some((e) => e.cellAction === 'CREATE')) {
          rowAction = 'CREATE';
          newCount += 1;
        } else {
          rowAction = 'SKIP';
          skippedCount += 1;
        }

        previewRows.push({
          rowNumber: rowNum,
          registerNumber: regNo,
          studentId: student?.id ?? null,
          studentName: student?.fullName ?? String(raw['Student Name'] ?? 'Unknown'),
          action: rowAction,
          entries,
          errors: rowErrs,
        });
      }

      const fileType = file.originalname.toLowerCase().endsWith('.csv') ? 'CSV' : 'XLSX';
      const [job] = await db
        .insert(internalMarkImportJobs)
        .values({
          fileName: file.originalname,
          fileType,
          academicYear,
          semesterId,
          batchId,
          sectionId,
          subjectCode,
          subjectName,
          assessmentId,
          uploadedBy: ctx.userId,
          conflictPolicy,
          detectedHeadersJson: headers,
          columnMappingJson: columnMapping,
          rawRowsJson: rows,
          previewSummaryJson: previewRows,
          totalRows: rows.length,
          successfulRows: newCount,
          updatedRows: updatedCount,
          skippedRows: skippedCount,
          rejectedRows: rejectedCount,
          status: 'PREVIEW_READY',
        })
        .returning();

      if (errorRecords.length > 0) {
        await db.insert(internalMarkImportErrors).values(
          errorRecords.map((e) => ({
            importJobId: job.id,
            ...e,
          }))
        );
      }

      res.status(201).json({
        jobId: job.id,
        fileName: job.fileName,
        conflictPolicy,
        detectedHeaders: headers,
        columnMapping,
        unmatchedHeaders: auto.unmatchedHeaders,
        summary: {
          totalRows: rows.length,
          newCount,
          updatedCount,
          skippedCount,
          rejectedCount,
        },
        rows: previewRows,
        errors: errorRecords,
      });
    } catch (error) {
      console.error('Internal marks import preview error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to validate internal marks file.',
      });
    }
  }
);

router.post(
  '/internal-marks/import/confirm',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const jobId = String(req.body.jobId || '').trim();
      if (!jobId) {
        res.status(400).json({ error: 'Import jobId is required.' });
        return;
      }

      const [job] = await db
        .select()
        .from(internalMarkImportJobs)
        .where(eq(internalMarkImportJobs.id, jobId));

      if (!job) {
        res.status(404).json({ error: 'Internal marks import job not found.' });
        return;
      }
      if (job.status === 'COMMITTED') {
        res.status(409).json({ error: 'This import job has already been committed and cannot be replayed.' });
        return;
      }
      if (!hasAnyRole(ctx.roles, ['ADMIN']) && job.uploadedBy !== ctx.userId) {
        res.status(403).json({ error: 'Only the uploader or Admin can confirm this import job.' });
        return;
      }

      const previewRows = (job.previewSummaryJson || []) as Array<{
        studentId: string | null;
        action: string;
        entries: Array<{
          assessmentId: string;
          assessmentCode: string;
          newMarks: number | null;
          newStatus: MarkStatus;
          cellAction: string;
        }>;
      }>;

      const assessmentRows = await db
        .select()
        .from(internalAssessments)
        .where(
          and(
            eq(internalAssessments.semesterId, job.semesterId),
            eq(internalAssessments.sectionId, job.sectionId),
            eq(internalAssessments.subjectCode, job.subjectCode)
          )
        );
      const assessMap = new Map(assessmentRows.map((a) => [a.id, a]));
      const policy = await getAcademicPolicy(ctx.departmentId);

      let createdMarks = 0;
      let updatedMarks = 0;

      await db.transaction(async (tx) => {
        const now = new Date();
        for (const row of previewRows) {
          if (row.action === 'REJECT' || !row.studentId) continue;
          for (const entry of row.entries) {
            if (entry.cellAction === 'SKIP' || entry.cellAction === 'REJECT') continue;
            const assess = assessMap.get(entry.assessmentId);
            if (!assess) continue;

            const calc = calculateNormalizedAssessmentScore(
              entry.newMarks,
              assess.maxMarks,
              assess.weightage,
              entry.newStatus,
              policy.absentInternalPolicy
            );

            const [existing] = await tx
              .select()
              .from(internalMarks)
              .where(
                and(
                  eq(internalMarks.studentId, row.studentId),
                  eq(internalMarks.assessmentId, entry.assessmentId)
                )
              );

            if (existing) {
              if (job.conflictPolicy !== 'UPDATE' && existing.status !== 'NOT_ENTERED') continue;
              await tx
                .update(internalMarks)
                .set({
                  obtainedMarks: entry.newMarks,
                  normalizedScore: calc.normalizedScore,
                  status: entry.newStatus,
                  updatedBy: ctx.userId,
                  updatedAt: now,
                  version: existing.version + 1,
                })
                .where(eq(internalMarks.id, existing.id));
              updatedMarks += 1;
            } else {
              await tx.insert(internalMarks).values({
                studentId: row.studentId,
                assessmentId: entry.assessmentId,
                subjectCode: job.subjectCode,
                obtainedMarks: entry.newMarks,
                normalizedScore: calc.normalizedScore,
                status: entry.newStatus,
                enteredBy: ctx.userId,
                updatedBy: ctx.userId,
              });
              createdMarks += 1;
            }
          }
        }

        await tx
          .update(internalMarkImportJobs)
          .set({ status: 'COMMITTED', completedAt: now })
          .where(eq(internalMarkImportJobs.id, job.id));
      });

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
        action: 'INTERNAL_MARKS_IMPORT_COMMITTED',
        entityType: 'INTERNAL_MARK_IMPORT_JOB',
        entityId: job.id,
        newValues: { subjectCode: job.subjectCode, createdMarks, updatedMarks },
        ipAddress: getClientIp(req),
      });

      res.json({
        message: 'Internal marks import committed transactionally.',
        jobId: job.id,
        createdMarks,
        updatedMarks,
      });
    } catch (error) {
      console.error('Confirm internal marks import error:', error);
      res.status(500).json({ error: 'Failed to commit internal marks import.' });
    }
  }
);

router.get(
  '/internal-marks/import/history',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const rows = await db
        .select({
          id: internalMarkImportJobs.id,
          fileName: internalMarkImportJobs.fileName,
          fileType: internalMarkImportJobs.fileType,
          academicYear: internalMarkImportJobs.academicYear,
          semesterNumber: semesters.semesterNumber,
          sectionName: sections.sectionName,
          subjectCode: internalMarkImportJobs.subjectCode,
          subjectName: internalMarkImportJobs.subjectName,
          uploadedBy: internalMarkImportJobs.uploadedBy,
          uploaderEmail: users.email,
          conflictPolicy: internalMarkImportJobs.conflictPolicy,
          totalRows: internalMarkImportJobs.totalRows,
          successfulRows: internalMarkImportJobs.successfulRows,
          updatedRows: internalMarkImportJobs.updatedRows,
          skippedRows: internalMarkImportJobs.skippedRows,
          rejectedRows: internalMarkImportJobs.rejectedRows,
          status: internalMarkImportJobs.status,
          uploadedAt: internalMarkImportJobs.uploadedAt,
          completedAt: internalMarkImportJobs.completedAt,
        })
        .from(internalMarkImportJobs)
        .innerJoin(semesters, eq(internalMarkImportJobs.semesterId, semesters.id))
        .innerJoin(sections, eq(internalMarkImportJobs.sectionId, sections.id))
        .innerJoin(users, eq(internalMarkImportJobs.uploadedBy, users.id))
        .orderBy(desc(internalMarkImportJobs.uploadedAt))
        .limit(60);

      const scoped = hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])
        ? rows
        : rows.filter((r) => r.uploadedBy === ctx.userId);

      res.json({ items: scoped });
    } catch (error) {
      console.error('Internal marks import history error:', error);
      res.status(500).json({ error: 'Failed to load internal marks import history.' });
    }
  }
);

router.get(
  '/internal-marks/import/:jobId',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const [job] = await db
        .select()
        .from(internalMarkImportJobs)
        .where(eq(internalMarkImportJobs.id, String(req.params.jobId)));
      if (!job) {
        res.status(404).json({ error: 'Import job not found.' });
        return;
      }
      if (!hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD']) && job.uploadedBy !== req.authUser!.userId) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      res.json({ job });
    } catch (error) {
      console.error('Get internal marks import job error:', error);
      res.status(500).json({ error: 'Failed to load import job details.' });
    }
  }
);

router.get(
  '/internal-marks/import/:jobId/errors',
  requireAuth,
  requireRoles('FACULTY', 'MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const format = String(req.query.format || 'json').toLowerCase();
      const errs = await db
        .select()
        .from(internalMarkImportErrors)
        .where(eq(internalMarkImportErrors.importJobId, jobId))
        .orderBy(asc(internalMarkImportErrors.rowNumber));

      if (format === 'csv') {
        const rows = errs.map((e) => ({
          'Row Number': e.rowNumber,
          'Register Number': sanitizeSpreadsheetCell(e.registerNumber),
          Field: sanitizeSpreadsheetCell(e.fieldName),
          'Error Code': e.errorCode,
          Message: sanitizeSpreadsheetCell(e.errorMessage),
          'Raw Value': sanitizeSpreadsheetCell(e.rawValue),
        }));
        const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'No errors' }]);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="internal-marks-errors-${jobId.slice(0, 8)}.csv"`);
        res.send(XLSX.utils.sheet_to_csv(ws));
        return;
      }

      res.json({ items: errs });
    } catch (error) {
      console.error('Internal marks import errors error:', error);
      res.status(500).json({ error: 'Failed to load import errors.' });
    }
  }
);

// ===========================================================================
// SECTION 3: SEMESTER RESULTS EXCEL/CSV IMPORT ENGINE (SEPARATE FROM INTERNAL MARKS)
// ===========================================================================

router.get(
  '/semester-results/template',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
      const templateRows = [
        {
          'Register Number': '',
          'Subject Code': '',
          'Subject Name': '',
          'Subject Category': 'CORE',
          Credits: '',
          Grade: '',
          'Grade Point': '',
          'Result Status': 'PASS',
          'Official SGPA': '',
          'Official CGPA': '',
        },
      ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(templateRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Semester Results');

      const filename = `studsrm-semester-results-template.${format}`;
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(XLSX.utils.sheet_to_csv(ws));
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
      console.error('Semester results template error:', error);
      res.status(500).json({ error: 'Failed to generate semester results template.' });
    }
  }
);

const VALID_RESULT_STATUSES = new Set([
  'PASS',
  'FAIL',
  'WITHHELD',
  'ABSENT',
  'INCOMPLETE',
  'REVALUATION_PENDING',
  'UPDATED',
]);

router.post(
  '/semester-results/import/preview',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  upload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please upload an Excel (.xlsx) or CSV (.csv) file.' });
        return;
      }

      const academicYear = String(req.body.academicYear || '2025-2026').trim();
      const semesterId = String(req.body.semesterId || '').trim();
      const programmeId = String(req.body.programmeId || '').trim();
      const batchId = String(req.body.batchId || '').trim();
      const sectionId = req.body.sectionId ? String(req.body.sectionId).trim() : null;
      const examinationSession = String(req.body.examinationSession || 'NOV-DEC 2025').trim();
      const conflictPolicy =
        String(req.body.conflictPolicy || 'SKIP').toUpperCase() === 'NEW_VERSION'
          ? 'NEW_VERSION'
          : 'SKIP';
      const publishImmediately = String(req.body.publishImmediately || 'false') === 'true';

      if (!semesterId || !programmeId || !batchId || !examinationSession) {
        res.status(400).json({
          error: 'Semester, programme, batch, and examination session are required.',
        });
        return;
      }

      const { headers, rows } = parseSpreadsheetBuffer(file.buffer);
      if (rows.length === 0) {
        res.status(400).json({ error: 'The uploaded spreadsheet contains no rows.' });
        return;
      }

      const auto = autoMapSemesterResultColumns(headers);
      let columnMapping = auto.mapping;
      if (req.body.columnMapping) {
        try {
          columnMapping = JSON.parse(String(req.body.columnMapping));
        } catch {
          // keep auto mapping
        }
      }

      const targetToHeader = new Map<string, string>();
      for (const [h, t] of Object.entries(columnMapping)) {
        if (t && t !== '__ignore__') targetToHeader.set(t, h);
      }

      const getCell = (row: Record<string, unknown>, field: string) => {
        const h = targetToHeader.get(field);
        return h ? String(row[h] ?? '').trim() : '';
      };

      const gradeScale = await getActiveGradeScaleForProgramme(programmeId);
      if (gradeScale.length === 0) {
        res.status(400).json({
          error: 'No active grading scale configured for the selected programme. Configure grading scales first.',
        });
        return;
      }

      const scopedStudents = await db
        .select()
        .from(students)
        .where(
          sectionId
            ? and(
                eq(students.programmeId, programmeId),
                eq(students.batchId, batchId),
                eq(students.sectionId, sectionId)
              )
            : and(eq(students.programmeId, programmeId), eq(students.batchId, batchId))
        );
      const studentByReg = new Map(
        scopedStudents.map((s) => [normalizeRegisterNumber(s.registerNumber), s])
      );

      const existingResults = await db
        .select()
        .from(semesterResults)
        .where(
          and(
            eq(semesterResults.semesterId, semesterId),
            eq(semesterResults.examinationSession, examinationSession),
            eq(semesterResults.isLatestVersion, true)
          )
        );
      const existingMap = new Map(
        existingResults.map((r) => [`${r.studentId}::${r.subjectCode.toUpperCase()}`, r])
      );

      const seenPairs = new Set<string>();
      const previewRows: Array<{
        rowNumber: number;
        action: 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT';
        studentId: string | null;
        sectionId: string | null;
        departmentId: string | null;
        registerNumber: string;
        studentName: string;
        subjectCode: string;
        subjectName: string;
        subjectCategory: string;
        credits: number;
        grade: string;
        gradePoint: number;
        resultStatus: string;
        officialSgpa: number | null;
        officialCgpa: number | null;
        previousGrade: string | null;
        previousResultId: string | null;
        previousVersion: number;
        errors: string[];
      }> = [];

      const errorRecords: Array<{
        rowNumber: number;
        registerNumber: string;
        fieldName: string;
        errorCode: string;
        errorMessage: string;
        rawValue: string;
      }> = [];

      let newCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let rejectedCount = 0;

      for (let i = 0; i < rows.length; i++) {
        const rowNum = i + 2;
        const raw = rows[i];
        const rowErrs: string[] = [];

        const rawReg = getCell(raw, 'registerNumber');
        const regNo = normalizeRegisterNumber(rawReg);
        const subjectCode = getCell(raw, 'subjectCode').toUpperCase();
        const subjectName = getCell(raw, 'subjectName') || subjectCode;
        const subjectCategory = getCell(raw, 'subjectCategory') || 'CORE';
        const rawCredits = getCell(raw, 'credits');
        const credits = Number(rawCredits);
        const rawGrade = getCell(raw, 'grade').toUpperCase();
        const rawGp = getCell(raw, 'gradePoint');
        const parsedGp = rawGp ? Number(rawGp) : null;
        const rawStatus = (getCell(raw, 'resultStatus') || 'PASS').toUpperCase();
        const rawOffSgpa = getCell(raw, 'officialSgpa');
        const rawOffCgpa = getCell(raw, 'officialCgpa');

        const student = regNo ? studentByReg.get(regNo) : undefined;
        if (!regNo || !student) {
          const msg = !regNo
            ? 'Register Number is required.'
            : `Student ${regNo} not found in selected programme/batch scope.`;
          rowErrs.push(msg);
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Register Number',
            errorCode: 'INVALID_STUDENT',
            errorMessage: msg,
            rawValue: rawReg,
          });
        }

        if (!subjectCode) {
          rowErrs.push('Subject Code is required.');
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Subject Code',
            errorCode: 'MISSING_SUBJECT_CODE',
            errorMessage: 'Subject Code is required.',
            rawValue: subjectCode,
          });
        }

        const pairKey = `${regNo}::${subjectCode}`;
        if (regNo && subjectCode && seenPairs.has(pairKey)) {
          rowErrs.push(`Duplicate result row for ${regNo} in ${subjectCode}.`);
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Subject Code',
            errorCode: 'DUPLICATE_IN_FILE',
            errorMessage: `Duplicate record for ${regNo} and ${subjectCode} in file.`,
            rawValue: subjectCode,
          });
        } else if (regNo && subjectCode) {
          seenPairs.add(pairKey);
        }

        if (!Number.isFinite(credits) || credits <= 0 || credits > 20) {
          rowErrs.push(`Invalid credits "${rawCredits}".`);
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Credits',
            errorCode: 'INVALID_CREDITS',
            errorMessage: `Credits must be between 0.5 and 20 (received "${rawCredits}").`,
            rawValue: rawCredits,
          });
        }

        if (!VALID_RESULT_STATUSES.has(rawStatus)) {
          rowErrs.push(`Invalid result status "${rawStatus}".`);
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Result Status',
            errorCode: 'INVALID_RESULT_STATUS',
            errorMessage: `Unrecognized result status "${rawStatus}".`,
            rawValue: rawStatus,
          });
        }

        const gradeCheck = validateGradeAgainstScale(rawGrade, parsedGp, gradeScale);
        if (!gradeCheck.valid) {
          rowErrs.push(gradeCheck.error || 'Invalid grade.');
          errorRecords.push({
            rowNumber: rowNum,
            registerNumber: regNo,
            fieldName: 'Grade',
            errorCode: 'GRADE_SCALE_MISMATCH',
            errorMessage: gradeCheck.error || 'Grade does not match configured scale.',
            rawValue: `${rawGrade} (${rawGp})`,
          });
        }

        const existing = student && subjectCode ? existingMap.get(`${student.id}::${subjectCode}`) : undefined;
        let action: 'CREATE' | 'UPDATE' | 'SKIP' | 'REJECT';
        if (rowErrs.length > 0) {
          action = 'REJECT';
          rejectedCount += 1;
        } else if (existing) {
          if (conflictPolicy === 'NEW_VERSION') {
            action = 'UPDATE';
            updatedCount += 1;
          } else {
            action = 'SKIP';
            skippedCount += 1;
          }
        } else {
          action = 'CREATE';
          newCount += 1;
        }

        previewRows.push({
          rowNumber: rowNum,
          action,
          studentId: student?.id ?? null,
          sectionId: student?.sectionId ?? null,
          departmentId: student?.departmentId ?? null,
          registerNumber: regNo,
          studentName: student?.fullName ?? 'Unknown',
          subjectCode,
          subjectName,
          subjectCategory,
          credits: Number.isFinite(credits) ? credits : 0,
          grade: rawGrade,
          gradePoint: gradeCheck.matched?.gradePoint ?? (parsedGp ?? 0),
          resultStatus: rawStatus,
          officialSgpa: rawOffSgpa && Number.isFinite(Number(rawOffSgpa)) ? Number(rawOffSgpa) : null,
          officialCgpa: rawOffCgpa && Number.isFinite(Number(rawOffCgpa)) ? Number(rawOffCgpa) : null,
          previousGrade: existing?.grade ?? null,
          previousResultId: existing?.id ?? null,
          previousVersion: existing?.version ?? 0,
          errors: rowErrs,
        });
      }

      const fileType = file.originalname.toLowerCase().endsWith('.csv') ? 'CSV' : 'XLSX';
      const [job] = await db
        .insert(semesterResultImportJobs)
        .values({
          fileName: file.originalname,
          fileType,
          academicYear,
          semesterId,
          programmeId,
          batchId,
          sectionId,
          examinationSession,
          uploadedBy: ctx.userId,
          conflictPolicy,
          publishImmediately,
          detectedHeadersJson: headers,
          columnMappingJson: columnMapping,
          rawRowsJson: rows,
          previewSummaryJson: previewRows,
          totalRows: rows.length,
          successfulRows: newCount,
          updatedRows: updatedCount,
          skippedRows: skippedCount,
          rejectedRows: rejectedCount,
          status: 'PREVIEW_READY',
        })
        .returning();

      if (errorRecords.length > 0) {
        await db.insert(academicImportErrors).values(
          errorRecords.map((e) => ({
            importJobId: job.id,
            ...e,
          }))
        );
      }

      res.status(201).json({
        jobId: job.id,
        fileName: job.fileName,
        conflictPolicy,
        publishImmediately,
        detectedHeaders: headers,
        columnMapping,
        unmatchedHeaders: auto.unmatchedHeaders,
        summary: {
          totalRows: rows.length,
          newCount,
          updatedCount,
          skippedCount,
          rejectedCount,
        },
        rows: previewRows,
        errors: errorRecords,
      });
    } catch (error) {
      console.error('Semester results import preview error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to validate semester results file.',
      });
    }
  }
);

router.post(
  '/semester-results/import/confirm',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authUser!;
      const jobId = String(req.body.jobId || '').trim();
      const publishNow =
        req.body.publishImmediately !== undefined
          ? Boolean(req.body.publishImmediately)
          : undefined;

      const [job] = await db
        .select()
        .from(semesterResultImportJobs)
        .where(eq(semesterResultImportJobs.id, jobId));

      if (!job) {
        res.status(404).json({ error: 'Semester result import job not found.' });
        return;
      }
      if (job.status === 'COMMITTED') {
        res.status(409).json({ error: 'This semester result import job has already been committed.' });
        return;
      }

      const shouldPublish = publishNow ?? job.publishImmediately;
      const pubStatus = shouldPublish ? 'PUBLISHED' : 'DRAFT';
      const previewRows = (job.previewSummaryJson || []) as Array<{
        action: string;
        studentId: string | null;
        sectionId: string | null;
        departmentId: string | null;
        subjectCode: string;
        subjectName: string;
        subjectCategory: string;
        credits: number;
        grade: string;
        gradePoint: number;
        resultStatus: string;
        officialSgpa: number | null;
        officialCgpa: number | null;
        previousResultId: string | null;
        previousVersion: number;
      }>;

      const affectedStudentIds = new Set<string>();
      let createdCount = 0;
      let versionedCount = 0;

      await db.transaction(async (tx) => {
        const now = new Date();
        for (const row of previewRows) {
          if (row.action === 'REJECT' || row.action === 'SKIP' || !row.studentId || !row.sectionId || !row.departmentId) {
            continue;
          }

          if (row.action === 'UPDATE' && row.previousResultId) {
            // Preserve previous version, never silently overwrite!
            await tx
              .update(semesterResults)
              .set({ isLatestVersion: false, updatedAt: now })
              .where(eq(semesterResults.id, row.previousResultId));

            const [inserted] = await tx
              .insert(semesterResults)
              .values({
                studentId: row.studentId,
                departmentId: row.departmentId,
                programmeId: job.programmeId,
                batchId: job.batchId,
                sectionId: row.sectionId,
                semesterId: job.semesterId,
                academicYear: job.academicYear,
                examinationSession: job.examinationSession,
                subjectCode: row.subjectCode,
                subjectName: row.subjectName,
                subjectCategory: row.subjectCategory,
                credits: row.credits,
                grade: row.grade,
                gradePoint: row.gradePoint,
                resultStatus: row.resultStatus,
                sourceType: 'OFFICIAL_IMPORT',
                publicationStatus: pubStatus,
                officialSgpa: row.officialSgpa,
                officialCgpa: row.officialCgpa,
                previousVersionId: row.previousResultId,
                isLatestVersion: true,
                version: row.previousVersion + 1,
                importedBy: ctx.userId,
                importedAt: now,
                publishedAt: shouldPublish ? now : null,
              })
              .returning();

            await writeAcademicAudit({
              recordType: 'SEMESTER_RESULT',
              recordId: inserted.id,
              studentId: row.studentId,
              action: 'VERSIONED_OFFICIAL_IMPORT',
              previousValue: { previousResultId: row.previousResultId, version: row.previousVersion },
              newValue: { grade: row.grade, gradePoint: row.gradePoint, version: inserted.version },
              reason: `Official semester results import (${job.fileName})`,
              actorUserId: ctx.userId,
              actorEmail: ctx.email,
              actorRole: ctx.primaryRole,
            });
            versionedCount += 1;
            affectedStudentIds.add(row.studentId);
          } else if (row.action === 'CREATE') {
            await tx.insert(semesterResults).values({
              studentId: row.studentId,
              departmentId: row.departmentId,
              programmeId: job.programmeId,
              batchId: job.batchId,
              sectionId: row.sectionId,
              semesterId: job.semesterId,
              academicYear: job.academicYear,
              examinationSession: job.examinationSession,
              subjectCode: row.subjectCode,
              subjectName: row.subjectName,
              subjectCategory: row.subjectCategory,
              credits: row.credits,
              grade: row.grade,
              gradePoint: row.gradePoint,
              resultStatus: row.resultStatus,
              sourceType: 'OFFICIAL_IMPORT',
              publicationStatus: pubStatus,
              officialSgpa: row.officialSgpa,
              officialCgpa: row.officialCgpa,
              isLatestVersion: true,
              version: 1,
              importedBy: ctx.userId,
              importedAt: now,
              publishedAt: shouldPublish ? now : null,
            });
            createdCount += 1;
            affectedStudentIds.add(row.studentId);
          }
        }

        await tx
          .update(semesterResultImportJobs)
          .set({ status: 'COMMITTED', publishImmediately: shouldPublish, completedAt: now })
          .where(eq(semesterResultImportJobs.id, job.id));
      });

      // Record updated calculation snapshots and notify students if published
      for (const stId of affectedStudentIds) {
        await recordCalculationSnapshots(stId, ctx.userId);
        if (shouldPublish) {
          const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, stId));
          if (st?.userId) {
            await createNotification({
              userId: st.userId,
              title: 'Semester Examination Results Published',
              message: `Official results for ${job.examinationSession} (${job.academicYear}) are now available in your Academic Portal.`,
              category: 'ACADEMICS',
            });
          }
        }
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        actorRole: ctx.primaryRole,
        action: 'SEMESTER_RESULTS_IMPORT_COMMITTED',
        entityType: 'SEMESTER_RESULT_IMPORT_JOB',
        entityId: job.id,
        newValues: { createdCount, versionedCount, published: shouldPublish },
        ipAddress: getClientIp(req),
      });

      res.json({
        message: `Semester results committed (${shouldPublish ? 'Published' : 'Saved as Draft'}).`,
        jobId: job.id,
        createdCount,
        versionedCount,
      });
    } catch (error) {
      console.error('Confirm semester results import error:', error);
      res.status(500).json({ error: 'Failed to commit semester results import.' });
    }
  }
);

router.get(
  '/semester-results/import/history',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (_req, res) => {
    try {
      const items = await db
        .select({
          id: semesterResultImportJobs.id,
          fileName: semesterResultImportJobs.fileName,
          fileType: semesterResultImportJobs.fileType,
          academicYear: semesterResultImportJobs.academicYear,
          semesterNumber: semesters.semesterNumber,
          programmeCode: programmes.programmeCode,
          examinationSession: semesterResultImportJobs.examinationSession,
          uploaderEmail: users.email,
          publishImmediately: semesterResultImportJobs.publishImmediately,
          totalRows: semesterResultImportJobs.totalRows,
          successfulRows: semesterResultImportJobs.successfulRows,
          updatedRows: semesterResultImportJobs.updatedRows,
          skippedRows: semesterResultImportJobs.skippedRows,
          rejectedRows: semesterResultImportJobs.rejectedRows,
          status: semesterResultImportJobs.status,
          uploadedAt: semesterResultImportJobs.uploadedAt,
          completedAt: semesterResultImportJobs.completedAt,
        })
        .from(semesterResultImportJobs)
        .innerJoin(semesters, eq(semesterResultImportJobs.semesterId, semesters.id))
        .innerJoin(programmes, eq(semesterResultImportJobs.programmeId, programmes.id))
        .innerJoin(users, eq(semesterResultImportJobs.uploadedBy, users.id))
        .orderBy(desc(semesterResultImportJobs.uploadedAt))
        .limit(60);

      res.json({ items });
    } catch (error) {
      console.error('Semester results import history error:', error);
      res.status(500).json({ error: 'Failed to load semester results import history.' });
    }
  }
);

router.get(
  '/semester-results/import/:jobId',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req, res) => {
    try {
      const [job] = await db
        .select()
        .from(semesterResultImportJobs)
        .where(eq(semesterResultImportJobs.id, String(req.params.jobId)));
      if (!job) {
        res.status(404).json({ error: 'Import job not found.' });
        return;
      }
      res.json({ job });
    } catch (error) {
      console.error('Get semester result import job error:', error);
      res.status(500).json({ error: 'Failed to load import job.' });
    }
  }
);

router.get(
  '/semester-results/import/:jobId/errors',
  requireAuth,
  requireRoles('HOD', 'ADMIN'),
  async (req, res) => {
    try {
      const jobId = String(req.params.jobId);
      const format = String(req.query.format || 'json').toLowerCase();
      const errs = await db
        .select()
        .from(academicImportErrors)
        .where(eq(academicImportErrors.importJobId, jobId))
        .orderBy(asc(academicImportErrors.rowNumber));

      if (format === 'csv') {
        const rows = errs.map((e) => ({
          'Row Number': e.rowNumber,
          'Register Number': sanitizeSpreadsheetCell(e.registerNumber),
          Field: sanitizeSpreadsheetCell(e.fieldName),
          'Error Code': e.errorCode,
          Message: sanitizeSpreadsheetCell(e.errorMessage),
          'Raw Value': sanitizeSpreadsheetCell(e.rawValue),
        }));
        const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'No errors' }]);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="semester-results-errors-${jobId.slice(0, 8)}.csv"`);
        res.send(XLSX.utils.sheet_to_csv(ws));
        return;
      }

      res.json({ items: errs });
    } catch (error) {
      console.error('Semester results import errors error:', error);
      res.status(500).json({ error: 'Failed to load rejected-row report.' });
    }
  }
);

export default router;
