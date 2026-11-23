import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  batches,
  sections,
  studentCertifications,
  studentInternships,
  studentServiceAuditLogs,
  studentServiceCategories,
  studentServiceDocuments,
  studentServiceRequests,
  students,
} from '../../db/schema.ts';
import { requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { createNotification } from '../audit.ts';
import { hasAnyRole } from '../../utils/rbac.ts';
import { sanitizeSpreadsheetCell } from '../../utils/academicEngine.ts';
import { validatePrivateDocumentUpload } from '../../utils/odWorkflowEngine.ts';

const router = Router();

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

async function writeServiceAudit(opts: {
  recordType: string;
  recordId: string;
  action: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason: string;
  actor: { userId: string; email: string; role: string };
}) {
  await db.insert(studentServiceAuditLogs).values({
    recordType: opts.recordType,
    recordId: opts.recordId,
    action: opts.action,
    previousValue: opts.previousValue ?? null,
    newValue: opts.newValue ?? null,
    reason: opts.reason,
    performedBy: opts.actor.userId,
    performedByEmail: opts.actor.email,
    performedByRole: opts.actor.role,
  });
}

async function canStaffManageStudentRecord(
  ctx: NonNullable<AuthRequest['authUser']>,
  studentId: string
): Promise<boolean> {
  if (hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])) return true;
  if (!hasAnyRole(ctx.roles, ['MENTOR'])) return false;
  const [st] = await db
    .select({ sectionId: students.sectionId })
    .from(students)
    .where(eq(students.id, studentId));
  if (!st) return false;
  return (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === st.sectionId);
}

async function canAccessServiceRequest(
  ctx: NonNullable<AuthRequest['authUser']>,
  studentId: string
): Promise<boolean> {
  if (await canStaffManageStudentRecord(ctx, studentId)) return true;
  if (hasAnyRole(ctx.roles, ['STUDENT'])) {
    const [st] = await db
      .select({ id: students.id, userId: students.userId })
      .from(students)
      .where(eq(students.id, studentId));
    return Boolean(st && st.userId === ctx.userId);
  }
  return false;
}

// ---------------------------------------------------------------------------
// 1. Overview & Service Categories
// ---------------------------------------------------------------------------

