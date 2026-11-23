import crypto from 'crypto';

// Pure, deterministic OD Workflow, Subject-Wise Eligibility, Date Validation,
// Attendance Reconciliation & Private Document Security Engine

export type OdWorkflowStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'PENDING_MENTOR'
  | 'MENTOR_APPROVED'
  | 'PENDING_HOD'
  | 'HOD_APPROVED'
  | 'PENDING_FINAL_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'NEEDS_INFORMATION'
  | 'CANCELLED'
  | 'EXPIRED';

export type OdEligibilityStatus =
  | 'ELIGIBLE'
  | 'NOT_ELIGIBLE'
  | 'EXCEPTION_REQUIRED'
  | 'PENDING_DATA'
  | 'MANUAL_REVIEW_REQUIRED';

export type OdAttendanceTreatmentPolicy =
  | 'DO_NOT_MODIFY'
  | 'RECORD_OD_STATUS'
  | 'COUNT_AS_PRESENT_IF_ABSENT';

export interface OdPolicyConfig {
  minimumAttendancePercentage: number;
  mentorReviewRequired: boolean;
  hodReviewRequired: boolean;
  finalApprovalRequired: boolean;
  finalApproverRole: 'HOD' | 'ADMIN';
  exceptionWorkflowEnabled: boolean;
  odAttendancePolicy: OdAttendanceTreatmentPolicy;
  maxApplicationDays: number;
  advanceNoticeDays: number;
  allowPastDateRequests: boolean;
  partialDayEnabled: boolean;
  allowOverlappingApplications: boolean;
  requireSupportingDocument: boolean;
  policyVersion: number;
}

export const DEFAULT_OD_POLICY: OdPolicyConfig = {
  minimumAttendancePercentage: 75,
  mentorReviewRequired: true,
  hodReviewRequired: true,
  finalApprovalRequired: true,
  finalApproverRole: 'ADMIN',
  exceptionWorkflowEnabled: true,
  odAttendancePolicy: 'RECORD_OD_STATUS',
  maxApplicationDays: 7,
  advanceNoticeDays: 0,
  allowPastDateRequests: false,
  partialDayEnabled: true,
  allowOverlappingApplications: false,
  requireSupportingDocument: false,
  policyVersion: 1,
};

export interface SubjectAttendanceInput {
  subjectCode: string;
  subjectName: string;
  totalClasses: number;
  attendedClasses: number;
  percentage: number;
}

export interface SubjectEligibilitySnapshotItem {
  subjectCode: string;
  subjectName: string;
  totalClasses: number;
  attendedClasses: number;
  attendancePercentage: number;
  requiredPercentage: number;
  eligibilityStatus: 'ELIGIBLE' | 'BELOW_THRESHOLD' | 'NO_SESSIONS_YET';
}

export interface OdEligibilityEvaluation {
  eligibilityStatus: OdEligibilityStatus;
  requiredPercentage: number;
  subjectsBelowThreshold: string[];
  subjects: SubjectEligibilitySnapshotItem[];
  explanation: string;
  canSubmit: boolean;
  requiresExceptionRoute: boolean;
}

// ---------------------------------------------------------------------------
// 1. Date, Time & Overlap Validation
// ---------------------------------------------------------------------------

