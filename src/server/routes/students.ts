import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  batches,
  departments,
  programmes,
  roles,
  sections,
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
  canEditProtectedStudentIdentity,
  canMutateStudentRecord,
  canReadStudentRecord,
  hasAnyRole,
} from '../../utils/rbac.ts';
import { sanitizeSpreadsheetCell } from '../../utils/academicEngine.ts';
import {
  isValidEmail,
  isValidPhone,
  isValidRegisterNumber,
  normalizeRegisterNumber,
  proposeInstitutionalEmail,
  validateCustomFieldValue,
  type CustomFieldDefinitionLite,
} from '../../utils/importEngine.ts';

const router = Router();

async function fetchEnrichedStudents(req: AuthRequest) {
  const ctx = req.authUser!;

  const rows = await db
    .select({
      id: students.id,
      userId: students.userId,
      registerNumber: students.registerNumber,
      universityStudentId: students.universityStudentId,
      fullName: students.fullName,
      institutionalEmail: students.institutionalEmail,
      personalEmail: students.personalEmail,
      phoneNumber: students.phoneNumber,
      alternatePhone: students.alternatePhone,
      dateOfBirth: students.dateOfBirth,
      gender: students.gender,
      departmentId: students.departmentId,
      departmentCode: departments.departmentCode,
      departmentName: departments.departmentName,
      programmeId: students.programmeId,
      programmeCode: programmes.programmeCode,
      programmeName: programmes.programmeName,
      batchId: students.batchId,
      batchName: batches.batchName,
      sectionId: students.sectionId,
      sectionName: sections.sectionName,
      currentSemester: students.currentSemester,
      admissionYear: students.admissionYear,
      enrollmentStatus: students.enrollmentStatus,
      profilePhotoUrl: students.profilePhotoUrl,
      createdAt: students.createdAt,
      updatedAt: students.updatedAt,
      accountStatus: users.accountStatus,
      emailVerified: users.emailVerified,
      lastLoginAt: users.lastLoginAt,
    })
    .from(students)
    .innerJoin(departments, eq(students.departmentId, departments.id))
    .innerJoin(programmes, eq(students.programmeId, programmes.id))
    .innerJoin(batches, eq(students.batchId, batches.id))
    .innerJoin(sections, eq(students.sectionId, sections.id))
    .leftJoin(users, eq(students.userId, users.id));

  // Enforce strict role and class-level scope
  return rows.filter((r) =>
    canReadStudentRecord(ctx, {
      id: r.id,
      userId: r.userId,
      departmentId: r.departmentId,
      batchId: r.batchId,
      sectionId: r.sectionId,
    })
  );
}

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const batchId = String(req.query.batchId || '').trim();
    const sectionId = String(req.query.sectionId || '').trim();
    const semester = String(req.query.semester || '').trim();
    const accountStatus = String(req.query.accountStatus || '').trim();
    const sortBy = String(req.query.sortBy || 'registerNumber');
    const sortDir = String(req.query.sortDir || 'asc') === 'desc' ? 'desc' : 'asc';
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(req.query.pageSize || '20'), 10) || 20));

    let list = await fetchEnrichedStudents(req);

    if (search) {
      list = list.filter(
        (s) =>
          s.registerNumber.toLowerCase().includes(search) ||
          s.fullName.toLowerCase().includes(search) ||
          s.institutionalEmail.toLowerCase().includes(search)
      );
    }
    if (batchId) list = list.filter((s) => s.batchId === batchId);
    if (sectionId) list = list.filter((s) => s.sectionId === sectionId);
    if (semester) list = list.filter((s) => String(s.currentSemester) === semester);
    if (accountStatus) list = list.filter((s) => (s.accountStatus || 'PENDING_VERIFICATION') === accountStatus);

    list.sort((a, b) => {
      const av = String((a as Record<string, unknown>)[sortBy] ?? '').toLowerCase();
      const bv = String((b as Record<string, unknown>)[sortBy] ?? '').toLowerCase();
      const cmp = av.localeCompare(bv, undefined, { numeric: true });
      return sortDir === 'desc' ? -cmp : cmp;
    });

    const total = list.length;
    const start = (page - 1) * pageSize;
    const items = list.slice(start, start + pageSize);

    res.json({
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    console.error('List students error:', error);
    res.status(500).json({ error: 'Failed to load student directory.' });
  }
});

