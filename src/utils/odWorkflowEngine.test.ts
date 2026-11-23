import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionOdWorkflow,
  createSignedDocumentToken,
  DEFAULT_OD_POLICY,
  determineOdAttendanceReconciliation,
  evaluateOdSubjectEligibility,
  getInitialSubmissionStatus,
  getNextStatusOnApproval,
  validateOdDateRange,
  validatePrivateDocumentUpload,
  verifySignedDocumentToken,
} from './odWorkflowEngine';

test('OD date range validation catches inverted dates, past dates, partial-day time inversion, and overlaps', () => {
  const inverted = validateOdDateRange({
    startDate: '2026-12-10',
    endDate: '2026-12-08',
    todayIso: '2026-12-01',
  });
  assert.equal(inverted.valid, false);

  const past = validateOdDateRange({
    startDate: '2026-11-20',
    endDate: '2026-11-20',
    todayIso: '2026-12-01',
  });
  assert.equal(past.valid, false);

  const badTime = validateOdDateRange({
    startDate: '2026-12-05',
    endDate: '2026-12-05',
    startTime: '14:00',
    endTime: '10:00',
    todayIso: '2026-12-01',
  });
  assert.equal(badTime.valid, false);

  const overlap = validateOdDateRange({
    startDate: '2026-12-06',
    endDate: '2026-12-07',
    todayIso: '2026-12-01',
    existingRanges: [{ startDate: '2026-12-05', endDate: '2026-12-06', status: 'PENDING_MENTOR' }],
  });
  assert.equal(overlap.valid, false);

  const ok = validateOdDateRange({
    startDate: '2026-12-10',
    endDate: '2026-12-11',
    todayIso: '2026-12-01',
    existingRanges: [{ startDate: '2026-12-05', endDate: '2026-12-06', status: 'APPROVED' }],
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.dayCount, 2);
});

test('subject-wise OD eligibility enforces per-subject threshold instead of overall average', () => {
  // Overall average is (88+81+72+91)/4 = 83% (>=75%), yet Database Systems is 72% (<75%) -> EXCEPTION_REQUIRED!
  const result = evaluateOdSubjectEligibility([
    { subjectCode: 'CN', subjectName: 'Computer Networks', totalClasses: 25, attendedClasses: 22, percentage: 88 },
    { subjectCode: 'ML', subjectName: 'Machine Learning', totalClasses: 21, attendedClasses: 17, percentage: 81 },
    { subjectCode: 'DB', subjectName: 'Database Systems', totalClasses: 25, attendedClasses: 18, percentage: 72 },
    { subjectCode: 'OS', subjectName: 'Operating Systems', totalClasses: 22, attendedClasses: 20, percentage: 91 },
  ]);

  assert.equal(result.eligibilityStatus, 'EXCEPTION_REQUIRED');
  assert.equal(result.requiresExceptionRoute, true);
  assert.equal(result.canSubmit, true);
  assert.equal(result.subjectsBelowThreshold.length, 1);

  // When exception workflow disabled -> NOT_ELIGIBLE & blocked
  const blocked = evaluateOdSubjectEligibility(
    [{ subjectCode: 'DB', subjectName: 'Database Systems', totalClasses: 25, attendedClasses: 18, percentage: 72 }],
    { ...DEFAULT_OD_POLICY, exceptionWorkflowEnabled: false }
  );
  assert.equal(blocked.eligibilityStatus, 'NOT_ELIGIBLE');
  assert.equal(blocked.canSubmit, false);

  // All subjects >= 75% -> ELIGIBLE
  const eligible = evaluateOdSubjectEligibility([
    { subjectCode: 'CN', subjectName: 'Computer Networks', totalClasses: 20, attendedClasses: 16, percentage: 80 },
    { subjectCode: 'DB', subjectName: 'Database Systems', totalClasses: 20, attendedClasses: 15, percentage: 75 },
  ]);
  assert.equal(eligible.eligibilityStatus, 'ELIGIBLE');
  assert.equal(eligible.requiresExceptionRoute, false);
});

test('OD workflow state machine enforces stage order and configurable final approval', () => {
  assert.equal(getInitialSubmissionStatus(DEFAULT_OD_POLICY), 'PENDING_MENTOR');

  // HOD cannot jump ahead while PENDING_MENTOR
  assert.equal(getNextStatusOnApproval('PENDING_MENTOR', 'HOD', DEFAULT_OD_POLICY).ok, false);

  // Mentor -> PENDING_HOD -> HOD -> PENDING_FINAL_APPROVAL -> Final -> APPROVED
  const s1 = getNextStatusOnApproval('PENDING_MENTOR', 'MENTOR', DEFAULT_OD_POLICY);
  assert.equal(s1.ok, true);
  assert.equal(s1.nextStatus, 'PENDING_HOD');

  const s2 = getNextStatusOnApproval('PENDING_HOD', 'HOD', DEFAULT_OD_POLICY);
  assert.equal(s2.ok, true);
  assert.equal(s2.nextStatus, 'PENDING_FINAL_APPROVAL');

  const s3 = getNextStatusOnApproval('PENDING_FINAL_APPROVAL', 'FINAL', DEFAULT_OD_POLICY);
  assert.equal(s3.ok, true);
  assert.equal(s3.nextStatus, 'APPROVED');

  // If HOD is configured as final approver, HOD approval directly completes to APPROVED
  const hodFinal = getNextStatusOnApproval('PENDING_HOD', 'HOD', {
    ...DEFAULT_OD_POLICY,
    finalApproverRole: 'HOD',
  });
  assert.equal(hodFinal.nextStatus, 'APPROVED');

  // Already approved applications cannot be cancelled or approved again
  assert.equal(canTransitionOdWorkflow('APPROVED', 'CANCEL'), false);
  assert.equal(canTransitionOdWorkflow('APPROVED', 'APPROVE'), false);
});

test('OD attendance reconciliation never overwrites genuine QR-marked PRESENT attendance', () => {
  const qrPresent = determineOdAttendanceReconciliation('PRESENT', 'QR_SCAN', 'RECORD_OD_STATUS');
  assert.equal(qrPresent.shouldUpdate, false);
  assert.equal(qrPresent.newStatus, 'PRESENT');

  const absent = determineOdAttendanceReconciliation('ABSENT', 'MANUAL', 'RECORD_OD_STATUS');
  assert.equal(absent.shouldUpdate, true);
  assert.equal(absent.newStatus, 'OD');

  const doNotMod = determineOdAttendanceReconciliation('ABSENT', 'MANUAL', 'DO_NOT_MODIFY');
  assert.equal(doNotMod.shouldUpdate, false);
});

test('private document validation and signed short-lived access tokens work securely', () => {
  assert.equal(validatePrivateDocumentUpload('invite.pdf', 'application/pdf', 1024).valid, true);
  assert.equal(validatePrivateDocumentUpload('malware.exe', 'application/x-msdownload', 1024).valid, false);
  assert.equal(validatePrivateDocumentUpload('huge.pdf', 'application/pdf', 20 * 1024 * 1024, 10).valid, false);

  const secret = 'test-private-doc-secret-key-0123456789';
  const now = 1_700_000_000_000;
  const tok = createSignedDocumentToken('doc-123', 'user-1', secret, 60, now);

  assert.equal(verifySignedDocumentToken(tok, 'doc-123', secret, now + 30_000).valid, true);
  assert.equal(verifySignedDocumentToken(tok, 'doc-999', secret, now + 30_000).valid, false);
  assert.equal(verifySignedDocumentToken(tok, 'doc-123', secret, now + 90_000).valid, false);
});
