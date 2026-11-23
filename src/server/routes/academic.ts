import { Router } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  batches,
  changeRequests,
  departments,
  faculty,
  facultyAssignments,
  mentorAssignments,
  programmes,
  roles,
  sections,
  semesters,
  students,
  systemSettings,
  userRoles,
  users,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { createNotification, writeAuditLog } from '../audit.ts';
import { hashPassword } from '../crypto.ts';
import { validatePasswordStrength } from '../../utils/rbac.ts';

const router = Router();

// ---------------------------------------------------------------------------
// Academic Structure Catalog (Departments, Programmes, Batches, Semesters, Sections)
// ---------------------------------------------------------------------------

router.get('/departments', requireAuth, async (_req, res) => {
  try {
    const items = await db.select().from(departments).orderBy(asc(departments.departmentCode));
    res.json({ items });
  } catch (error) {
    console.error('List departments error:', error);
    res.status(500).json({ error: 'Failed to load departments.' });
  }
});

router.post('/departments', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      departmentCode: z.string().trim().min(2).max(16),
      departmentName: z.string().trim().min(3),
      institutionName: z.string().trim().min(3),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [created] = await db
      .insert(departments)
      .values({
        departmentCode: parsed.data.departmentCode.toUpperCase(),
        departmentName: parsed.data.departmentName,
        institutionName: parsed.data.institutionName,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'DEPARTMENT_CREATED',
      entityType: 'DEPARTMENT',
      entityId: created.id,
      newValues: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ department: created });
  } catch (error: unknown) {
    const msg = error instanceof Error && error.message.includes('unique')
      ? 'Department code already exists.'
      : 'Failed to create department.';
    res.status(400).json({ error: msg });
  }
});

router.get('/programmes', requireAuth, async (_req, res) => {
  try {
    const items = await db
      .select({
        id: programmes.id,
        programmeCode: programmes.programmeCode,
        programmeName: programmes.programmeName,
        departmentId: programmes.departmentId,
        departmentCode: departments.departmentCode,
        departmentName: departments.departmentName,
        durationSemesters: programmes.durationSemesters,
        status: programmes.status,
      })
      .from(programmes)
      .innerJoin(departments, eq(programmes.departmentId, departments.id))
      .orderBy(asc(programmes.programmeCode));
    res.json({ items });
  } catch (error) {
    console.error('List programmes error:', error);
    res.status(500).json({ error: 'Failed to load programmes.' });
  }
});

router.post('/programmes', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      programmeCode: z.string().trim().min(2),
      programmeName: z.string().trim().min(3),
      departmentId: z.string().uuid(),
      durationSemesters: z.coerce.number().int().min(2).max(12).default(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [created] = await db
      .insert(programmes)
      .values({
        programmeCode: parsed.data.programmeCode.toUpperCase(),
        programmeName: parsed.data.programmeName,
        departmentId: parsed.data.departmentId,
        durationSemesters: parsed.data.durationSemesters,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'PROGRAMME_CREATED',
      entityType: 'PROGRAMME',
      entityId: created.id,
      newValues: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ programme: created });
  } catch {
    res.status(400).json({ error: 'Programme code may already exist or department is invalid.' });
  }
});

router.get('/batches', requireAuth, async (_req, res) => {
  try {
    const items = await db
      .select({
        id: batches.id,
        batchName: batches.batchName,
        admissionYear: batches.admissionYear,
        graduationYear: batches.graduationYear,
        programmeId: batches.programmeId,
        programmeCode: programmes.programmeCode,
        programmeName: programmes.programmeName,
        status: batches.status,
      })
      .from(batches)
      .innerJoin(programmes, eq(batches.programmeId, programmes.id))
      .orderBy(desc(batches.admissionYear));
    res.json({ items });
  } catch (error) {
    console.error('List batches error:', error);
    res.status(500).json({ error: 'Failed to load batches.' });
  }
});