export function validateOdDateRange(input: {
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  todayIso?: string;
  policy?: OdPolicyConfig;
  existingRanges?: Array<{ startDate: string; endDate: string; status: string }>;
}): { valid: boolean; dayCount: number; errors: string[] } {
  const policy = input.policy ?? DEFAULT_OD_POLICY;
  const errors: string[] = [];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)) {
    return { valid: false, dayCount: 0, errors: ['Start date and end date must use YYYY-MM-DD format.'] };
  }

  const startMs = Date.parse(`${input.startDate}T00:00:00Z`);
  const endMs = Date.parse(`${input.endDate}T00:00:00Z`);

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { valid: false, dayCount: 0, errors: ['Invalid start or end calendar date.'] };
  }

  if (startMs > endMs) {
    errors.push('Start date cannot be after end date.');
  }

  const dayCount = Math.floor((endMs - startMs) / 86_400_000) + 1;
  if (dayCount > policy.maxApplicationDays) {
    errors.push(`OD duration (${dayCount} days) exceeds the maximum allowed ${policy.maxApplicationDays} days.`);
  }

  // Single-day time check
  if (input.startDate === input.endDate && input.startTime && input.endTime) {
    if (!policy.partialDayEnabled) {
      errors.push('Partial-day time-bounded OD requests are currently disabled by department policy.');
    } else if (input.startTime >= input.endTime) {
      errors.push('Start time must be earlier than end time for a single-day OD request.');
    }
  }

  // Past-date & advance-notice check
  const todayIso = input.todayIso ?? new Date().toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const daysUntilStart = Math.floor((startMs - todayMs) / 86_400_000);

  if (!policy.allowPastDateRequests && daysUntilStart < 0) {
    errors.push('Past-date OD applications are not permitted under current department policy.');
  }
  if (policy.advanceNoticeDays > 0 && daysUntilStart >= 0 && daysUntilStart < policy.advanceNoticeDays) {
    errors.push(`OD applications require at least ${policy.advanceNoticeDays} day(s) of advance notice.`);
  }

  // Overlap check against active/pending/approved applications
  if (!policy.allowOverlappingApplications && input.existingRanges && input.existingRanges.length > 0) {
    const activeStatuses = new Set([
      'SUBMITTED',
      'PENDING_MENTOR',
      'MENTOR_APPROVED',
      'PENDING_HOD',
      'HOD_APPROVED',
      'PENDING_FINAL_APPROVAL',
      'APPROVED',
      'NEEDS_INFORMATION',
    ]);
    for (const r of input.existingRanges) {
      if (!activeStatuses.has(r.status)) continue;
      if (input.startDate <= r.endDate && input.endDate >= r.startDate) {
        errors.push(`Selected dates overlap with an existing OD request (${r.startDate} to ${r.endDate}).`);
        break;
      }
    }
  }

  return { valid: errors.length === 0, dayCount: Math.max(0, dayCount), errors };
}

// ---------------------------------------------------------------------------
// 2. Subject-Wise Attendance Eligibility Engine (NEVER uses overall average!)
// ---------------------------------------------------------------------------

export function evaluateOdSubjectEligibility(
  subjectAttendance: SubjectAttendanceInput[],
  policy: OdPolicyConfig = DEFAULT_OD_POLICY
): OdEligibilityEvaluation {
  const required = policy.minimumAttendancePercentage;

  if (subjectAttendance.length === 0) {
    return {
      eligibilityStatus: 'PENDING_DATA',
      requiredPercentage: required,
      subjectsBelowThreshold: [],
      subjects: [],
      explanation:
        'No conducted attendance sessions were found for this semester yet. Application will be routed for manual mentor review.',
      canSubmit: true,
      requiresExceptionRoute: true,
    };
  }

  const subjects: SubjectEligibilitySnapshotItem[] = subjectAttendance.map((s) => {
    if (s.totalClasses <= 0) {
      return {
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        totalClasses: 0,
        attendedClasses: 0,
        attendancePercentage: 100,
        requiredPercentage: required,
        eligibilityStatus: 'NO_SESSIONS_YET',
      };
    }
    const eligible = s.percentage >= required;
    return {
      subjectCode: s.subjectCode,
      subjectName: s.subjectName,
      totalClasses: s.totalClasses,
      attendedClasses: s.attendedClasses,
      attendancePercentage: s.percentage,
      requiredPercentage: required,
      eligibilityStatus: eligible ? 'ELIGIBLE' : 'BELOW_THRESHOLD',
    };
  });

  const below = subjects.filter((s) => s.eligibilityStatus === 'BELOW_THRESHOLD');

  if (below.length === 0) {
    return {
      eligibilityStatus: 'ELIGIBLE',
      requiredPercentage: required,
      subjectsBelowThreshold: [],
      subjects,
      explanation: `Eligible: Every applicable subject meets or exceeds the required ${required}% attendance threshold.`,
      canSubmit: true,
      requiresExceptionRoute: false,
    };
  }

  const belowNames = below.map((b) => `${b.subjectCode} (${b.attendancePercentage}%)`);

  if (policy.exceptionWorkflowEnabled) {
    return {
      eligibilityStatus: 'EXCEPTION_REQUIRED',
      requiredPercentage: required,
      subjectsBelowThreshold: belowNames,
      subjects,
      explanation:
        'Your attendance is below the required threshold in one or more subjects. You may submit this application for mentor review.',
      canSubmit: true,
      requiresExceptionRoute: true,
    };
  }

  return {
    eligibilityStatus: 'NOT_ELIGIBLE',
    requiredPercentage: required,
    subjectsBelowThreshold: belowNames,
    subjects,
    explanation: `Ineligible: Attendance is below ${required}% in ${belowNames.join(', ')} and exception review is currently disabled by department policy.`,
    canSubmit: false,
    requiresExceptionRoute: false,
  };
}

