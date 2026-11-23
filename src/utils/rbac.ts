export type RoleName = 'STUDENT' | 'FACULTY' | 'MENTOR' | 'HOD' | 'ADMIN';

export const ALL_ROLES: RoleName[] = ['STUDENT', 'FACULTY', 'MENTOR', 'HOD', 'ADMIN'];

export const ROLE_PRIORITY: Record<RoleName, number> = {
  ADMIN: 5,
  HOD: 4,
  MENTOR: 3,
  FACULTY: 2,
  STUDENT: 1,
};

export function getPrimaryRole(roles: RoleName[]): RoleName {
  if (!roles.length) return 'STUDENT';
  return [...roles].sort((a, b) => ROLE_PRIORITY[b] - ROLE_PRIORITY[a])[0];
}

export function hasAnyRole(userRoles: RoleName[], allowed: RoleName[]): boolean {
  return userRoles.some((r) => allowed.includes(r));
}

export function getDefaultDashboardPath(roles: RoleName[]): string {
  const primary = getPrimaryRole(roles);
  switch (primary) {
    case 'ADMIN':
      return '/admin';
    case 'HOD':
      return '/hod';
    case 'MENTOR':
      return '/mentor';
    case 'FACULTY':
      return '/faculty';
    case 'STUDENT':
    default:
      return '/student';
  }
}

export interface AccessContext {
  userId: string;
  roles: RoleName[];
  studentId?: string | null;
  departmentId?: string | null;
  mentorAssignedSections?: Array<{ batchId: string; sectionId: string }>;
  facultyAssignedSections?: Array<{ batchId: string; sectionId: string }>;
}

export interface StudentScopeTarget {
  id: string;
  userId?: string | null;
  departmentId: string;
  batchId: string;
  sectionId: string;
}

export function canReadStudentRecord(ctx: AccessContext, student: StudentScopeTarget): boolean {
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (hasAnyRole(ctx.roles, ['HOD'])) {
    if (!ctx.departmentId) return true;
    return ctx.departmentId === student.departmentId;
  }
  if (hasAnyRole(ctx.roles, ['MENTOR'])) {
    const allowed = ctx.mentorAssignedSections ?? [];
    if (allowed.some((a) => a.batchId === student.batchId && a.sectionId === student.sectionId)) {
      return true;
    }
  }
  if (hasAnyRole(ctx.roles, ['FACULTY'])) {
    const allowed = ctx.facultyAssignedSections ?? [];
    if (allowed.some((a) => a.batchId === student.batchId && a.sectionId === student.sectionId)) {
      return true;
    }
  }
  if (hasAnyRole(ctx.roles, ['STUDENT'])) {
    return student.userId === ctx.userId || (Boolean(ctx.studentId) && ctx.studentId === student.id);
  }
  return false;
}

export function canMutateStudentRecord(ctx: AccessContext, student: StudentScopeTarget): boolean {
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (hasAnyRole(ctx.roles, ['MENTOR'])) {
    const allowed = ctx.mentorAssignedSections ?? [];
    return allowed.some((a) => a.batchId === student.batchId && a.sectionId === student.sectionId);
  }
  return false;
}

export function canEditProtectedStudentIdentity(roles: RoleName[]): boolean {
  return hasAnyRole(roles, ['ADMIN']);
}

export function canImportIntoClass(
  ctx: AccessContext,
  batchId: string,
  sectionId: string
): boolean {
  if (hasAnyRole(ctx.roles, ['ADMIN'])) return true;
  if (hasAnyRole(ctx.roles, ['MENTOR'])) {
    const allowed = ctx.mentorAssignedSections ?? [];
    return allowed.some((a) => a.batchId === batchId && a.sectionId === sectionId);
  }
  return false;
}

export interface PasswordStrengthResult {
  valid: boolean;
  errors: string[];
  score: number;
}

export function validatePasswordStrength(password: string): PasswordStrengthResult {
  const errors: string[] = [];
  let score = 0;
  if (password.length >= 8) score += 1;
  else errors.push('Password must be at least 8 characters long.');

  if (/[A-Z]/.test(password)) score += 1;
  else errors.push('Include at least one uppercase letter.');

  if (/[a-z]/.test(password)) score += 1;
  else errors.push('Include at least one lowercase letter.');

  if (/[0-9]/.test(password)) score += 1;
  else errors.push('Include at least one number.');

  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  else errors.push('Include at least one special character.');

  return {
    valid: errors.length === 0,
    errors,
    score,
  };
}