router.post('/batches', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      batchName: z.string().trim().min(4),
      admissionYear: z.coerce.number().int().min(2000).max(2100),
      graduationYear: z.coerce.number().int().min(2002).max(2110),
      programmeId: z.string().uuid(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [created] = await db
      .insert(batches)
      .values({ ...parsed.data, status: 'ACTIVE' })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'BATCH_CREATED',
      entityType: 'BATCH',
      entityId: created.id,
      newValues: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ batch: created });
  } catch {
    res.status(400).json({ error: 'Batch already exists or programme is invalid.' });
  }
});

router.get('/semesters', requireAuth, async (_req, res) => {
  try {
    const items = await db
      .select({
        id: semesters.id,
        semesterNumber: semesters.semesterNumber,
        academicYear: semesters.academicYear,
        batchId: semesters.batchId,
        batchName: batches.batchName,
        startDate: semesters.startDate,
        endDate: semesters.endDate,
        status: semesters.status,
      })
      .from(semesters)
      .innerJoin(batches, eq(semesters.batchId, batches.id))
      .orderBy(desc(semesters.academicYear), asc(semesters.semesterNumber));
    res.json({ items });
  } catch (error) {
    console.error('List semesters error:', error);
    res.status(500).json({ error: 'Failed to load semesters.' });
  }
});

router.post('/semesters', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      semesterNumber: z.coerce.number().int().min(1).max(12),
      academicYear: z.string().trim().min(4),
      batchId: z.string().uuid(),
      startDate: z.string().trim().min(8),
      endDate: z.string().trim().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [created] = await db
      .insert(semesters)
      .values({ ...parsed.data, status: 'ACTIVE' })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'SEMESTER_CREATED',
      entityType: 'SEMESTER',
      entityId: created.id,
      newValues: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ semester: created });
  } catch {
    res.status(400).json({ error: 'Semester already exists for this batch.' });
  }
});

router.get('/sections', requireAuth, async (_req, res) => {
  try {
    const items = await db
      .select({
        id: sections.id,
        sectionName: sections.sectionName,
        batchId: sections.batchId,
        batchName: batches.batchName,
        semesterId: sections.semesterId,
        semesterNumber: semesters.semesterNumber,
        academicYear: semesters.academicYear,
        departmentId: sections.departmentId,
        departmentCode: departments.departmentCode,
        status: sections.status,
      })
      .from(sections)
      .innerJoin(batches, eq(sections.batchId, batches.id))
      .innerJoin(semesters, eq(sections.semesterId, semesters.id))
      .innerJoin(departments, eq(sections.departmentId, departments.id))
      .orderBy(desc(batches.admissionYear), asc(sections.sectionName));
    res.json({ items });
  } catch (error) {
    console.error('List sections error:', error);
    res.status(500).json({ error: 'Failed to load sections.' });
  }
});

router.post('/sections', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      sectionName: z.string().trim().min(1).max(16),
      batchId: z.string().uuid(),
      semesterId: z.string().uuid(),
      departmentId: z.string().uuid(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [created] = await db
      .insert(sections)
      .values({
        ...parsed.data,
        sectionName: parsed.data.sectionName.toUpperCase(),
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'SECTION_CREATED',
      entityType: 'SECTION',
      entityId: created.id,
      newValues: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ section: created });
  } catch {
    res.status(400).json({ error: 'Section already exists for this batch and semester.' });
  }
});

// ---------------------------------------------------------------------------
// Faculty Directory & Management
// ---------------------------------------------------------------------------

router.get('/faculty', requireAuth, requireRoles('ADMIN', 'HOD', 'MENTOR', 'FACULTY'), async (_req, res) => {
  try {
    const items = await db
      .select({
        id: faculty.id,
        userId: faculty.userId,
        employeeId: faculty.employeeId,
        fullName: faculty.fullName,
        institutionalEmail: faculty.institutionalEmail,
        phoneNumber: faculty.phoneNumber,
        departmentId: faculty.departmentId,
        departmentCode: departments.departmentCode,
        departmentName: departments.departmentName,
        designation: faculty.designation,
        employmentStatus: faculty.employmentStatus,
        accountStatus: users.accountStatus,
        createdAt: faculty.createdAt,
      })
      .from(faculty)
      .innerJoin(departments, eq(faculty.departmentId, departments.id))
      .leftJoin(users, eq(faculty.userId, users.id))
      .orderBy(asc(faculty.employeeId));
    res.json({ items });
  } catch (error) {
    console.error('List faculty error:', error);
    res.status(500).json({ error: 'Failed to load faculty directory.' });
  }
});

