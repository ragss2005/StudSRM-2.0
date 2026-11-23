import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  faculty,
  facultyAssignments,
  mentorAssignments,
  roles,
  students,
  userRoles,
  users,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifyAccessToken } from './crypto.ts';
import {
  getPrimaryRole,
  hasAnyRole,
  type AccessContext,
  type RoleName,
} from '../utils/rbac.ts';

export interface AuthenticatedUser extends AccessContext {
  email: string;
  accountStatus: string;
  emailVerified: boolean;
  primaryRole: RoleName;
  facultyId?: string | null;
  fullName?: string;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export async function loadUserAuthContext(userId: string): Promise<AuthenticatedUser | null> {
  const [userRow] = await db.select().from(users).where(eq(users.id, userId));
  if (!userRow) return null;

  const roleRows = await db
    .select({ roleName: roles.roleName })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userRow.id));

  const roleList = roleRows.map((r) => r.roleName as RoleName);
  const effectiveRoles: RoleName[] = roleList.length ? roleList : ['STUDENT'];

  const [studentRow] = await db
    .select({
      id: students.id,
      departmentId: students.departmentId,
      fullName: students.fullName,
    })
    .from(students)
    .where(eq(students.userId, userRow.id));

  const [facultyRow] = await db
    .select({
      id: faculty.id,
      departmentId: faculty.departmentId,
      fullName: faculty.fullName,
    })
    .from(faculty)
    .where(eq(faculty.userId, userRow.id));

  let mentorSections: Array<{ batchId: string; sectionId: string }> = [];
  let facultySections: Array<{ batchId: string; sectionId: string }> = [];

  if (facultyRow) {
    const mRows = await db
      .select({ batchId: mentorAssignments.batchId, sectionId: mentorAssignments.sectionId })
      .from(mentorAssignments)
      .where(eq(mentorAssignments.mentorId, facultyRow.id));
    mentorSections = mRows;

    const fRows = await db
      .select({ batchId: facultyAssignments.batchId, sectionId: facultyAssignments.sectionId })
      .from(facultyAssignments)
      .where(eq(facultyAssignments.facultyId, facultyRow.id));
    facultySections = fRows;
  }

  return {
    userId: userRow.id,
    email: userRow.email,
    accountStatus: userRow.accountStatus,
    emailVerified: userRow.emailVerified,
    roles: effectiveRoles,
    primaryRole: getPrimaryRole(effectiveRoles),
    studentId: studentRow?.id ?? null,
    facultyId: facultyRow?.id ?? null,
    departmentId: facultyRow?.departmentId ?? studentRow?.departmentId ?? null,
    fullName: facultyRow?.fullName ?? studentRow?.fullName ?? userRow.email.split('@')[0],
    mentorAssignedSections: mentorSections,
    facultyAssignedSections: facultySections,
  };
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Authentication token is missing.' });
      return;
    }

    // 1. Try StudSRM JWT access token first
    const jwtPayload = verifyAccessToken(token);
    if (jwtPayload) {
      const ctx = await loadUserAuthContext(jwtPayload.sub);
      if (!ctx) {
        res.status(401).json({ error: 'Account no longer exists.' });
        return;
      }
      if (ctx.accountStatus !== 'ACTIVE') {
        res.status(403).json({
          error: `Account is currently ${ctx.accountStatus.replace(/_/g, ' ')}.`,
        });
        return;
      }
      req.authUser = ctx;
      next();
      return;
    }

    // 2. Fallback: verify Firebase ID token (for Google Sign-In sessions)
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const email = decoded.email?.toLowerCase();
      if (!email) {
        res.status(401).json({ error: 'Invalid Firebase identity token.' });
        return;
      }
      const [userRow] = await db.select().from(users).where(eq(users.email, email));
      if (!userRow) {
        res.status(403).json({
          error: 'No provisioned StudSRM account matches this Google email address.',
        });
        return;
      }
      if (userRow.accountStatus !== 'ACTIVE') {
        res.status(403).json({
          error: `Account is currently ${userRow.accountStatus.replace(/_/g, ' ')}.`,
        });
        return;
      }
      const ctx = await loadUserAuthContext(userRow.id);
      if (!ctx) {
        res.status(401).json({ error: 'Unauthorized.' });
        return;
      }
      req.authUser = ctx;
      next();
      return;
    } catch {
      res.status(401).json({ error: 'Session expired or invalid access token.' });
      return;
    }
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({ error: 'Authentication verification failed.' });
  }
}

export function requireRoles(...allowed: RoleName[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!hasAnyRole(req.authUser.roles, allowed)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowed.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}
