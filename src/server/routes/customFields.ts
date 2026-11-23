import { Router } from 'express';
import { asc, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  studentCustomFields,
  studentCustomFieldValues,
  students,
} from '../../db/schema.ts';
import { getClientIp, requireAuth, requireRoles, type AuthRequest } from '../middleware.ts';
import { writeAuditLog } from '../audit.ts';
import { canReadStudentRecord } from '../../utils/rbac.ts';

const router = Router();

const customFieldSchema = z.object({
  fieldName: z.string().trim().min(2, 'Field name must be at least 2 characters.'),
  internalKey: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,48}$/, 'Internal key must be lowercase snake_case (e.g. bus_route).')
    .optional(),
  fieldType: z.enum(['TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'DROPDOWN', 'EMAIL', 'PHONE']),
  description: z.string().trim().optional(),
  isRequired: z.boolean().default(false),
  defaultValue: z.string().trim().optional(),
  dropdownOptions: z.array(z.string().trim().min(1)).optional(),
  visibility: z
    .enum(['ALL_AUTHORIZED', 'STUDENT_READABLE', 'MENTOR_AND_ABOVE', 'ADMIN_ONLY'])
    .default('ALL_AUTHORIZED'),
  applicableDepartmentId: z.string().uuid().nullable().optional(),
  applicableBatchId: z.string().uuid().nullable().optional(),
  applicableSectionId: z.string().uuid().nullable().optional(),
});

function slugifyKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const activeOnly = req.query.activeOnly === 'true';
    const items = activeOnly
      ? await db
          .select()
          .from(studentCustomFields)
          .where(eq(studentCustomFields.isActive, true))
          .orderBy(asc(studentCustomFields.fieldName))
      : await db.select().from(studentCustomFields).orderBy(asc(studentCustomFields.fieldName));

    // Attach value counts so UI clearly indicates dependent student records
    const counts = await db
      .select({
        fieldId: studentCustomFieldValues.fieldId,
        usageCount: count(),
      })
      .from(studentCustomFieldValues)
      .groupBy(studentCustomFieldValues.fieldId);

    const countMap = new Map(counts.map((c) => [c.fieldId, Number(c.usageCount)]));

    res.json({
      items: items.map((f) => ({
        ...f,
        dropdownOptions: (f.dropdownOptionsJson as string[] | null) ?? [],
        usageCount: countMap.get(f.id) ?? 0,
      })),
    });
  } catch (error) {
    console.error('List custom fields error:', error);
    res.status(500).json({ error: 'Failed to load custom field definitions.' });
  }
});

router.post(
  '/',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR', 'HOD'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = customFieldSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message });
        return;
      }

      const data = parsed.data;
      const internalKey = data.internalKey || slugifyKey(data.fieldName);
      if (!internalKey || !/^[a-z][a-z0-9_]*$/.test(internalKey)) {
        res.status(400).json({ error: 'Provide a valid field name starting with a letter.' });
        return;
      }

      if (data.fieldType === 'DROPDOWN' && (!data.dropdownOptions || data.dropdownOptions.length < 1)) {
        res.status(400).json({ error: 'Dropdown fields require at least one option.' });
        return;
      }

      const [created] = await db
        .insert(studentCustomFields)
        .values({
          fieldName: data.fieldName,
          internalKey,
          fieldType: data.fieldType,
          description: data.description || null,
          isRequired: data.isRequired,
          defaultValue: data.defaultValue || null,
          dropdownOptionsJson: data.dropdownOptions ?? null,
          visibility: data.visibility,
          applicableDepartmentId: data.applicableDepartmentId ?? null,
          applicableBatchId: data.applicableBatchId ?? null,
          applicableSectionId: data.applicableSectionId ?? null,
          isActive: true,
          createdBy: req.authUser!.userId,
        })
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'CUSTOM_FIELD_CREATED',
        entityType: 'CUSTOM_FIELD',
        entityId: created.id,
        newValues: {
          fieldName: created.fieldName,
          internalKey: created.internalKey,
          fieldType: created.fieldType,
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        field: {
          ...created,
          dropdownOptions: (created.dropdownOptionsJson as string[] | null) ?? [],
          usageCount: 0,
        },
      });
    } catch {
      res.status(409).json({ error: 'A custom field with this internal key already exists.' });
    }
  }
);