router.get('/faculty/:id', requireAuth, requireRoles('ADMIN', 'HOD', 'MENTOR', 'FACULTY'), async (req, res) => {
  try {
    const [item] = await db.select().from(faculty).where(eq(faculty.id, String(req.params.id)));
    if (!item) {
      res.status(404).json({ error: 'Faculty member not found.' });
      return;
    }
    res.json({ faculty: item });
  } catch (error) {
    console.error('Get faculty error:', error);
    res.status(500).json({ error: 'Failed to load faculty record.' });
  }
});

router.post('/faculty', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      employeeId: z.string().trim().min(3),
      fullName: z.string().trim().min(2),
      institutionalEmail: z.string().trim().email(),
      phoneNumber: z.string().trim().optional(),
      departmentId: z.string().uuid(),
      designation: z.string().trim().min(2),
      roleNames: z.array(z.enum(['FACULTY', 'MENTOR', 'HOD', 'ADMIN'])).default(['FACULTY']),
      initialPassword: z.string().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const pwCheck = validatePasswordStrength(parsed.data.initialPassword);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.errors.join(' ') });
      return;
    }

    const email = parsed.data.institutionalEmail.toLowerCase();
    const allRoles = await db.select().from(roles);
    const roleIdByName = new Map(allRoles.map((r) => [r.roleName, r.id]));

    const created = await db.transaction(async (tx) => {
      const [newUser] = await tx
        .insert(users)
        .values({
          email,
          passwordHash: hashPassword(parsed.data.initialPassword),
          emailVerified: true,
          accountStatus: 'ACTIVE',
        })
        .returning();

      for (const rn of parsed.data.roleNames) {
        const rId = roleIdByName.get(rn);
        if (rId) {
          await tx
            .insert(userRoles)
            .values({ userId: newUser.id, roleId: rId, assignedBy: req.authUser!.userId })
            .onConflictDoNothing();
        }
      }

      const [fac] = await tx
        .insert(faculty)
        .values({
          userId: newUser.id,
          employeeId: parsed.data.employeeId.toUpperCase(),
          fullName: parsed.data.fullName,
          institutionalEmail: email,
          phoneNumber: parsed.data.phoneNumber || null,
          departmentId: parsed.data.departmentId,
          designation: parsed.data.designation,
          employmentStatus: 'ACTIVE',
        })
        .returning();

      return fac;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'FACULTY_CREATED',
      entityType: 'FACULTY',
      entityId: created.id,
      newValues: { employeeId: created.employeeId, fullName: created.fullName, roles: parsed.data.roleNames },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ faculty: created });
  } catch {
    res.status(400).json({ error: 'Employee ID or institutional email already exists.' });
  }
});

router.put('/faculty/:id', requireAuth, requireRoles('ADMIN', 'FACULTY', 'MENTOR', 'HOD'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const [existing] = await db.select().from(faculty).where(eq(faculty.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Faculty member not found.' });
      return;
    }

    const isAdmin = req.authUser!.roles.includes('ADMIN');
    if (!isAdmin && existing.userId !== req.authUser!.userId) {
      res.status(403).json({ error: 'You may only update your own faculty contact profile.' });
      return;
    }

    const updates: Partial<typeof faculty.$inferInsert> = { updatedAt: new Date() };
    if (req.body.phoneNumber !== undefined) updates.phoneNumber = String(req.body.phoneNumber).trim() || null;
    if (isAdmin) {
      if (req.body.fullName) updates.fullName = String(req.body.fullName).trim();
      if (req.body.designation) updates.designation = String(req.body.designation).trim();
      if (req.body.employmentStatus) updates.employmentStatus = String(req.body.employmentStatus);
    }

    const [updated] = await db.update(faculty).set(updates).where(eq(faculty.id, id)).returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'FACULTY_UPDATED',
      entityType: 'FACULTY',
      entityId: id,
      newValues: updates as Record<string, unknown>,
      ipAddress: getClientIp(req),
    });

    res.json({ faculty: updated });
  } catch (error) {
    console.error('Update faculty error:', error);
    res.status(500).json({ error: 'Failed to update faculty profile.' });
  }
});