router.get('/search', requireAuth, async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const list = await fetchEnrichedStudents(req);
    const filtered = q
      ? list.filter(
          (s) =>
            s.registerNumber.toLowerCase().includes(q) ||
            s.fullName.toLowerCase().includes(q) ||
            s.institutionalEmail.toLowerCase().includes(q)
        )
      : list;
    res.json({ items: filtered.slice(0, 25) });
  } catch (error) {
    console.error('Search students error:', error);
    res.status(500).json({ error: 'Student search failed.' });
  }
});

router.get(
  '/export',
  requireAuth,
  requireRoles('ADMIN', 'HOD', 'MENTOR', 'FACULTY'),
  async (req: AuthRequest, res) => {
    try {
      const list = await fetchEnrichedStudents(req);
      const headers = [
        'Register Number',
        'Student Name',
        'Student ID',
        'Institutional Email',
        'Personal Email',
        'Phone Number',
        'Department',
        'Programme',
        'Batch',
        'Semester',
        'Section',
        'Account Status',
      ];
      const csvEscape = (v: unknown) => {
        const str = sanitizeSpreadsheetCell(v == null ? '' : String(v));
        return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      };
      const lines = [
        headers.join(','),
        ...list.map((s) =>
          [
            s.registerNumber,
            s.fullName,
            s.universityStudentId || '',
            s.institutionalEmail,
            s.personalEmail || '',
            s.phoneNumber || '',
            s.departmentCode,
            s.programmeCode,
            s.batchName,
            s.currentSemester,
            s.sectionName,
            s.accountStatus || 'PENDING_VERIFICATION',
          ]
            .map(csvEscape)
            .join(',')
        ),
      ];

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'STUDENTS_EXPORTED',
        entityType: 'STUDENT',
        newValues: { count: list.length },
        ipAddress: getClientIp(req),
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="studsrm-students-export.csv"');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(lines.join('\n'));
    } catch (error) {
      console.error('Export students error:', error);
      res.status(500).json({ error: 'Failed to export student records.' });
    }
  }
);

