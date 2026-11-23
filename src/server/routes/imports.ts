import { Router } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  batches,
  departments,
  importJobErrors,
  importJobs,
  programmes,
  roles,
  sections,
  semesters,
  studentCustomFields,
  studentCustomFieldValues,
  students,
  userRoles,
  users,
  verificationTokens,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { writeAuditLog } from '../audit.ts';
import { generateOpaqueToken, sha256Hex } from '../crypto.ts';
import {
  autoMapColumns,
  validateImportRows,
  type ConflictPolicy,
  type CustomFieldDefinitionLite,
  type ImportReferenceCatalog,
} from '../../utils/importEngine.ts';
import { hasAnyRole } from '../../utils/rbac.ts';

const router = Router();

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.toLowerCase().split('.').pop() || '';
    const allowedExts = ['xlsx', 'xls', 'csv'];
    const allowedMimes = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
      'application/csv',
      'text/plain',
      'application/octet-stream',
    ];
    if (!allowedExts.includes(ext) || !allowedMimes.includes(file.mimetype)) {
      cb(new Error('Only valid Excel (.xlsx, .xls) and CSV (.csv) files up to 5 MB are allowed.'));
      return;
    }
    cb(null, true);
  },
});

async function buildReferenceCatalog(
  req: AuthRequest,
  opts?: { targetBatchId?: string | null; targetSectionId?: string | null }
): Promise<ImportReferenceCatalog> {
  const [depts, progs, btchs, secs, sems, existingStudents, cfs] = await Promise.all([
    db.select().from(departments),
    db.select().from(programmes),
    db.select().from(batches),
    db.select().from(sections),
    db.select().from(semesters),
    db.select({ registerNumber: students.registerNumber }).from(students),
    db
      .select()
      .from(studentCustomFields)
      .where(eq(studentCustomFields.isActive, true))
      .orderBy(asc(studentCustomFields.fieldName)),
  ]);

  const semById = new Map(sems.map((s) => [s.id, s.semesterNumber]));
  const isAdmin = hasAnyRole(req.authUser!.roles, ['ADMIN']);

  const targetSection = opts?.targetSectionId
    ? secs.find((s) => s.id === opts.targetSectionId)
    : undefined;
  const targetBatch = opts?.targetBatchId
    ? btchs.find((b) => b.id === opts.targetBatchId)
    : targetSection
    ? btchs.find((b) => b.id === targetSection.batchId)
    : undefined;
  const targetProg = targetBatch
    ? progs.find((p) => p.id === targetBatch.programmeId)
    : progs[0];
  const targetDept = targetProg
    ? depts.find((d) => d.id === targetProg.departmentId)
    : depts[0];

  return {
    departments: depts.map((d) => ({ id: d.id, code: d.departmentCode, name: d.departmentName })),
    programmes: progs.map((p) => ({
      id: p.id,
      code: p.programmeCode,
      name: p.programmeName,
      departmentId: p.departmentId,
    })),
    batches: btchs.map((b) => ({
      id: b.id,
      name: b.batchName,
      admissionYear: b.admissionYear,
      programmeId: b.programmeId,
    })),
    sections: secs.map((s) => ({
      id: s.id,
      name: s.sectionName,
      batchId: s.batchId,
      semesterNumber: semById.get(s.semesterId),
    })),
    existingRegisterNumbers: new Set(existingStudents.map((s) => s.registerNumber)),
    customFields: cfs.map((cf) => ({
      id: cf.id,
      fieldName: cf.fieldName,
      internalKey: cf.internalKey,
      fieldType: cf.fieldType as CustomFieldDefinitionLite['fieldType'],
      isRequired: cf.isRequired,
      dropdownOptions: (cf.dropdownOptionsJson as string[] | null) ?? [],
      isActive: cf.isActive,
    })),
    defaultDepartmentId: targetDept?.id,
    defaultProgrammeId: targetProg?.id,
    defaultBatchId: targetBatch?.id,
    defaultSectionId: targetSection?.id,
    defaultSemester: targetSection ? semById.get(targetSection.semesterId) : 3,
    allowedBatchSectionPairs: isAdmin ? null : req.authUser!.mentorAssignedSections ?? [],
  };
}