// ---------------------------------------------------------------------------
// Mentor & Faculty Assignments
// ---------------------------------------------------------------------------

router.get('/mentors/assignments', requireAuth, requireRoles('ADMIN', 'HOD', 'MENTOR'), async (req: AuthRequest, res) => {
  try {
    const items = await db
      .select({
        id: mentorAssignments.id,
        mentorId: mentorAssignments.mentorId,
        mentorName: faculty.fullName,
        mentorEmployeeId: faculty.employeeId,
        mentorEmail: faculty.institutionalEmail,
        batchId: mentorAssignments.batchId,
        batchName: batches.batchName,
        sectionId: mentorAssignments.sectionId,
        sectionName: sections.sectionName,
        semesterId: mentorAssignments.semesterId,
        semesterNumber: semesters.semesterNumber,
        academicYear: mentorAssignments.academicYear,
        status: mentorAssignments.status,
        assignedAt: mentorAssignments.assignedAt,
      })
      .from(mentorAssignments)
      .innerJoin(faculty, eq(mentorAssignments.mentorId, faculty.id))
      .innerJoin(batches, eq(mentorAssignments.batchId, batches.id))
      .innerJoin(sections, eq(mentorAssignments.sectionId, sections.id))
      .innerJoin(semesters, eq(mentorAssignments.semesterId, semesters.id))
      .orderBy(desc(mentorAssignments.assignedAt));

    const filtered =
      req.authUser!.roles.includes('ADMIN') || req.authUser!.roles.includes('HOD')
        ? items
        : items.filter((i) => i.mentorId === req.authUser!.facultyId);

    res.json({ items: filtered });
  } catch (error) {
    console.error('List mentor assignments error:', error);
    res.status(500).json({ error: 'Failed to load mentor assignments.' });
  }
});

router.post('/mentors/assignments', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      mentorId: z.string().uuid(),
      batchId: z.string().uuid(),
      sectionId: z.string().uuid(),
      semesterId: z.string().uuid(),
      academicYear: z.string().trim().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [fac] = await db.select().from(faculty).where(eq(faculty.id, parsed.data.mentorId));
    if (!fac) {
      res.status(404).json({ error: 'Selected faculty member not found.' });
      return;
    }

    // Ensure the faculty member also has the MENTOR role assigned
    const [mentorRole] = await db.select().from(roles).where(eq(roles.roleName, 'MENTOR'));
    if (fac.userId && mentorRole) {
      await db
        .insert(userRoles)
        .values({ userId: fac.userId, roleId: mentorRole.id, assignedBy: req.authUser!.userId })
        .onConflictDoNothing();
    }

    const [created] = await db
      .insert(mentorAssignments)
      .values({
        ...parsed.data,
        assignedBy: req.authUser!.userId,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'MENTOR_ASSIGNED',
      entityType: 'MENTOR_ASSIGNMENT',
      entityId: created.id,
      newValues: { ...parsed.data, mentorName: fac.fullName },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ assignment: created });
  } catch (error) {
    console.error('Create mentor assignment error:', error);
    res.status(500).json({ error: 'Failed to assign mentor.' });
  }
});

router.delete('/mentors/assignments/:id', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const [deleted] = await db
      .delete(mentorAssignments)
      .where(eq(mentorAssignments.id, id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'MENTOR_ASSIGNMENT_REMOVED',
      entityType: 'MENTOR_ASSIGNMENT',
      entityId: id,
      oldValues: deleted,
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Mentor assignment removed.' });
  } catch (error) {
    console.error('Delete mentor assignment error:', error);
    res.status(500).json({ error: 'Failed to remove mentor assignment.' });
  }
});