router.get('/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const list = await fetchEnrichedStudents(req);
    const target = list.find((s) => s.id === id);

    if (!target) {
      // Distinguish between not found and forbidden (IDOR prevention)
      const [exists] = await db.select({ id: students.id }).from(students).where(eq(students.id, id));
      if (exists) {
        res.status(403).json({ error: 'Access denied. You are not authorized to view this student record.' });
        return;
      }
      res.status(404).json({ error: 'Student record not found.' });
      return;
    }

    const fieldDefs = await db
      .select()
      .from(studentCustomFields)
      .where(eq(studentCustomFields.isActive, true))
      .orderBy(asc(studentCustomFields.fieldName));

    const fieldValues = await db
      .select()
      .from(studentCustomFieldValues)
      .where(eq(studentCustomFieldValues.studentId, target.id));

    const valueMap = new Map(fieldValues.map((v) => [v.fieldId, v.valueText ?? '']));

    const customFields = fieldDefs
      .filter((f) => {
        if (hasAnyRole(req.authUser!.roles, ['STUDENT']) && f.visibility === 'ADMIN_ONLY') {
          return false;
        }
        if (hasAnyRole(req.authUser!.roles, ['STUDENT']) && f.visibility === 'MENTOR_AND_ABOVE') {
          return false;
        }
        return true;
      })
      .map((f) => ({
        fieldId: f.id,
        fieldName: f.fieldName,
        internalKey: f.internalKey,
        fieldType: f.fieldType,
        description: f.description,
        isRequired: f.isRequired,
        dropdownOptions: (f.dropdownOptionsJson as string[] | null) ?? [],
        value: valueMap.get(f.id) ?? f.defaultValue ?? '',
      }));

    const history = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, 'STUDENT'), eq(auditLogs.entityId, target.id)))
      .orderBy(desc(auditLogs.createdAt))
      .limit(20);

    res.json({
      student: target,
      customFields,
      history,
      permissions: {
        canEditProfile:
          canMutateStudentRecord(req.authUser!, target) ||
          (hasAnyRole(req.authUser!.roles, ['STUDENT']) && target.userId === req.authUser!.userId),
        canEditAcademicFields: canMutateStudentRecord(req.authUser!, target),
        canEditProtectedIdentity: canEditProtectedStudentIdentity(req.authUser!.roles),
        canChangeStatus: hasAnyRole(req.authUser!.roles, ['ADMIN']),
        canSubmitChangeRequest:
          hasAnyRole(req.authUser!.roles, ['MENTOR']) && canMutateStudentRecord(req.authUser!, target),
      },
      futureModules: [
        { key: 'attendance', title: 'QR Attendance', phase: 'Phase 2', description: 'Dynamic QR classroom attendance logs and percentage tracking.' },
        { key: 'internal_marks', title: 'Internal Marks', phase: 'Phase 3', description: 'Cycle tests, lab assessments, and continuous internal evaluation.' },
        { key: 'semester_results', title: 'Semester Results & CGPA', phase: 'Phase 3', description: 'Official semester grades, SGPA, and cumulative CGPA progression.' },
        { key: 'od_history', title: 'On-Duty (OD) History', phase: 'Phase 4', description: 'Student OD requests with Mentor and HOD approval workflow.' },
        { key: 'internships', title: 'Internships', phase: 'Phase 5', description: 'Verified industry internships, durations, and offer records.' },
        { key: 'certifications', title: 'Certifications', phase: 'Phase 5', description: 'Technical certifications and departmental skill credentials.' },
      ],
    });
  } catch (error) {
    console.error('Get student detail error:', error);
    res.status(500).json({ error: 'Failed to load student profile.' });
  }
});

const createStudentSchema = z.object({
  registerNumber: z.string().min(6, 'Register number is required.'),
  fullName: z.string().trim().min(2, 'Full name is required.'),
  universityStudentId: z.string().trim().optional(),
  institutionalEmail: z.string().trim().optional(),
  personalEmail: z.string().trim().optional(),
  phoneNumber: z.string().trim().optional(),
  alternatePhone: z.string().trim().optional(),
  dateOfBirth: z.string().trim().optional(),
  gender: z.string().trim().optional(),
  departmentId: z.string().uuid('Department is required.'),
  programmeId: z.string().uuid('Programme is required.'),
  batchId: z.string().uuid('Batch is required.'),
  sectionId: z.string().uuid('Section is required.'),
  currentSemester: z.coerce.number().int().min(1).max(12),
  admissionYear: z.coerce.number().int().min(2000).max(2100),
  customFields: z.record(z.string(), z.string()).optional(),
});