// ---------------------------------------------------------------------------
// Downloadable Official Excel / CSV Template (includes active Custom Fields)
// ---------------------------------------------------------------------------

router.get(
  '/templates/students',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR', 'HOD'),
  async (req, res) => {
    try {
      const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
      const activeFields = await db
        .select()
        .from(studentCustomFields)
        .where(eq(studentCustomFields.isActive, true))
        .orderBy(asc(studentCustomFields.fieldName));

      const standardHeaders = [
        'Register Number',
        'Student Name',
        'Student ID',
        'Institutional Email',
        'Personal Email',
        'Phone Number',
        'Department',
        'Programme',
        'Batch',
        'Admission Year',
        'Semester',
        'Section',
        'Date of Birth',
        'Gender',
      ];
      const customHeaders = activeFields.map((f) => f.fieldName);
      const headers = [...standardHeaders, ...customHeaders];

      const sampleRow = [
        'RA2411003050301',
        'Arjun Subramani',
        'SRM-24-0301',
        'ra2411003050301ist@gmail.com',
        'arjun.personal@gmail.com',
        '9840250301',
        'CSE',
        'BTECH-CSE',
        '2024-2028',
        '2024',
        '3',
        'A',
        '2006-05-12',
        'Male',
        ...activeFields.map((f) => {
          if (f.fieldType === 'BOOLEAN') return f.defaultValue || 'No';
          if (f.fieldType === 'DROPDOWN') {
            const opts = (f.dropdownOptionsJson as string[] | null) ?? [];
            return opts[0] || '';
          }
          if (f.fieldType === 'PHONE') return '9840000001';
          return f.defaultValue || '';
        }),
      ];

      if (format === 'csv') {
        const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
        const csv = [headers.map(esc).join(','), sampleRow.map(esc).join(',')].join('\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="studsrm-student-import-template.csv"');
        res.send(csv);
        return;
      }

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);
      ws['!cols'] = headers.map((h) => ({ wch: Math.max(18, h.length + 4) }));
      XLSX.utils.book_append_sheet(wb, ws, 'Student Import');
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="studsrm-student-import-template.xlsx"'
      );
      res.send(buf);
    } catch (error) {
      console.error('Template generation error:', error);
      res.status(500).json({ error: 'Failed to generate student import template.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Step 1: Upload XLSX / CSV -> Parse -> Smart Auto-Map -> Persist Preview
// ---------------------------------------------------------------------------

router.post(
  '/students/upload',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR'),
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'File upload validation failed.' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select an Excel (.xlsx) or CSV (.csv) file to upload.' });
        return;
      }

      const targetBatchId = req.body?.targetBatchId ? String(req.body.targetBatchId) : null;
      const targetSectionId = req.body?.targetSectionId ? String(req.body.targetSectionId) : null;
      const conflictPolicy: ConflictPolicy =
        String(req.body?.conflictPolicy || 'SKIP') === 'UPDATE' ? 'UPDATE' : 'SKIP';

      // Mentor authorization check on target class if specified
      if (!hasAnyRole(req.authUser!.roles, ['ADMIN']) && targetBatchId && targetSectionId) {
        const allowed = req.authUser!.mentorAssignedSections ?? [];
        const ok = allowed.some((a) => a.batchId === targetBatchId && a.sectionId === targetSectionId);
        if (!ok) {
          res.status(403).json({
            error: 'You are not authorized to import students for this batch and section.',
          });
          return;
        }
      }

      let workbook: XLSX.WorkBook;
      try {
        workbook = XLSX.read(file.buffer, { type: 'buffer', raw: false });
      } catch {
        res.status(400).json({
          error: 'Unable to parse spreadsheet. Ensure the file is a valid, uncorrupted XLSX or CSV file.',
        });
        return;
      }

      const sheetName = workbook.SheetNames[0];
      if (!sheetName) {
        res.status(400).json({ error: 'Spreadsheet contains no sheets.' });
        return;
      }

      const sheet = workbook.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      if (matrix.length < 2) {
        res.status(400).json({
          error: 'Spreadsheet must include a header row and at least one student data row.',
        });
        return;
      }

      const headers = (matrix[0] as unknown[]).map((h) => String(h ?? '').trim()).filter(Boolean);
      const rawRows: Array<Record<string, unknown>> = [];
      for (let r = 1; r < matrix.length; r++) {
        const rowArr = matrix[r] as unknown[];
        const isEmpty = rowArr.every((cell) => String(cell ?? '').trim() === '');
        if (isEmpty) continue;
        const obj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          obj[h] = rowArr[idx] ?? '';
        });
        rawRows.push(obj);
      }

      if (rawRows.length === 0) {
        res.status(400).json({ error: 'No non-empty student rows found in the uploaded file.' });
        return;
      }

      if (rawRows.length > 2000) {
        res.status(400).json({ error: 'Import file exceeds the Phase 1 limit of 2,000 rows per job.' });
        return;
      }

      const catalog = await buildReferenceCatalog(req, { targetBatchId, targetSectionId });
      const { mapping, unmatchedHeaders } = autoMapColumns(headers, catalog.customFields);
      const preview = validateImportRows(rawRows, mapping, conflictPolicy, catalog);

      const fileType = file.originalname.toLowerCase().endsWith('.csv') ? 'CSV' : 'XLSX';
      const status =
        preview.newCount + preview.updatedCount === 0 && preview.invalidCount > 0
          ? 'VALIDATION_FAILED'
          : 'PREVIEW_READY';

      const [job] = await db
        .insert(importJobs)
        .values({
          uploadedBy: req.authUser!.userId,
          targetDepartmentId: catalog.defaultDepartmentId ?? null,
          targetBatchId,
          targetSectionId,
          fileName: file.originalname,
          fileType,
          fileSizeBytes: file.size,
          status,
          conflictPolicy,
          detectedHeadersJson: headers,
          columnMappingJson: mapping,
          rawRowsJson: rawRows,
          previewSummaryJson: {
            unmatchedHeaders,
            rows: preview.rows,
          },
          totalRows: preview.totalRows,
          newCount: preview.newCount,
          existingCount: preview.existingCount,
          updatedCount: preview.updatedCount,
          skippedCount: preview.skippedCount,
          invalidCount: preview.invalidCount,
        })
        .returning();

      if (preview.errors.length > 0) {
        await db.insert(importJobErrors).values(
          preview.errors.slice(0, 500).map((e) => ({
            importJobId: job.id,
            rowNumber: e.rowNumber,
            fieldName: e.fieldName,
            errorCode: e.errorCode,
            errorMessage: e.errorMessage,
          }))
        );
      }

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'STUDENT_IMPORT_UPLOADED',
        entityType: 'IMPORT_JOB',
        entityId: job.id,
        newValues: {
          fileName: job.fileName,
          totalRows: preview.totalRows,
          newCount: preview.newCount,
          invalidCount: preview.invalidCount,
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        jobId: job.id,
        status: job.status,
        fileName: job.fileName,
        fileType: job.fileType,
        conflictPolicy,
        detectedHeaders: headers,
        columnMapping: mapping,
        unmatchedHeaders,
        customFields: catalog.customFields,
        preview,
      });
    } catch (error) {
      console.error('Upload import error:', error);
      res.status(500).json({ error: 'Failed to process uploaded spreadsheet.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Step 2: Update Column Mapping & Conflict Policy -> Re-validate
// ---------------------------------------------------------------------------

router.post(
  '/students/:jobId/mapping',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR'),
  async (req: AuthRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
      if (!job) {
        res.status(404).json({ error: 'Import job not found.' });
        return;
      }
      if (!hasAnyRole(req.authUser!.roles, ['ADMIN']) && job.uploadedBy !== req.authUser!.userId) {
        res.status(403).json({ error: 'Access denied for this import job.' });
        return;
      }
      if (['COMPLETED', 'CANCELLED', 'ROLLED_BACK'].includes(job.status)) {
        res.status(400).json({ error: `Cannot modify mapping for a ${job.status} import job.` });
        return;
      }

      const columnMapping = (req.body?.columnMapping ?? job.columnMappingJson ?? {}) as Record<
        string,
        string
      >;
      const conflictPolicy: ConflictPolicy =
        String(req.body?.conflictPolicy || job.conflictPolicy) === 'UPDATE' ? 'UPDATE' : 'SKIP';
      const targetBatchId =
        req.body?.targetBatchId !== undefined
          ? req.body.targetBatchId || null
          : job.targetBatchId;
      const targetSectionId =
        req.body?.targetSectionId !== undefined
          ? req.body.targetSectionId || null
          : job.targetSectionId;

      const rawRows = (job.rawRowsJson as Array<Record<string, unknown>>) ?? [];
      const headers = (job.detectedHeadersJson as string[]) ?? [];
      const unmatchedHeaders = headers.filter(
        (h) => !columnMapping[h] || columnMapping[h] === '__ignore__'
      );

      const catalog = await buildReferenceCatalog(req, { targetBatchId, targetSectionId });
      const preview = validateImportRows(rawRows, columnMapping, conflictPolicy, catalog);

      const status =
        preview.newCount + preview.updatedCount === 0 && preview.invalidCount > 0
          ? 'VALIDATION_FAILED'
          : 'PREVIEW_READY';

      await db.transaction(async (tx) => {
        await tx
          .update(importJobs)
          .set({
            status,
            conflictPolicy,
            targetBatchId,
            targetSectionId,
            columnMappingJson: columnMapping,
            previewSummaryJson: { unmatchedHeaders, rows: preview.rows },
            totalRows: preview.totalRows,
            newCount: preview.newCount,
            existingCount: preview.existingCount,
            updatedCount: preview.updatedCount,
            skippedCount: preview.skippedCount,
            invalidCount: preview.invalidCount,
          })
          .where(eq(importJobs.id, jobId));

        await tx.delete(importJobErrors).where(eq(importJobErrors.importJobId, jobId));
        if (preview.errors.length > 0) {
          await tx.insert(importJobErrors).values(
            preview.errors.slice(0, 500).map((e) => ({
              importJobId: jobId,
              rowNumber: e.rowNumber,
              fieldName: e.fieldName,
              errorCode: e.errorCode,
              errorMessage: e.errorMessage,
            }))
          );
        }
      });

      res.json({
        jobId,
        status,
        conflictPolicy,
        detectedHeaders: headers,
        columnMapping,
        unmatchedHeaders,
        customFields: catalog.customFields,
        preview,
      });
    } catch (error) {
      console.error('Update mapping error:', error);
      res.status(500).json({ error: 'Failed to update column mapping.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Step 3: Fetch Import Preview
// ---------------------------------------------------------------------------

router.get(
  '/students/:jobId/preview',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR', 'HOD'),
  async (req: AuthRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
      if (!job) {
        res.status(404).json({ error: 'Import job not found.' });
        return;
      }
      if (
        !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD']) &&
        job.uploadedBy !== req.authUser!.userId
      ) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const errors = await db
        .select()
        .from(importJobErrors)
        .where(eq(importJobErrors.importJobId, jobId))
        .orderBy(asc(importJobErrors.rowNumber));

      res.json({
        job: {
          id: job.id,
          fileName: job.fileName,
          fileType: job.fileType,
          status: job.status,
          conflictPolicy: job.conflictPolicy,
          totalRows: job.totalRows,
          newCount: job.newCount,
          existingCount: job.existingCount,
          updatedCount: job.updatedCount,
          skippedCount: job.skippedCount,
          invalidCount: job.invalidCount,
          detectedHeaders: job.detectedHeadersJson,
          columnMapping: job.columnMappingJson,
          previewSummary: job.previewSummaryJson,
          createdAt: job.createdAt,
          completedAt: job.completedAt,
        },
        errors,
      });
    } catch (error) {
      console.error('Get preview error:', error);
      res.status(500).json({ error: 'Failed to load import preview.' });
    }
  }
);

// ---------------------------------------------------------------------------
// Step 4: Confirm & Transactionally Commit Import
// ---------------------------------------------------------------------------

router.post(
  '/students/:jobId/confirm',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR'),
  async (req: AuthRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
      if (!job) {
        res.status(404).json({ error: 'Import job not found.' });
        return;
      }
      if (!hasAnyRole(req.authUser!.roles, ['ADMIN']) && job.uploadedBy !== req.authUser!.userId) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      if (job.status !== 'PREVIEW_READY') {
        res.status(400).json({
          error: `Import job cannot be confirmed from status ${job.status}. Resolve validation issues first.`,
        });
        return;
      }

      // Re-validate fresh against current DB state right before committing
      const rawRows = (job.rawRowsJson as Array<Record<string, unknown>>) ?? [];
      const columnMapping = (job.columnMappingJson as Record<string, string>) ?? {};
      const conflictPolicy: ConflictPolicy = job.conflictPolicy === 'UPDATE' ? 'UPDATE' : 'SKIP';
      const catalog = await buildReferenceCatalog(req, {
        targetBatchId: job.targetBatchId,
        targetSectionId: job.targetSectionId,
      });
      const freshPreview = validateImportRows(rawRows, columnMapping, conflictPolicy, catalog);

      if (freshPreview.newCount === 0 && freshPreview.updatedCount === 0) {
        res.status(400).json({
          error: 'There are no valid new or updatable student rows to commit.',
        });
        return;
      }

      const [studentRole] = await db.select().from(roles).where(eq(roles.roleName, 'STUDENT'));
      const isDev = process.env.NODE_ENV !== 'production';
      const createdStudentIds: string[] = [];
      const devVerificationList: Array<{ registerNumber: string; email: string; token: string }> = [];

      let committedNew = 0;
      let committedUpdated = 0;

      await db.transaction(async (tx) => {
        await tx
          .update(importJobs)
          .set({ status: 'CONFIRMED', confirmedAt: new Date() })
          .where(eq(importJobs.id, jobId));

        for (const row of freshPreview.rows) {
          if (row.action === 'CREATE') {
            const plainToken = generateOpaqueToken(16);
            const [newUser] = await tx
              .insert(users)
              .values({
                email: row.institutionalEmail,
                passwordHash: null,
                emailVerified: false,
                accountStatus: 'PENDING_VERIFICATION',
              })
              .returning();

            if (studentRole) {
              await tx.insert(userRoles).values({
                userId: newUser.id,
                roleId: studentRole.id,
                assignedBy: req.authUser!.userId,
              });
            }

            await tx.insert(verificationTokens).values({
              userId: newUser.id,
              tokenType: 'EMAIL_VERIFICATION',
              tokenHash: sha256Hex(plainToken),
              devPlainToken: isDev ? plainToken : null,
              expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            });

            const [newStudent] = await tx
              .insert(students)
              .values({
                userId: newUser.id,
                registerNumber: row.registerNumber,
                universityStudentId: row.universityStudentId || null,
                fullName: row.fullName,
                institutionalEmail: row.institutionalEmail,
                personalEmail: row.personalEmail || null,
                phoneNumber: row.phoneNumber || null,
                alternatePhone: row.alternatePhone || null,
                dateOfBirth: row.dateOfBirth || null,
                gender: row.gender || null,
                departmentId: row.departmentId!,
                programmeId: row.programmeId!,
                batchId: row.batchId!,
                sectionId: row.sectionId!,
                currentSemester: row.currentSemester,
                admissionYear: row.admissionYear,
                enrollmentStatus: 'ACTIVE',
              })
              .returning();

            createdStudentIds.push(newStudent.id);
            committedNew += 1;
            if (isDev) {
              devVerificationList.push({
                registerNumber: row.registerNumber,
                email: row.institutionalEmail,
                token: plainToken,
              });
            }

            for (const [fieldId, val] of Object.entries(row.customValues)) {
              await tx
                .insert(studentCustomFieldValues)
                .values({
                  studentId: newStudent.id,
                  fieldId,
                  valueText: val,
                  updatedBy: req.authUser!.userId,
                })
                .onConflictDoUpdate({
                  target: [studentCustomFieldValues.studentId, studentCustomFieldValues.fieldId],
                  set: { valueText: val, updatedBy: req.authUser!.userId, updatedAt: new Date() },
                });
            }
          } else if (row.action === 'UPDATE') {
            const [existingStu] = await tx
              .select()
              .from(students)
              .where(eq(students.registerNumber, row.registerNumber));
            if (existingStu) {
              await tx
                .update(students)
                .set({
                  fullName: row.fullName,
                  personalEmail: row.personalEmail ?? existingStu.personalEmail,
                  phoneNumber: row.phoneNumber ?? existingStu.phoneNumber,
                  alternatePhone: row.alternatePhone ?? existingStu.alternatePhone,
                  dateOfBirth: row.dateOfBirth ?? existingStu.dateOfBirth,
                  gender: row.gender ?? existingStu.gender,
                  universityStudentId: row.universityStudentId ?? existingStu.universityStudentId,
                  updatedAt: new Date(),
                })
                .where(eq(students.id, existingStu.id));

              for (const [fieldId, val] of Object.entries(row.customValues)) {
                await tx
                  .insert(studentCustomFieldValues)
                  .values({
                    studentId: existingStu.id,
                    fieldId,
                    valueText: val,
                    updatedBy: req.authUser!.userId,
                  })
                  .onConflictDoUpdate({
                    target: [studentCustomFieldValues.studentId, studentCustomFieldValues.fieldId],
                    set: { valueText: val, updatedBy: req.authUser!.userId, updatedAt: new Date() },
                  });
              }
              committedUpdated += 1;
            }
          }
        }

        await tx
          .update(importJobs)
          .set({
            status: 'COMPLETED',
            newCount: committedNew,
            updatedCount: committedUpdated,
            skippedCount: freshPreview.skippedCount,
            invalidCount: freshPreview.invalidCount,
            createdStudentIdsJson: createdStudentIds,
            completedAt: new Date(),
          })
          .where(eq(importJobs.id, jobId));
      });

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'STUDENT_IMPORT_COMPLETED',
        entityType: 'IMPORT_JOB',
        entityId: jobId,
        newValues: {
          fileName: job.fileName,
          created: committedNew,
          updated: committedUpdated,
          skipped: freshPreview.skippedCount,
          rejected: freshPreview.invalidCount,
        },
        ipAddress: getClientIp(req),
      });

      res.json({
        jobId,
        status: 'COMPLETED',
        summary: {
          totalRows: freshPreview.totalRows,
          created: committedNew,
          updated: committedUpdated,
          skipped: freshPreview.skippedCount,
          rejected: freshPreview.invalidCount,
        },
        ...(isDev ? { devVerificationTokens: devVerificationList } : {}),
      });
    } catch (error) {
      console.error('Confirm import error:', error);
      res.status(500).json({
        error: 'Transactional import commit failed. No partial student records were written.',
      });
    }
  }
);

router.post(
  '/students/:jobId/cancel',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR'),
  async (req: AuthRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
      if (!job) {
        res.status(404).json({ error: 'Import job not found.' });
        return;
      }
      if (['COMPLETED', 'ROLLED_BACK'].includes(job.status)) {
        res.status(400).json({ error: 'Completed imports cannot be cancelled; use controlled rollback if eligible.' });
        return;
      }

      await db.update(importJobs).set({ status: 'CANCELLED' }).where(eq(importJobs.id, jobId));
      res.json({ message: 'Import job cancelled.', status: 'CANCELLED' });
    } catch (error) {
      console.error('Cancel import error:', error);
      res.status(500).json({ error: 'Failed to cancel import job.' });
    }
  }
);

// Controlled, non-destructive audited rollback
router.post(
  '/students/:jobId/rollback',
  requireAuth,
  requireRoles('ADMIN', 'HOD'),
  async (req: AuthRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const reason = String(req.body?.reason || '').trim() || 'Administrative import reversal';
      const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
      if (!job || job.status !== 'COMPLETED') {
        res.status(400).json({ error: 'Only COMPLETED import jobs are eligible for controlled rollback.' });
        return;
      }

      const createdIds = (job.createdStudentIdsJson as string[] | null) ?? [];
      if (createdIds.length === 0) {
        res.status(400).json({ error: 'This import created no new student records to reverse.' });
        return;
      }

      const importedStudents = await db
        .select({
          studentId: students.id,
          userId: students.userId,
          emailVerified: users.emailVerified,
          accountStatus: users.accountStatus,
        })
        .from(students)
        .leftJoin(users, eq(students.userId, users.id))
        .where(inArray(students.id, createdIds));

      // Guard: refuse destructive rollback if any imported student has already verified/activated their account
      const alreadyActive = importedStudents.filter(
        (s) => s.emailVerified || s.accountStatus === 'ACTIVE'
      );
      if (alreadyActive.length > 0) {
        res.status(409).json({
          error: `Rollback blocked: ${alreadyActive.length} student(s) from this import have already verified or activated their accounts. Non-destructive policy prevents deleting dependent active identities.`,
        });
        return;
      }

      const userIdsToDelete = importedStudents
        .map((s) => s.userId)
        .filter((id): id is string => Boolean(id));

      await db.transaction(async (tx) => {
        await tx.delete(students).where(inArray(students.id, createdIds));
        if (userIdsToDelete.length > 0) {
          await tx.delete(users).where(inArray(users.id, userIdsToDelete));
        }
        await tx.update(importJobs).set({ status: 'ROLLED_BACK' }).where(eq(importJobs.id, jobId));
      });

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'STUDENT_IMPORT_ROLLED_BACK',
        entityType: 'IMPORT_JOB',
        entityId: jobId,
        oldValues: { createdStudentCount: createdIds.length },
        reason,
        ipAddress: getClientIp(req),
      });

      res.json({
        message: `Rolled back ${createdIds.length} unverified student record(s).`,
        status: 'ROLLED_BACK',
      });
    } catch (error) {
      console.error('Rollback import error:', error);
      res.status(500).json({ error: 'Controlled rollback failed.' });
    }
  }
);