router.get('/faculty/assignments', requireAuth, requireRoles('ADMIN', 'HOD', 'FACULTY', 'MENTOR'), async (req: AuthRequest, res) => {
  try {
    const items = await db
      .select({
        id: facultyAssignments.id,
        facultyId: facultyAssignments.facultyId,
        facultyName: faculty.fullName,
        employeeId: faculty.employeeId,
        departmentCode: departments.departmentCode,
        batchId: facultyAssignments.batchId,
        batchName: batches.batchName,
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
      .innerJoin(sections, eq(facultyAssignments.sectionId, sections.id))
      .innerJoin(semesters, eq(facultyAssignments.semesterId, semesters.id))
      .orderBy(desc(facultyAssignments.assignedAt));

    const filtered =
      req.authUser!.roles.includes('ADMIN') || req.authUser!.roles.includes('HOD')
        ? items
        : items.filter((i) => i.facultyId === req.authUser!.facultyId);

    res.json({ items: filtered });
  } catch (error) {
    console.error('List faculty assignments error:', error);
    res.status(500).json({ error: 'Failed to load faculty assignments.' });
  }
});

router.post('/faculty/assignments', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      facultyId: z.string().uuid(),
      departmentId: z.string().uuid(),
      batchId: z.string().uuid(),
      sectionId: z.string().uuid(),
      semesterId: z.string().uuid(),
      subjectCode: z.string().trim().optional(),
      subjectName: z.string().trim().optional(),
      academicYear: z.string().trim().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [created] = await db
      .insert(facultyAssignments)
      .values({
        ...parsed.data,
        assignedBy: req.authUser!.userId,
        status: 'ACTIVE',
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'FACULTY_ASSIGNED',
      entityType: 'FACULTY_ASSIGNMENT',
      entityId: created.id,
      newValues: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ assignment: created });
  } catch (error) {
    console.error('Create faculty assignment error:', error);
    res.status(500).json({ error: 'Failed to assign faculty.' });
  }
});

router.delete('/faculty/assignments/:id', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const [deleted] = await db
      .delete(facultyAssignments)
      .where(eq(facultyAssignments.id, id))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }
    res.json({ message: 'Faculty assignment removed.' });
  } catch (error) {
    console.error('Delete faculty assignment error:', error);
    res.status(500).json({ error: 'Failed to remove faculty assignment.' });
  }
});

// ---------------------------------------------------------------------------
// Admin User & Role Governance
// ---------------------------------------------------------------------------

router.get('/users', requireAuth, requireRoles('ADMIN'), async (_req, res) => {
  try {
    const allUsers = await db
      .select({
        id: users.id,
        email: users.email,
        emailVerified: users.emailVerified,
        accountStatus: users.accountStatus,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));

    const allAssignments = await db
      .select({ userId: userRoles.userId, roleName: roles.roleName })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id));

    const roleMap = new Map<string, string[]>();
    for (const a of allAssignments) {
      const list = roleMap.get(a.userId) ?? [];
      list.push(a.roleName);
      roleMap.set(a.userId, list);
    }

    res.json({
      items: allUsers.map((u) => ({
        ...u,
        roles: roleMap.get(u.id) ?? [],
      })),
    });
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ error: 'Failed to load user directory.' });
  }
});

router.post('/users', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(8),
      roleNames: z.array(z.enum(['STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'])).min(1),
      accountStatus: z.enum(['ACTIVE', 'PENDING_VERIFICATION']).default('ACTIVE'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const strength = validatePasswordStrength(parsed.data.password);
    if (!strength.valid) {
      res.status(400).json({ error: strength.errors.join(' ') });
      return;
    }

    const allRoles = await db.select().from(roles);
    const roleIdByName = new Map(allRoles.map((r) => [r.roleName, r.id]));

    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          email: parsed.data.email.toLowerCase(),
          passwordHash: hashPassword(parsed.data.password),
          emailVerified: parsed.data.accountStatus === 'ACTIVE',
          accountStatus: parsed.data.accountStatus,
        })
        .returning();

      for (const rn of parsed.data.roleNames) {
        const rId = roleIdByName.get(rn);
        if (rId) {
          await tx
            .insert(userRoles)
            .values({ userId: u.id, roleId: rId, assignedBy: req.authUser!.userId })
            .onConflictDoNothing();
        }
      }
      return u;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'USER_CREATED',
      entityType: 'USER',
      entityId: created.id,
      newValues: { email: created.email, roles: parsed.data.roleNames, accountStatus: created.accountStatus },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({
      user: {
        id: created.id,
        email: created.email,
        accountStatus: created.accountStatus,
        roles: parsed.data.roleNames,
      },
    });
  } catch {
    res.status(409).json({ error: 'An account with this email already exists.' });
  }
});