router.post(
  '/',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = createStudentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Validation failed.' });
        return;
      }

      const data = parsed.data;
      const regNo = normalizeRegisterNumber(data.registerNumber);
      if (!isValidRegisterNumber(regNo)) {
        res.status(400).json({
          error: 'Invalid register number format. Expected institutional format such as RA2411003050218.',
        });
        return;
      }

      // Mentor class scope guard
      if (!hasAnyRole(req.authUser!.roles, ['ADMIN'])) {
        const allowed = req.authUser!.mentorAssignedSections ?? [];
        const ok = allowed.some((a) => a.batchId === data.batchId && a.sectionId === data.sectionId);
        if (!ok) {
          res.status(403).json({
            error: 'Mentors can only add students to their assigned batch and section.',
          });
          return;
        }
      }

      const instEmail = (data.institutionalEmail?.trim() || proposeInstitutionalEmail(regNo)).toLowerCase();
      if (!isValidEmail(instEmail)) {
        res.status(400).json({ error: 'Invalid institutional email address.' });
        return;
      }
      if (data.personalEmail && !isValidEmail(data.personalEmail)) {
        res.status(400).json({ error: 'Invalid personal email address.' });
        return;
      }
      if (data.phoneNumber && !isValidPhone(data.phoneNumber)) {
        res.status(400).json({ error: 'Invalid phone number. Expected 10-15 digits.' });
        return;
      }

      const [dupReg] = await db
        .select({ id: students.id })
        .from(students)
        .where(eq(students.registerNumber, regNo));
      if (dupReg) {
        res.status(409).json({ error: `A student with register number ${regNo} already exists.` });
        return;
      }

      const [dupEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, instEmail));
      if (dupEmail) {
        res.status(409).json({ error: `Institutional email ${instEmail} is already assigned to another account.` });
        return;
      }

      // Validate custom fields if provided
      const activeFields = await db
        .select()
        .from(studentCustomFields)
        .where(eq(studentCustomFields.isActive, true));

      const cfInput = data.customFields ?? {};
      for (const cf of activeFields) {
        const err = validateCustomFieldValue(
          {
            id: cf.id,
            fieldName: cf.fieldName,
            internalKey: cf.internalKey,
            fieldType: cf.fieldType as CustomFieldDefinitionLite['fieldType'],
            isRequired: cf.isRequired,
            dropdownOptions: (cf.dropdownOptionsJson as string[] | null) ?? [],
            isActive: cf.isActive,
          },
          cfInput[cf.id]
        );
        if (err) {
          res.status(400).json({ error: err });
          return;
        }
      }

      const [studentRole] = await db.select().from(roles).where(eq(roles.roleName, 'STUDENT'));
      const plainVerifyToken = generateOpaqueToken(16);
      const isDev = process.env.NODE_ENV !== 'production';

      const created = await db.transaction(async (tx) => {
        const [newUser] = await tx
          .insert(users)
          .values({
            email: instEmail,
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
          tokenHash: sha256Hex(plainVerifyToken),
          devPlainToken: isDev ? plainVerifyToken : null,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        });

        const [newStudent] = await tx
          .insert(students)
          .values({
            userId: newUser.id,
            registerNumber: regNo,
            universityStudentId: data.universityStudentId || null,
            fullName: data.fullName,
            institutionalEmail: instEmail,
            personalEmail: data.personalEmail || null,
            phoneNumber: data.phoneNumber || null,
            alternatePhone: data.alternatePhone || null,
            dateOfBirth: data.dateOfBirth || null,
            gender: data.gender || null,
            departmentId: data.departmentId,
            programmeId: data.programmeId,
            batchId: data.batchId,
            sectionId: data.sectionId,
            currentSemester: data.currentSemester,
            admissionYear: data.admissionYear,
            enrollmentStatus: 'ACTIVE',
          })
          .returning();

        for (const [fieldId, val] of Object.entries(cfInput)) {
          if (val !== undefined && val !== '') {
            await tx.insert(studentCustomFieldValues).values({
              studentId: newStudent.id,
              fieldId,
              valueText: val,
              updatedBy: req.authUser!.userId,
            });
          }
        }

        return newStudent;
      });

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'STUDENT_CREATED',
        entityType: 'STUDENT',
        entityId: created.id,
        newValues: {
          registerNumber: created.registerNumber,
          fullName: created.fullName,
          institutionalEmail: created.institutionalEmail,
          accountStatus: 'PENDING_VERIFICATION',
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        student: created,
        accountStatus: 'PENDING_VERIFICATION',
        ...(isDev ? { devVerificationToken: plainVerifyToken } : {}),
      });
    } catch (error) {
      console.error('Create student error:', error);
      res.status(500).json({ error: 'Failed to create student record.' });
    }
  }
);