// ---------------------------------------------------------------------------
// 3. Configurable Multi-Stage Approval Workflow State Machine
// ---------------------------------------------------------------------------

export function getInitialSubmissionStatus(policy: OdPolicyConfig): OdWorkflowStatus {
  if (policy.mentorReviewRequired) return 'PENDING_MENTOR';
  if (policy.hodReviewRequired) return 'PENDING_HOD';
  if (policy.finalApprovalRequired) return 'PENDING_FINAL_APPROVAL';
  return 'APPROVED';
}

export function getNextStatusOnApproval(
  currentStatus: OdWorkflowStatus,
  actorStage: 'MENTOR' | 'HOD' | 'FINAL',
  policy: OdPolicyConfig
): { ok: boolean; nextStatus?: OdWorkflowStatus; error?: string } {
  if (actorStage === 'MENTOR') {
    if (currentStatus !== 'PENDING_MENTOR') {
      return { ok: false, error: `Application is currently ${currentStatus} and not awaiting Mentor approval.` };
    }
    if (policy.hodReviewRequired) return { ok: true, nextStatus: 'PENDING_HOD' };
    if (policy.finalApprovalRequired) return { ok: true, nextStatus: 'PENDING_FINAL_APPROVAL' };
    return { ok: true, nextStatus: 'APPROVED' };
  }

  if (actorStage === 'HOD') {
    if (currentStatus !== 'PENDING_HOD') {
      return { ok: false, error: `Application is currently ${currentStatus} and not awaiting HOD approval.` };
    }
    if (policy.finalApprovalRequired && policy.finalApproverRole !== 'HOD') {
      return { ok: true, nextStatus: 'PENDING_FINAL_APPROVAL' };
    }
    return { ok: true, nextStatus: 'APPROVED' };
  }

  if (actorStage === 'FINAL') {
    if (currentStatus !== 'PENDING_FINAL_APPROVAL') {
      return {
        ok: false,
        error: `Application is currently ${currentStatus} and not awaiting Final Approval.`,
      };
    }
    return { ok: true, nextStatus: 'APPROVED' };
  }

  return { ok: false, error: 'Unsupported approval stage.' };
}

