import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canEditProtectedStudentIdentity,
  canImportIntoClass,
  canMutateStudentRecord,
  canReadStudentRecord,
  getDefaultDashboardPath,
  validatePasswordStrength,
  type AccessContext,
  type StudentScopeTarget,
} from './rbac';

const sampleStudentA: StudentScopeTarget = {
  id: 'stu-1',
  userId: 'user-stu-1',
  departmentId: 'dept-cse',
  batchId: 'batch-2024',
  sectionId: 'sec-a',
};

const sampleStudentB: StudentScopeTarget = {
  id: 'stu-2',
  userId: 'user-stu-2',
  departmentId: 'dept-cse',
  batchId: 'batch-2024',
  sectionId: 'sec-b',
};

test('student IDOR prevention: student can only read own profile, never another student', () => {
  const studentCtx: AccessContext = {
    userId: 'user-stu-1',
    roles: ['STUDENT'],
    studentId: 'stu-1',
  };

  assert.equal(canReadStudentRecord(studentCtx, sampleStudentA), true);
  assert.equal(canReadStudentRecord(studentCtx, sampleStudentB), false);
  assert.equal(canMutateStudentRecord(studentCtx, sampleStudentA), false);
  assert.equal(canEditProtectedStudentIdentity(studentCtx.roles), false);
});

test('mentor class isolation: mentor can read/mutate/import assigned section only', () => {
  const mentorCtx: AccessContext = {
    userId: 'user-mentor-1',
    roles: ['MENTOR', 'FACULTY'],
    mentorAssignedSections: [{ batchId: 'batch-2024', sectionId: 'sec-a' }],
  };

  assert.equal(canReadStudentRecord(mentorCtx, sampleStudentA), true);
  assert.equal(canMutateStudentRecord(mentorCtx, sampleStudentA), true);
  assert.equal(canImportIntoClass(mentorCtx, 'batch-2024', 'sec-a'), true);

  assert.equal(canReadStudentRecord(mentorCtx, sampleStudentB), false);
  assert.equal(canMutateStudentRecord(mentorCtx, sampleStudentB), false);
  assert.equal(canImportIntoClass(mentorCtx, 'batch-2024', 'sec-b'), false);
  assert.equal(canEditProtectedStudentIdentity(mentorCtx.roles), false);
});

test('HOD can view all students in own department but cannot mutate directly', () => {
  const hodCtx: AccessContext = {
    userId: 'user-hod',
    roles: ['HOD'],
    departmentId: 'dept-cse',
  };

  assert.equal(canReadStudentRecord(hodCtx, sampleStudentA), true);
  assert.equal(canReadStudentRecord(hodCtx, sampleStudentB), true);
  assert.equal(
    canReadStudentRecord(hodCtx, { ...sampleStudentA, departmentId: 'dept-ece' }),
    false
  );
  assert.equal(canMutateStudentRecord(hodCtx, sampleStudentA), false);
});

test('Admin has full access and protected identity edit privilege', () => {
  const adminCtx: AccessContext = {
    userId: 'user-admin',
    roles: ['ADMIN'],
  };
  assert.equal(canReadStudentRecord(adminCtx, sampleStudentB), true);
  assert.equal(canMutateStudentRecord(adminCtx, sampleStudentB), true);
  assert.equal(canImportIntoClass(adminCtx, 'batch-2024', 'sec-b'), true);
  assert.equal(canEditProtectedStudentIdentity(adminCtx.roles), true);
  assert.equal(getDefaultDashboardPath(['FACULTY', 'MENTOR']), '/mentor');
  assert.equal(getDefaultDashboardPath(['ADMIN']), '/admin');
});

test('password strength validation enforces complexity rules', () => {
  assert.equal(validatePasswordStrength('weak').valid, false);
  assert.equal(validatePasswordStrength('NoSpecial123').valid, false);
  assert.equal(validatePasswordStrength('StudSRM@2026').valid, true);
});