router.patch('/users/:id/status', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const status = String(req.body?.accountStatus || '');
    if (!['ACTIVE', 'PENDING_VERIFICATION', 'SUSPENDED', 'DEACTIVATED'].includes(status)) {
      res.status(400).json({ error: 'Invalid account status.' });
      return;
    }
    if (id === req.authUser!.userId && status !== 'ACTIVE') {
      res.status(400).json({ error: 'You cannot deactivate your own active administrator session.' });
      return;
    }

    const [prev] = await db.select().from(users).where(eq(users.id, id));
    if (!prev) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    await db.update(users).set({ accountStatus: status, updatedAt: new Date() }).where(eq(users.id, id));

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'USER_STATUS_UPDATED',
      entityType: 'USER',
      entityId: id,
      oldValues: { accountStatus: prev.accountStatus },
      newValues: { accountStatus: status },
      reason: req.body?.reason || null,
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Account status updated.', accountStatus: status });
  } catch (error) {
    console.error('Update user status error:', error);
    res.status(500).json({ error: 'Failed to update account status.' });
  }
});

router.put('/users/:id/roles', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const parsed = z
      .object({
        roleNames: z.array(z.enum(['STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'])).min(1),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'At least one valid role is required.' });
      return;
    }

    const allRoles = await db.select().from(roles);
    const roleIdByName = new Map(allRoles.map((r) => [r.roleName, r.id]));

    await db.transaction(async (tx) => {
      await tx.delete(userRoles).where(eq(userRoles.userId, id));
      for (const rn of parsed.data.roleNames) {
        const rId = roleIdByName.get(rn);
        if (rId) {
          await tx.insert(userRoles).values({
            userId: id,
            roleId: rId,
            assignedBy: req.authUser!.userId,
          });
        }
      }
    });

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'USER_ROLES_UPDATED',
      entityType: 'USER',
      entityId: id,
      newValues: { roles: parsed.data.roleNames },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'User roles updated.', roles: parsed.data.roleNames });
  } catch (error) {
    console.error('Update user roles error:', error);
    res.status(500).json({ error: 'Failed to update user roles.' });
  }
});

// ---------------------------------------------------------------------------
// HOD / Admin Privileged Change Requests & System Settings
// ---------------------------------------------------------------------------

router.get('/change-requests', requireAuth, requireRoles('ADMIN', 'HOD', 'MENTOR'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: changeRequests.id,
        requestedBy: changeRequests.requestedBy,
        requesterEmail: users.email,
        requestType: changeRequests.requestType,
        entityType: changeRequests.entityType,
        entityId: changeRequests.entityId,
        payloadJson: changeRequests.payloadJson,
        reason: changeRequests.reason,
        status: changeRequests.status,
        reviewNotes: changeRequests.reviewNotes,
        reviewedAt: changeRequests.reviewedAt,
        createdAt: changeRequests.createdAt,
      })
      .from(changeRequests)
      .innerJoin(users, eq(changeRequests.requestedBy, users.id))
      .orderBy(desc(changeRequests.createdAt));

    const filtered =
      req.authUser!.roles.includes('ADMIN') || req.authUser!.roles.includes('HOD')
        ? rows
        : rows.filter((r) => r.requestedBy === req.authUser!.userId);

    res.json({ items: filtered });
  } catch (error) {
    console.error('List change requests error:', error);
    res.status(500).json({ error: 'Failed to load change requests.' });
  }
});