router.put(
  '/:id',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR', 'HOD'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const [existing] = await db
        .select()
        .from(studentCustomFields)
        .where(eq(studentCustomFields.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Custom field not found.' });
        return;
      }

      const updates: Partial<typeof studentCustomFields.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (req.body.fieldName) updates.fieldName = String(req.body.fieldName).trim();
      if (req.body.description !== undefined)
        updates.description = req.body.description ? String(req.body.description).trim() : null;
      if (req.body.isRequired !== undefined) updates.isRequired = Boolean(req.body.isRequired);
      if (req.body.defaultValue !== undefined)
        updates.defaultValue = req.body.defaultValue ? String(req.body.defaultValue).trim() : null;
      if (req.body.visibility) updates.visibility = String(req.body.visibility);
      if (Array.isArray(req.body.dropdownOptions)) {
        updates.dropdownOptionsJson = req.body.dropdownOptions;
      }

      const [updated] = await db
        .update(studentCustomFields)
        .set(updates)
        .where(eq(studentCustomFields.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: 'CUSTOM_FIELD_UPDATED',
        entityType: 'CUSTOM_FIELD',
        entityId: id,
        oldValues: { fieldName: existing.fieldName, isRequired: existing.isRequired },
        newValues: updates as Record<string, unknown>,
        ipAddress: getClientIp(req),
      });

      res.json({ field: updated });
    } catch (error) {
      console.error('Update custom field error:', error);
      res.status(500).json({ error: 'Failed to update custom field.' });
    }
  }
);

router.patch(
  '/:id/status',
  requireAuth,
  requireRoles('ADMIN', 'MENTOR', 'HOD'),
  async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id);
      const isActive = Boolean(req.body?.isActive);
      const [existing] = await db
        .select()
        .from(studentCustomFields)
        .where(eq(studentCustomFields.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Custom field not found.' });
        return;
      }

      const [updated] = await db
        .update(studentCustomFields)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(studentCustomFields.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.userId,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.primaryRole,
        action: isActive ? 'CUSTOM_FIELD_ACTIVATED' : 'CUSTOM_FIELD_DEACTIVATED',
        entityType: 'CUSTOM_FIELD',
        entityId: id,
        oldValues: { isActive: existing.isActive },
        newValues: { isActive },
        ipAddress: getClientIp(req),
      });

      res.json({ field: updated });
    } catch (error) {
      console.error('Toggle custom field status error:', error);
      res.status(500).json({ error: 'Failed to update field status.' });
    }
  }
);

router.get('/students/:studentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const studentId = String(req.params.studentId);
    const [student] = await db.select().from(students).where(eq(students.id, studentId));
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (!canReadStudentRecord(req.authUser!, student)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const defs = await db
      .select()
      .from(studentCustomFields)
      .where(eq(studentCustomFields.isActive, true))
      .orderBy(asc(studentCustomFields.fieldName));
    const vals = await db
      .select()
      .from(studentCustomFieldValues)
      .where(eq(studentCustomFieldValues.studentId, studentId));

    const valMap = new Map(vals.map((v) => [v.fieldId, v.valueText ?? '']));
    res.json({
      items: defs.map((d) => ({
        fieldId: d.id,
        fieldName: d.fieldName,
        internalKey: d.internalKey,
        fieldType: d.fieldType,
        isRequired: d.isRequired,
        dropdownOptions: (d.dropdownOptionsJson as string[] | null) ?? [],
        value: valMap.get(d.id) ?? d.defaultValue ?? '',
      })),
    });
  } catch (error) {
    console.error('Get custom field values error:', error);
    res.status(500).json({ error: 'Failed to load custom field values.' });
  }
});

export default router;