router.get(
  '/history',
  requireAuth,
  requireRoles('ADMIN', 'HOD', 'MENTOR'),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select({
          id: importJobs.id,
          uploadedBy: importJobs.uploadedBy,
          uploaderEmail: users.email,
          fileName: importJobs.fileName,
          fileType: importJobs.fileType,
          fileSizeBytes: importJobs.fileSizeBytes,
          status: importJobs.status,
          conflictPolicy: importJobs.conflictPolicy,
          totalRows: importJobs.totalRows,
          newCount: importJobs.newCount,
          existingCount: importJobs.existingCount,
          updatedCount: importJobs.updatedCount,
          skippedCount: importJobs.skippedCount,
          invalidCount: importJobs.invalidCount,
          createdAt: importJobs.createdAt,
          completedAt: importJobs.completedAt,
        })
        .from(importJobs)
        .innerJoin(users, eq(importJobs.uploadedBy, users.id))
        .orderBy(desc(importJobs.createdAt))
        .limit(50);

      const filtered = hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD'])
        ? rows
        : rows.filter((r) => r.uploadedBy === req.authUser!.userId);

      res.json({ items: filtered });
    } catch (error) {
      console.error('Import history error:', error);
      res.status(500).json({ error: 'Failed to load import history.' });
    }
  }
);

router.get(
  '/:jobId/errors',
  requireAuth,
  requireRoles('ADMIN', 'HOD', 'MENTOR'),
  async (req: AuthRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
      if (!job) {
        res.status(404).json({ error: 'Import job not found.' });
        return;
      }
      if (
        !hasAnyRole(req.authUser!.roles, ['ADMIN', 'HOD']) &&
        job.uploadedBy !== req.authUser!.userId
      ) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const errors = await db
        .select()
        .from(importJobErrors)
        .where(eq(importJobErrors.importJobId, jobId))
        .orderBy(asc(importJobErrors.rowNumber));

      res.json({ jobId, fileName: job.fileName, errors });
    } catch (error) {
      console.error('Get import errors error:', error);
      res.status(500).json({ error: 'Failed to load import error report.' });
    }
  }
);

export default router;