router.get('/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authUser!;
    const categories = await db
      .select()
      .from(studentServiceCategories)
      .orderBy(asc(studentServiceCategories.categoryName));

    if (hasAnyRole(ctx.roles, ['STUDENT']) && !hasAnyRole(ctx.roles, ['ADMIN', 'HOD', 'MENTOR'])) {
      const [st] = await db.select().from(students).where(eq(students.userId, ctx.userId));
      if (!st) {
        res.json({ categories, metrics: {}, requests: [], internships: [], certifications: [] });
        return;
      }

      const [reqs, ints, certs] = await Promise.all([
        db
          .select({
            id: studentServiceRequests.id,
            title: studentServiceRequests.title,
            description: studentServiceRequests.description,
            status: studentServiceRequests.status,
            categoryName: studentServiceCategories.categoryName,
            reviewerRemarks: studentServiceRequests.reviewerRemarks,
            createdAt: studentServiceRequests.createdAt,
          })
          .from(studentServiceRequests)
          .innerJoin(studentServiceCategories, eq(studentServiceRequests.serviceCategoryId, studentServiceCategories.id))
          .where(eq(studentServiceRequests.studentId, st.id))
          .orderBy(desc(studentServiceRequests.createdAt)),
        db
          .select()
          .from(studentInternships)
          .where(eq(studentInternships.studentId, st.id))
          .orderBy(desc(studentInternships.createdAt)),
        db
          .select()
          .from(studentCertifications)
          .where(eq(studentCertifications.studentId, st.id))
          .orderBy(desc(studentCertifications.createdAt)),
      ]);

      res.json({
        categories,
        metrics: {
          serviceRequestsCount: reqs.length,
          openServiceRequests: reqs.filter((r) => ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION'].includes(r.status)).length,
          internshipsCount: ints.length,
          verifiedInternships: ints.filter((i) => i.verificationStatus === 'VERIFIED').length,
          certificationsCount: certs.length,
          verifiedCertifications: certs.filter((c) => c.verificationStatus === 'VERIFIED').length,
        },
        requests: reqs,
        internships: ints,
        certifications: certs,
      });
      return;
    }

    // Staff overview (Mentor/HOD/Admin)
    const [reqs, ints, certs] = await Promise.all([
      db
        .select({
          id: studentServiceRequests.id,
          studentId: studentServiceRequests.studentId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          sectionId: students.sectionId,
          sectionName: sections.sectionName,
          batchName: batches.batchName,
          title: studentServiceRequests.title,
          description: studentServiceRequests.description,
          status: studentServiceRequests.status,
          categoryName: studentServiceCategories.categoryName,
          reviewerRemarks: studentServiceRequests.reviewerRemarks,
          createdAt: studentServiceRequests.createdAt,
        })
        .from(studentServiceRequests)
        .innerJoin(students, eq(studentServiceRequests.studentId, students.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .innerJoin(batches, eq(students.batchId, batches.id))
        .innerJoin(studentServiceCategories, eq(studentServiceRequests.serviceCategoryId, studentServiceCategories.id))
        .orderBy(desc(studentServiceRequests.createdAt)),
      db
        .select({
          id: studentInternships.id,
          studentId: studentInternships.studentId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          sectionId: students.sectionId,
          sectionName: sections.sectionName,
          batchName: batches.batchName,
          organization: studentInternships.organization,
          internshipTitle: studentInternships.internshipTitle,
          internshipType: studentInternships.internshipType,
          mode: studentInternships.mode,
          startDate: studentInternships.startDate,
          endDate: studentInternships.endDate,
          duration: studentInternships.duration,
          domain: studentInternships.domain,
          role: studentInternships.role,
          verificationStatus: studentInternships.verificationStatus,
          verificationRemarks: studentInternships.verificationRemarks,
          createdAt: studentInternships.createdAt,
        })
        .from(studentInternships)
        .innerJoin(students, eq(studentInternships.studentId, students.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .innerJoin(batches, eq(students.batchId, batches.id))
        .orderBy(desc(studentInternships.createdAt)),
      db
        .select({
          id: studentCertifications.id,
          studentId: studentCertifications.studentId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          sectionId: students.sectionId,
          sectionName: sections.sectionName,
          batchName: batches.batchName,
          certificateName: studentCertifications.certificateName,
          issuingOrganization: studentCertifications.issuingOrganization,
          category: studentCertifications.category,
          issueDate: studentCertifications.issueDate,
          credentialId: studentCertifications.credentialId,
          verificationUrl: studentCertifications.verificationUrl,
          verificationStatus: studentCertifications.verificationStatus,
          verificationRemarks: studentCertifications.verificationRemarks,
          createdAt: studentCertifications.createdAt,
        })
        .from(studentCertifications)
        .innerJoin(students, eq(studentCertifications.studentId, students.id))
        .innerJoin(sections, eq(students.sectionId, sections.id))
        .innerJoin(batches, eq(students.batchId, batches.id))
        .orderBy(desc(studentCertifications.createdAt)),
    ]);

    const scopeFilter = <T extends { sectionId: string }>(arr: T[]) => {
      if (hasAnyRole(ctx.roles, ['ADMIN', 'HOD'])) return arr;
      return arr.filter((r) => (ctx.mentorAssignedSections ?? []).some((s) => s.sectionId === r.sectionId));
    };

    const scopedReqs = scopeFilter(reqs);
    const scopedInts = scopeFilter(ints);
    const scopedCerts = scopeFilter(certs);

    res.json({
      categories,
      metrics: {
        totalServiceRequests: scopedReqs.length,
        pendingServiceRequests: scopedReqs.filter((r) => ['SUBMITTED', 'UNDER_REVIEW'].includes(r.status)).length,
        totalInternships: scopedInts.length,
        pendingInternships: scopedInts.filter((i) => ['SUBMITTED', 'UNDER_REVIEW'].includes(i.verificationStatus)).length,
        totalCertifications: scopedCerts.length,
        pendingCertifications: scopedCerts.filter((c) => c.verificationStatus === 'PENDING_VERIFICATION').length,
      },
      requests: scopedReqs,
      internships: scopedInts,
      certifications: scopedCerts,
    });
  } catch (error) {
    console.error('Student services overview error:', error);
    res.status(500).json({ error: 'Failed to load student services overview.' });
  }
});

router.get('/categories', requireAuth, async (_req, res) => {
  try {
    const items = await db
      .select()
      .from(studentServiceCategories)
      .orderBy(asc(studentServiceCategories.categoryName));
    res.json({ items });
  } catch (error) {
    console.error('Service categories error:', error);
    res.status(500).json({ error: 'Failed to load service categories.' });
  }
});

router.post('/categories', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const categoryName = String(req.body?.categoryName || '').trim();
    const categoryCode = String(req.body?.categoryCode || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (categoryName.length < 2 || categoryCode.length < 2) {
      res.status(400).json({ error: 'Category name and code are required.' });
      return;
    }
    const [created] = await db
      .insert(studentServiceCategories)
      .values({
        categoryName,
        categoryCode,
        description: String(req.body?.description || '').trim() || null,
        isActive: true,
      })
      .returning();
    res.status(201).json({ category: created });
  } catch (error) {
    console.error('Create service category error:', error);
    res.status(500).json({ error: 'Failed to create service category.' });
  }
});

router.put('/categories/:id', requireAuth, requireRoles('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (req.body.categoryName !== undefined) updates.categoryName = String(req.body.categoryName).trim();
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.isActive !== undefined) updates.isActive = Boolean(req.body.isActive);
    const [updated] = await db
      .update(studentServiceCategories)
      .set(updates)
      .where(eq(studentServiceCategories.id, id))
      .returning();
    res.json({ category: updated });
  } catch (error) {
    console.error('Update service category error:', error);
    res.status(500).json({ error: 'Failed to update service category.' });
  }
});

