import { db } from '../db/index.ts';
import { auditLogs, notifications } from '../db/schema.ts';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'password_hash',
  'token',
  'tokenHash',
  'refreshToken',
  'accessToken',
  'secret',
]);

function sanitizeRecord(obj: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!obj) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export interface AuditEntryInput {
  actorUserId?: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  reason?: string | null;
  ipAddress?: string | null;
}

export async function writeAuditLog(entry: AuditEntryInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorUserId: entry.actorUserId ?? null,
      actorEmail: entry.actorEmail,
      actorRole: entry.actorRole,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      oldValuesJson: sanitizeRecord(entry.oldValues),
      newValuesJson: sanitizeRecord(entry.newValues),
      reason: entry.reason ?? null,
      ipAddress: entry.ipAddress ?? null,
    });
  } catch (error) {
    console.error('Failed to write audit log:', error);
  }
}

export async function createNotification(input: {
  userId: string;
  title: string;
  message: string;
  category?: string;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  actionUrl?: string | null;
}): Promise<void> {
  try {
    await db.insert(notifications).values({
      userId: input.userId,
      title: input.title,
      message: input.message,
      category: input.category ?? 'SYSTEM',
      relatedEntityType: input.relatedEntityType ?? null,
      relatedEntityId: input.relatedEntityId ?? null,
      actionUrl: input.actionUrl ?? null,
    });
  } catch (error) {
    console.error('Failed to create notification:', error);
  }
}