router.post('/change-requests', requireAuth, requireRoles('MENTOR', 'HOD', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      requestType: z.string().trim().min(3),
      entityType: z.string().trim().min(2),
      entityId: z.string().trim().min(2),
      payload: z.record(z.string(), z.unknown()),
      reason: z.string().trim().min(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const [created] = await db
      .insert(changeRequests)
      .values({
        requestedBy: req.authUser!.userId,
        requestType: parsed.data.requestType,
        entityType: parsed.data.entityType,
        entityId: parsed.data.entityId,
        payloadJson: parsed.data.payload,
        reason: parsed.data.reason,
        status: 'PENDING',
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'CHANGE_REQUEST_SUBMITTED',
      entityType: 'CHANGE_REQUEST',
      entityId: created.id,
      newValues: { requestType: created.requestType, entityId: created.entityId },
      reason: created.reason,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ changeRequest: created });
  } catch (error) {
    console.error('Create change request error:', error);
    res.status(500).json({ error: 'Failed to submit change request.' });
  }
});

router.patch('/change-requests/:id', requireAuth, requireRoles('HOD', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const decision = String(req.body?.status || '');
    const reviewNotes = String(req.body?.reviewNotes || '').trim();
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      res.status(400).json({ error: 'Status must be APPROVED or REJECTED.' });
      return;
    }

    const [existing] = await db.select().from(changeRequests).where(eq(changeRequests.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Change request not found.' });
      return;
    }

    const [updated] = await db
      .update(changeRequests)
      .set({
        status: decision,
        reviewedBy: req.authUser!.userId,
        reviewNotes: reviewNotes || null,
        reviewedAt: new Date(),
      })
      .where(eq(changeRequests.id, id))
      .returning();

    // If approved for a student field update, apply automatically
    if (decision === 'APPROVED' && existing.entityType === 'STUDENT') {
      const payload = existing.payloadJson as { field?: string; proposedValue?: string };
      if (payload?.field === 'universityStudentId' && payload.proposedValue) {
        await db
          .update(students)
          .set({ universityStudentId: payload.proposedValue, updatedAt: new Date() })
          .where(eq(students.id, existing.entityId));
      }
    }

    await createNotification({
      userId: existing.requestedBy,
      title: `Change Request ${decision}`,
      message: `Your ${existing.requestType.replace(/_/g, ' ')} request was ${decision.toLowerCase()} by ${req.authUser!.fullName}.`,
      category: 'APPROVAL',
    });

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: `CHANGE_REQUEST_${decision}`,
      entityType: 'CHANGE_REQUEST',
      entityId: id,
      newValues: { status: decision, reviewNotes },
      ipAddress: getClientIp(req),
    });

    res.json({ changeRequest: updated });
  } catch (error) {
    console.error('Review change request error:', error);
    res.status(500).json({ error: 'Failed to process review decision.' });
  }
});

router.get('/settings', requireAuth, requireRoles('ADMIN', 'HOD'), async (_req, res) => {
  try {
    const items = await db.select().from(systemSettings).orderBy(asc(systemSettings.category), asc(systemSettings.settingKey));
    res.json({ items });
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ error: 'Failed to load settings.' });
  }
});

router.put('/settings', requireAuth, requireRoles('ADMIN', 'HOD'), async (req: AuthRequest, res) => {
  try {
    const updates = z
      .object({
        settingKey: z.string().min(2),
        settingValue: z.string(),
      })
      .safeParse(req.body);
    if (!updates.success) {
      res.status(400).json({ error: 'Invalid setting payload.' });
      return;
    }

    // HOD may only modify non-SECURITY department settings
    const [existing] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, updates.data.settingKey));

    if (!existing) {
      res.status(404).json({ error: 'Setting key not found.' });
      return;
    }

    if (!req.authUser!.roles.includes('ADMIN') && existing.category === 'SECURITY') {
      res.status(403).json({ error: 'Platform security settings require ADMIN role.' });
      return;
    }

    const [saved] = await db
      .update(systemSettings)
      .set({
        settingValue: updates.data.settingValue,
        updatedBy: req.authUser!.userId,
        updatedAt: new Date(),
      })
      .where(eq(systemSettings.id, existing.id))
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'SYSTEM_SETTING_UPDATED',
      entityType: 'SYSTEM_SETTING',
      entityId: existing.settingKey,
      oldValues: { settingValue: existing.settingValue },
      newValues: { settingValue: saved.settingValue },
      ipAddress: getClientIp(req),
    });

    res.json({ setting: saved });
  } catch (error) {
    console.error('Update setting error:', error);
    res.status(500).json({ error: 'Failed to update setting.' });
  }
});

export default router;