// ---------------------------------------------------------------------------
// 2. General Student Service Requests
// ---------------------------------------------------------------------------

const createRequestSchema = z.object({
  serviceCategoryId: z.string().uuid(),
  title: z.string().min(4).max(160),
  description: z.string().min(10).max(1500),
});

router.post('/requests', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid service request.' });
      return;
    }

    const [st] = await db.select().from(students).where(eq(students.userId, req.authUser!.userId));
    if (!st) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const [created] = await db
      .insert(studentServiceRequests)
      .values({
        studentId: st.id,
        departmentId: st.departmentId,
        serviceCategoryId: parsed.data.serviceCategoryId,
        title: parsed.data.title.trim(),
        description: parsed.data.description.trim(),
        status: 'SUBMITTED',
      })
      .returning();

    await writeServiceAudit({
      recordType: 'SERVICE_REQUEST',
      recordId: created.id,
      action: 'SUBMITTED',
      newValue: created,
      reason: `Student submitted service request: ${created.title}`,
      actor: { userId: req.authUser!.userId, email: req.authUser!.email, role: 'STUDENT' },
    });

    res.status(201).json({ request: created });
  } catch (error) {
    console.error('Create service request error:', error);
    res.status(500).json({ error: 'Failed to submit service request.' });
  }
});

router.patch(
  '/requests/:id/review',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const status = String(req.body?.status || '').toUpperCase();
      const reviewerRemarks = String(req.body?.reviewerRemarks || '').trim();
      if (!['UNDER_REVIEW', 'NEEDS_INFORMATION', 'APPROVED', 'REJECTED', 'COMPLETED'].includes(status)) {
        res.status(400).json({ error: 'Invalid status transition.' });
        return;
      }

      const [existing] = await db.select().from(studentServiceRequests).where(eq(studentServiceRequests.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Service request not found.' });
        return;
      }

      if (!(await canStaffManageStudentRecord(req.authUser!, existing.studentId))) {
        res.status(403).json({
          error: 'Forbidden: You can only review service requests for students in your assigned sections.',
        });
        return;
      }

      const [updated] = await db
        .update(studentServiceRequests)
        .set({
          status,
          reviewerRemarks: reviewerRemarks || existing.reviewerRemarks,
          reviewedAt: new Date(),
          completedAt: status === 'COMPLETED' ? new Date() : existing.completedAt,
          updatedAt: new Date(),
        })
        .where(eq(studentServiceRequests.id, id))
        .returning();

      await writeServiceAudit({
        recordType: 'SERVICE_REQUEST',
        recordId: updated.id,
        action: `REVIEW_${status}`,
        previousValue: { status: existing.status },
        newValue: { status: updated.status, reviewerRemarks },
        reason: reviewerRemarks || `Updated service request status to ${status}`,
        actor: { userId: req.authUser!.userId, email: req.authUser!.email, role: req.authUser!.primaryRole },
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, existing.studentId));
      if (st?.userId) {
        await createNotification({
          userId: st.userId,
          title: `Service Request ${status} — ${existing.title}`,
          message: reviewerRemarks || `Your service request status is now ${status}.`,
          category: 'STUDENT_SERVICES',
        });
      }

      res.json({ request: updated });
    } catch (error) {
      console.error('Review service request error:', error);
      res.status(500).json({ error: 'Failed to update service request.' });
    }
  }
);