router.put('/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const [existing] = await db.select().from(students).where(eq(students.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const ctx = req.authUser!;
    const isAdmin = hasAnyRole(ctx.roles, ['ADMIN']);
    const isAuthorizedMentor = canMutateStudentRecord(ctx, existing);
    const isSelfStudent =
      hasAnyRole(ctx.roles, ['STUDENT']) && existing.userId === ctx.userId;

    if (!isAdmin && !isAuthorizedMentor && !isSelfStudent) {
      res.status(403).json({ error: 'You are not authorized to edit this student record.' });
      return;
    }

    const body = req.body ?? {};
    const updates: Partial<typeof students.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (isSelfStudent && !isAdmin && !isAuthorizedMentor) {
      // Students may ONLY update permitted contact information
      if (
        body.registerNumber !== undefined ||
        body.batchId !== undefined ||
        body.sectionId !== undefined ||
        body.institutionalEmail !== undefined ||
        body.fullName !== undefined
      ) {
        res.status(403).json({
          error: 'Students can only update personal contact information. Protected academic fields require department approval.',
        });
        return;
      }
      if (body.personalEmail !== undefined) {
        if (body.personalEmail && !isValidEmail(String(body.personalEmail))) {
          res.status(400).json({ error: 'Invalid personal email format.' });
          return;
        }
        updates.personalEmail = body.personalEmail ? String(body.personalEmail).trim() : null;
      }
      if (body.phoneNumber !== undefined) {
        if (body.phoneNumber && !isValidPhone(String(body.phoneNumber))) {
          res.status(400).json({ error: 'Invalid phone number format.' });
          return;
        }
        updates.phoneNumber = body.phoneNumber ? String(body.phoneNumber).trim() : null;
      }
      if (body.alternatePhone !== undefined) {
        if (body.alternatePhone && !isValidPhone(String(body.alternatePhone))) {
          res.status(400).json({ error: 'Invalid alternate phone number format.' });
          return;
        }
        updates.alternatePhone = body.alternatePhone ? String(body.alternatePhone).trim() : null;
      }
    } else {
      // Mentor or Admin
      if (!isAdmin) {
        // Mentors cannot modify protected identifiers
        if (
          (body.registerNumber &&
            normalizeRegisterNumber(String(body.registerNumber)) !== existing.registerNumber) ||
          (body.institutionalEmail &&
            String(body.institutionalEmail).toLowerCase() !== existing.institutionalEmail.toLowerCase())
        ) {
          res.status(403).json({
            error: 'Mentors cannot change protected student identifiers (Register Number or Institutional Email). Submit a change request for HOD/Admin approval.',
          });
          return;
        }
      } else {
        if (body.registerNumber) {
          const nextReg = normalizeRegisterNumber(String(body.registerNumber));
          if (!isValidRegisterNumber(nextReg)) {
            res.status(400).json({ error: 'Invalid register number format.' });
            return;
          }
          updates.registerNumber = nextReg;
        }
        if (body.batchId) updates.batchId = String(body.batchId);
        if (body.sectionId) updates.sectionId = String(body.sectionId);
        if (body.programmeId) updates.programmeId = String(body.programmeId);
        if (body.departmentId) updates.departmentId = String(body.departmentId);
        if (body.currentSemester) updates.currentSemester = Number(body.currentSemester);
      }

      if (body.fullName !== undefined) updates.fullName = String(body.fullName).trim();
      if (body.universityStudentId !== undefined)
        updates.universityStudentId = body.universityStudentId ? String(body.universityStudentId).trim() : null;
      if (body.personalEmail !== undefined) {
        if (body.personalEmail && !isValidEmail(String(body.personalEmail))) {
          res.status(400).json({ error: 'Invalid personal email format.' });
          return;
        }
        updates.personalEmail = body.personalEmail ? String(body.personalEmail).trim() : null;
      }
      if (body.phoneNumber !== undefined) {
        if (body.phoneNumber && !isValidPhone(String(body.phoneNumber))) {
          res.status(400).json({ error: 'Invalid phone number format.' });
          return;
        }
        updates.phoneNumber = body.phoneNumber ? String(body.phoneNumber).trim() : null;
      }
      if (body.alternatePhone !== undefined) {
        updates.alternatePhone = body.alternatePhone ? String(body.alternatePhone).trim() : null;
      }
      if (body.dateOfBirth !== undefined) {
        updates.dateOfBirth = body.dateOfBirth ? String(body.dateOfBirth).trim() : null;
      }
      if (body.gender !== undefined) {
        updates.gender = body.gender ? String(body.gender).trim() : null;
      }
    }

    const [updated] = await db
      .update(students)
      .set(updates)
      .where(eq(students.id, id))
      .returning();

    // Update custom field values if provided by Admin or Mentor
    if ((isAdmin || isAuthorizedMentor) && body.customFields && typeof body.customFields === 'object') {
      const cfEntries = Object.entries(body.customFields as Record<string, string>);
      for (const [fieldId, val] of cfEntries) {
        await db
          .insert(studentCustomFieldValues)
          .values({
            studentId: id,
            fieldId,
            valueText: String(val ?? ''),
            updatedBy: ctx.userId,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [studentCustomFieldValues.studentId, studentCustomFieldValues.fieldId],
            set: {
              valueText: String(val ?? ''),
              updatedBy: ctx.userId,
              updatedAt: new Date(),
            },
          });
      }
    }

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorEmail: ctx.email,
      actorRole: ctx.primaryRole,
      action: 'STUDENT_UPDATED',
      entityType: 'STUDENT',
      entityId: id,
      oldValues: {
        fullName: existing.fullName,
        personalEmail: existing.personalEmail,
        phoneNumber: existing.phoneNumber,
        alternatePhone: existing.alternatePhone,
      },
      newValues: updates as Record<string, unknown>,
      ipAddress: getClientIp(req),
    });

    res.json({ student: updated });
  } catch (error) {
    console.error('Update student error:', error);
    res.status(500).json({ error: 'Failed to update student record.' });
  }
});