export function canTransitionOdWorkflow(
  current: OdWorkflowStatus,
  action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'REQUEST_INFO' | 'RESPOND' | 'CANCEL'
): boolean {
  switch (action) {
    case 'SUBMIT':
      return current === 'DRAFT';
    case 'APPROVE':
    case 'REJECT':
    case 'REQUEST_INFO':
      return (
        current === 'PENDING_MENTOR' ||
        current === 'PENDING_HOD' ||
        current === 'PENDING_FINAL_APPROVAL'
      );
    case 'RESPOND':
      return current === 'NEEDS_INFORMATION';
    case 'CANCEL':
      return (
        current === 'DRAFT' ||
        current === 'SUBMITTED' ||
        current === 'PENDING_MENTOR' ||
        current === 'PENDING_HOD' ||
        current === 'PENDING_FINAL_APPROVAL' ||
        current === 'NEEDS_INFORMATION'
      );
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// 4. OD-to-Attendance Reconciliation Rule (NEVER overwrites QR PRESENT!)
// ---------------------------------------------------------------------------

export function determineOdAttendanceReconciliation(
  existingStatus: string | null,
  existingSource: string | null,
  policy: OdAttendanceTreatmentPolicy
): {
  shouldUpdate: boolean;
  newStatus: string | null;
  reason: string;
} {
  if (policy === 'DO_NOT_MODIFY') {
    return {
      shouldUpdate: false,
      newStatus: existingStatus,
      reason: 'Department OD policy is set to DO_NOT_MODIFY; attendance record unchanged.',
    };
  }

  // Mandatory safeguard: NEVER overwrite genuine QR-marked PRESENT attendance!
  if (existingStatus === 'PRESENT' && existingSource === 'QR_SCAN') {
    return {
      shouldUpdate: false,
      newStatus: existingStatus,
      reason: 'Preserved genuine QR-scanned PRESENT attendance record.',
    };
  }

  if (existingStatus === 'PRESENT') {
    return {
      shouldUpdate: false,
      newStatus: existingStatus,
      reason: 'Student is already marked PRESENT; preserved without overwriting with OD.',
    };
  }

  if (policy === 'RECORD_OD_STATUS') {
    return {
      shouldUpdate: true,
      newStatus: 'OD',
      reason: 'Applied configured department OD policy: recorded as separate OD status.',
    };
  }

  if (policy === 'COUNT_AS_PRESENT_IF_ABSENT') {
    return {
      shouldUpdate: true,
      newStatus: 'OD',
      reason: 'Recorded approved OD status (counted as present under Phase 2 OD attendance calculation policy).',
    };
  }

  return { shouldUpdate: false, newStatus: existingStatus, reason: 'No policy match.' };
}

// ---------------------------------------------------------------------------
// 5. Private Document Validation & Short-Lived Signed Access Token
// ---------------------------------------------------------------------------

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export function validatePrivateDocumentUpload(
  originalName: string,
  mimeType: string,
  sizeBytes: number,
  maxSizeMb = 10
): { valid: boolean; safeFileName: string; error?: string } {
  const safeFileName = originalName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 140);

  const ext = safeFileName.toLowerCase().split('.').pop() || '';
  const allowedExts = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp']);

  if (!allowedExts.has(ext) || !ALLOWED_DOC_MIMES.has(mimeType.toLowerCase())) {
    return {
      valid: false,
      safeFileName,
      error: 'Unsupported document format. Only PDF, PNG, JPG, and WEBP files are accepted.',
    };
  }

  if (sizeBytes <= 0 || sizeBytes > maxSizeMb * 1024 * 1024) {
    return {
      valid: false,
      safeFileName,
      error: `Document size must be between 1 byte and ${maxSizeMb} MB.`,
    };
  }

  return { valid: true, safeFileName };
}

export function createSignedDocumentToken(
  documentId: string,
  userId: string,
  secret: string,
  ttlSeconds = 300,
  nowMs = Date.now()
): string {
  const exp = nowMs + ttlSeconds * 1000;
  const payload = Buffer.from(JSON.stringify({ docId: documentId, uid: userId, exp })).toString(
    'base64url'
  );
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedDocumentToken(
  token: string,
  expectedDocId: string,
  secret: string,
  nowMs = Date.now()
): { valid: boolean; userId?: string; error?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, error: 'Malformed document access token.' };
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, error: 'Invalid document access signature.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      docId: string;
      uid: string;
      exp: number;
    };
    if (parsed.docId !== expectedDocId) {
      return { valid: false, error: 'Document token does not match requested file.' };
    }
    if (nowMs > parsed.exp) {
      return { valid: false, error: 'Temporary document link has expired. Please reload.' };
    }
    return { valid: true, userId: parsed.uid };
  } catch {
    return { valid: false, error: 'Corrupted document access token.' };
  }
}