router.post(
  '/requests/:id/documents',
  requireAuth,
  docUpload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const [sr] = await db.select().from(studentServiceRequests).where(eq(studentServiceRequests.id, id));
      if (!sr) {
        res.status(404).json({ error: 'Service request not found.' });
        return;
      }
      if (!(await canAccessServiceRequest(req.authUser!, sr.studentId))) {
        res.status(403).json({
          error: 'Forbidden: You are not authorized to upload documents for this service request.',
        });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'File is required.' });
        return;
      }
      const check = validatePrivateDocumentUpload(req.file.originalname, req.file.mimetype, req.file.size, 10);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const [created] = await db
        .insert(studentServiceDocuments)
        .values({
          serviceRequestId: id,
          documentType: String(req.body?.documentType || 'SUPPORTING_DOCUMENT'),
          fileName: check.safeFileName,
          storageReference: `private://services/${id}/${Date.now()}_${check.safeFileName}`,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          contentBase64: req.file.buffer.toString('base64'),
          uploadedBy: req.authUser!.userId,
        })
        .returning({
          id: studentServiceDocuments.id,
          fileName: studentServiceDocuments.fileName,
          mimeType: studentServiceDocuments.mimeType,
          fileSize: studentServiceDocuments.fileSize,
          uploadedAt: studentServiceDocuments.uploadedAt,
        });
      res.status(201).json({ document: created });
    } catch (error) {
      console.error('Upload service doc error:', error);
      res.status(500).json({ error: 'Failed to upload supporting document.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 3. Internship Tracking & Staff Verification
// ---------------------------------------------------------------------------

const createInternshipSchema = z.object({
  organization: z.string().min(2).max(160),
  internshipTitle: z.string().min(3).max(160),
  internshipType: z.enum(['SUMMER', 'WINTER', 'INDUSTRIAL', 'RESEARCH', 'VIRTUAL']).default('SUMMER'),
  mode: z.enum(['ONSITE', 'REMOTE', 'HYBRID']).default('HYBRID'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  duration: z.string().min(2).max(60),
  domain: z.string().min(2).max(100),
  role: z.string().min(2).max(120),
  supervisorName: z.string().max(120).optional().nullable(),
  description: z.string().max(1500).optional().nullable(),
  offerLetterRef: z.string().max(240).optional().nullable(),
  completionCertRef: z.string().max(240).optional().nullable(),
});

router.post('/internships', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const parsed = createInternshipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid internship details.' });
      return;
    }
    if (parsed.data.startDate > parsed.data.endDate) {
      res.status(400).json({ error: 'Internship start date cannot be after end date.' });
      return;
    }

    const [st] = await db.select().from(students).where(eq(students.userId, req.authUser!.userId));
    if (!st) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const [created] = await db
      .insert(studentInternships)
      .values({
        studentId: st.id,
        departmentId: st.departmentId,
        ...parsed.data,
        verificationStatus: 'SUBMITTED',
      })
      .returning();

    await writeServiceAudit({
      recordType: 'INTERNSHIP',
      recordId: created.id,
      action: 'SUBMITTED',
      newValue: created,
      reason: `Student submitted internship record at ${created.organization}`,
      actor: { userId: req.authUser!.userId, email: req.authUser!.email, role: 'STUDENT' },
    });

    res.status(201).json({ internship: created });
  } catch (error) {
    console.error('Create internship error:', error);
    res.status(500).json({ error: 'Failed to submit internship record.' });
  }
});

router.post(
  '/internships/:id/verify',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const status = String(req.body?.status || '').toUpperCase();
      const remarks = String(req.body?.remarks || '').trim();
      if (!['UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'COMPLETED'].includes(status)) {
        res.status(400).json({ error: 'Invalid verification status.' });
        return;
      }

      const [existing] = await db.select().from(studentInternships).where(eq(studentInternships.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Internship record not found.' });
        return;
      }
      if (!(await canStaffManageStudentRecord(req.authUser!, existing.studentId))) {
        res.status(403).json({
          error: 'Forbidden: You can only verify internships for students in your assigned sections.',
        });
        return;
      }

      const [updated] = await db
        .update(studentInternships)
        .set({
          verificationStatus: status,
          verificationRemarks: remarks || null,
          verifiedBy: req.authUser!.userId,
          verifiedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(studentInternships.id, id))
        .returning();

      await writeServiceAudit({
        recordType: 'INTERNSHIP',
        recordId: updated.id,
        action: `VERIFY_${status}`,
        previousValue: { verificationStatus: existing.verificationStatus },
        newValue: { verificationStatus: status, remarks },
        reason: remarks || `Internship marked ${status}`,
        actor: { userId: req.authUser!.userId, email: req.authUser!.email, role: req.authUser!.primaryRole },
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, existing.studentId));
      if (st?.userId) {
        await createNotification({
          userId: st.userId,
          title: `Internship ${status} — ${existing.organization}`,
          message: remarks || `Your internship "${existing.internshipTitle}" is now ${status}.`,
          category: 'STUDENT_SERVICES',
        });
      }

      res.json({ internship: updated });
    } catch (error) {
      console.error('Verify internship error:', error);
      res.status(500).json({ error: 'Failed to verify internship.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. Technical & Globalisation Certifications + Staff Verification
// ---------------------------------------------------------------------------

const createCertificationSchema = z.object({
  certificateName: z.string().min(3).max(180),
  issuingOrganization: z.string().min(2).max(160),
  category: z.enum(['TECHNICAL', 'GLOBALISATION', 'CLOUD', 'AI_ML', 'WORKSHOP', 'OTHER']).default('TECHNICAL'),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expiryDate: z.string().optional().nullable(),
  credentialId: z.string().max(120).optional().nullable(),
  verificationUrl: z.string().max(300).optional().nullable(),
  documentReference: z.string().max(240).optional().nullable(),
  description: z.string().max(1000).optional().nullable(),
});

router.post('/certifications', requireAuth, requireRoles('STUDENT'), async (req: AuthRequest, res) => {
  try {
    const parsed = createCertificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid certification details.' });
      return;
    }

    const [st] = await db.select().from(students).where(eq(students.userId, req.authUser!.userId));
    if (!st) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    const [created] = await db
      .insert(studentCertifications)
      .values({
        studentId: st.id,
        departmentId: st.departmentId,
        ...parsed.data,
        verificationStatus: 'PENDING_VERIFICATION',
      })
      .returning();

    await writeServiceAudit({
      recordType: 'CERTIFICATION',
      recordId: created.id,
      action: 'SUBMITTED',
      newValue: created,
      reason: `Student submitted ${created.category} certification: ${created.certificateName}`,
      actor: { userId: req.authUser!.userId, email: req.authUser!.email, role: 'STUDENT' },
    });

    res.status(201).json({ certification: created });
  } catch (error) {
    console.error('Create certification error:', error);
    res.status(500).json({ error: 'Failed to submit certification.' });
  }
});

router.post(
  '/certifications/:id/verify',
  requireAuth,
  requireRoles('MENTOR', 'HOD', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const status = String(req.body?.status || '').toUpperCase();
      const remarks = String(req.body?.remarks || '').trim();
      if (!['VERIFIED', 'REJECTED', 'EXPIRED'].includes(status)) {
        res.status(400).json({ error: 'Invalid certification status.' });
        return;
      }

      const [existing] = await db.select().from(studentCertifications).where(eq(studentCertifications.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Certification record not found.' });
        return;
      }
      if (!(await canStaffManageStudentRecord(req.authUser!, existing.studentId))) {
        res.status(403).json({
          error: 'Forbidden: You can only verify certifications for students in your assigned sections.',
        });
        return;
      }

      const [updated] = await db
        .update(studentCertifications)
        .set({
          verificationStatus: status,
          verificationRemarks: remarks || null,
          verifiedBy: req.authUser!.userId,
          verifiedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(studentCertifications.id, id))
        .returning();

      await writeServiceAudit({
        recordType: 'CERTIFICATION',
        recordId: updated.id,
        action: `VERIFY_${status}`,
        previousValue: { verificationStatus: existing.verificationStatus },
        newValue: { verificationStatus: status, remarks },
        reason: remarks || `Certification marked ${status}`,
        actor: { userId: req.authUser!.userId, email: req.authUser!.email, role: req.authUser!.primaryRole },
      });

      const [st] = await db.select({ userId: students.userId }).from(students).where(eq(students.id, existing.studentId));
      if (st?.userId) {
        await createNotification({
          userId: st.userId,
          title: `Certification ${status} — ${existing.certificateName}`,
          message: remarks || `Your certification from ${existing.issuingOrganization} is now ${status}.`,
          category: 'STUDENT_SERVICES',
        });
      }

      res.json({ certification: updated });
    } catch (error) {
      console.error('Verify certification error:', error);
      res.status(500).json({ error: 'Failed to verify certification.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. Reports Export & Audit Logs
// ---------------------------------------------------------------------------

router.get('/reports', requireAuth, requireRoles('MENTOR', 'HOD', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const type = String(req.query.type || 'internships').toLowerCase();
    const format = String(req.query.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
    const rows: Array<Record<string, unknown>> = [];

    const ctx = req.authUser!;
    const isDeptWide = hasAnyRole(ctx.roles, ['ADMIN', 'HOD']);
    const mentorSectionIds = new Set((ctx.mentorAssignedSections ?? []).map((s) => s.sectionId));

    if (type === 'certifications') {
      const list = await db
        .select({
          sectionId: students.sectionId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          certificateName: studentCertifications.certificateName,
          issuingOrganization: studentCertifications.issuingOrganization,
          category: studentCertifications.category,
          issueDate: studentCertifications.issueDate,
          credentialId: studentCertifications.credentialId,
          verificationStatus: studentCertifications.verificationStatus,
        })
        .from(studentCertifications)
        .innerJoin(students, eq(studentCertifications.studentId, students.id))
        .orderBy(asc(students.registerNumber));
      for (const c of list) {
        if (!isDeptWide && !mentorSectionIds.has(c.sectionId)) continue;
        rows.push({
          Register_Number: sanitizeSpreadsheetCell(c.registerNumber),
          Student_Name: sanitizeSpreadsheetCell(c.studentName),
          Certificate: sanitizeSpreadsheetCell(c.certificateName),
          Issuer: sanitizeSpreadsheetCell(c.issuingOrganization),
          Category: sanitizeSpreadsheetCell(c.category),
          Issue_Date: c.issueDate,
          Credential_ID: sanitizeSpreadsheetCell(c.credentialId || ''),
          Status: sanitizeSpreadsheetCell(c.verificationStatus),
        });
      }
    } else {
      const list = await db
        .select({
          sectionId: students.sectionId,
          registerNumber: students.registerNumber,
          studentName: students.fullName,
          organization: studentInternships.organization,
          internshipTitle: studentInternships.internshipTitle,
          internshipType: studentInternships.internshipType,
          mode: studentInternships.mode,
          startDate: studentInternships.startDate,
          endDate: studentInternships.endDate,
          domain: studentInternships.domain,
          verificationStatus: studentInternships.verificationStatus,
        })
        .from(studentInternships)
        .innerJoin(students, eq(studentInternships.studentId, students.id))
        .orderBy(asc(students.registerNumber));
      for (const i of list) {
        if (!isDeptWide && !mentorSectionIds.has(i.sectionId)) continue;
        rows.push({
          Register_Number: sanitizeSpreadsheetCell(i.registerNumber),
          Student_Name: sanitizeSpreadsheetCell(i.studentName),
          Organization: sanitizeSpreadsheetCell(i.organization),
          Title: sanitizeSpreadsheetCell(i.internshipTitle),
          Type: sanitizeSpreadsheetCell(i.internshipType),
          Mode: sanitizeSpreadsheetCell(i.mode),
          Start_Date: i.startDate,
          End_Date: i.endDate,
          Domain: sanitizeSpreadsheetCell(i.domain),
          Status: sanitizeSpreadsheetCell(i.verificationStatus),
        });
      }
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'StudentServices');
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="studsrm-services-${type}.csv"`);
      res.send(XLSX.utils.sheet_to_csv(ws));
      return;
    }
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="studsrm-services-${type}.xlsx"`);
    res.send(buf);
  } catch (error) {
    console.error('Student services report error:', error);
    res.status(500).json({ error: 'Failed to export student services report.' });
  }
});

router.get('/audit-logs', requireAuth, requireRoles('HOD', 'ADMIN'), async (_req, res) => {
  try {
    const items = await db
      .select()
      .from(studentServiceAuditLogs)
      .orderBy(desc(studentServiceAuditLogs.performedAt))
      .limit(100);
    res.json({ items });
  } catch (error) {
    console.error('Student services audit logs error:', error);
    res.status(500).json({ error: 'Failed to load student services audit logs.' });
  }
});

export default router;