router.patch(
  '/:id/status',
  requireAuth,
  requireRoles('ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const accountStatus = String(req.body?.accountStatus || '');
      const reason = String(req.body?.reason || '').trim();

      if (!['ACTIVE', 'PENDING_VERIFICATION', 'SUSPENDED', 'DEACTIVATED'].includes(accountStatus)) {
        res.status(400).json({ error: 'Invalid account status.' });
        return;
      }

      const [existing] = await db.select().from(students).where(eq(students.id, id));
      if (!existing || !existing.userId) {
        res.status(404).json({ error: 'Student account not found.' });
        return;
      }

      const [prevUser] = await db.select().from(users).where(eq(users.id, existing.userId));

      await db
        .update(users)
        .set({ accountStatus, updatedAt: new Date() })
        .where(eq(users.id, existing.userId));

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'STUDENT_STATUS_CHANGED',
        entityType: 'STUDENT',
        entityId: id,
        oldValues: { accountStatus: prevUser?.accountStatus },
        newValues: { accountStatus },
        reason: reason || 'Administrative status update',
        ipAddress: getClientIp(req),
      });

      res.json({ message: 'Student account status updated.', accountStatus });
    } catch (error) {
      console.error('Update student status error:', error);
      res.status(500).json({ error: 'Failed to update student status.' });
    }
  }
);

router.get('/:id/custom-fields', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const [existing] = await db.select().from(students).where(eq(students.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (!canReadStudentRecord(req.authUser!, existing)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const defs = await db
      .select()
      .from(studentCustomFields)
      .where(eq(studentCustomFields.isActive, true));
    const vals = await db
      .select()
      .from(studentCustomFieldValues)
      .where(eq(studentCustomFieldValues.studentId, id));

    const valMap = new Map(vals.map((v) => [v.fieldId, v.valueText ?? '']));
    res.json({
      items: defs.map((d) => ({
        ...d,
        value: valMap.get(d.id) ?? d.defaultValue ?? '',
      })),
    });
  } catch (error) {
    console.error('Student custom fields error:', error);
    res.status(500).json({ error: 'Failed to fetch custom fields.' });
  }
});

export default router;
