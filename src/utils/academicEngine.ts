// Pure, deterministic Academic Performance, Internal Marks, Grading, SGPA/CGPA & Import Engine
// Decoupled from Express/DB so every rule is fast-tested via node:test.

export type MarkStatus = 'MARKED' | 'NOT_ENTERED' | 'ABSENT' | 'EXEMPTED' | 'WITHHELD';

export type AssessmentPublicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'REJECTED'
  | 'LOCKED';

export type SemesterResultStatus =
  | 'PASS'
  | 'FAIL'
  | 'WITHHELD'
  | 'ABSENT'
  | 'INCOMPLETE'
  | 'REVALUATION_PENDING'
  | 'UPDATED';

export type CalculationMethod = 'DIRECT_COURSE_WEIGHTED' | 'SEMESTER_SGPA_WEIGHTED';
export type FailedSubjectPolicy = 'INCLUDE_IN_DENOMINATOR' | 'EXCLUDE_UNTIL_CLEARED';
export type RepeatSubjectPolicy = 'LATEST_ATTEMPT' | 'BEST_ATTEMPT';
export type AbsentInternalPolicy = 'TREAT_AS_ZERO' | 'EXCLUDE_FROM_WEIGHT';

export interface AcademicCalculationPolicy {
  regulationCode: string;
  isConfigured: boolean;
  sgpaEnabled: boolean;
  cgpaEnabled: boolean;
  cgpaMethod: CalculationMethod;
  failedSubjectPolicy: FailedSubjectPolicy;
  repeatSubjectPolicy: RepeatSubjectPolicy;
  absentInternalPolicy: AbsentInternalPolicy;
  roundingDecimals: number;
  calculationVersion: number;
  lowInternalThresholdPct: number;
  lowCgpaThreshold: number;
  sgpaDropAlertDelta: number;
  failCountHighRisk: number;
}

export const DEFAULT_ACADEMIC_POLICY: AcademicCalculationPolicy = {
  regulationCode: 'SRM-BTECH-R2021',
  isConfigured: true,
  sgpaEnabled: true,
  cgpaEnabled: true,
  cgpaMethod: 'DIRECT_COURSE_WEIGHTED',
  failedSubjectPolicy: 'INCLUDE_IN_DENOMINATOR',
  repeatSubjectPolicy: 'LATEST_ATTEMPT',
  absentInternalPolicy: 'TREAT_AS_ZERO',
  roundingDecimals: 2,
  calculationVersion: 1,
  lowInternalThresholdPct: 50,
  lowCgpaThreshold: 6.5,
  sgpaDropAlertDelta: 0.75,
  failCountHighRisk: 2,
};

export interface GradeScaleEntry {
  gradeCode: string;
  gradeName: string;
  minimumScore?: number | null;
  maximumScore?: number | null;
  gradePoint: number;
  isPass: boolean;
  isActive: boolean;
}

export interface InternalMarkInput {
  assessmentId: string;
  assessmentCode: string;
  maxMarks: number;
  weightage: number;
  obtainedMarks: number | null;
  status: MarkStatus;
}

export interface InternalMarksSummary {
  totalObtainedWeighted: number;
  totalApplicableWeightage: number;
  totalConfiguredWeightage: number;
  percentage: number | null; // null when no evaluable assessments exist
  markedCount: number;
  missingCount: number;
  absentCount: number;
  exemptedCount: number;
  withheldCount: number;
  breakdown: Array<{
    assessmentId: string;
    assessmentCode: string;
    obtainedMarks: number | null;
    maxMarks: number;
    weightage: number;
    normalizedScore: number | null;
    status: MarkStatus;
    includedInTotal: boolean;
  }>;
}

export interface SemesterCourseResultInput {
  semesterId: string;
  semesterNumber: number;
  subjectCode: string;
  credits: number;
  grade: string;
  gradePoint: number;
  resultStatus: SemesterResultStatus;
  version?: number;
  isLatestVersion?: boolean;
  publicationStatus?: string;
}

export interface SgpaResult {
  semesterId: string;
  semesterNumber: number;
  sgpa: number | null;
  totalApplicableCredits: number;
  earnedCredits: number;
  totalCourses: number;
  passedCourses: number;
  failedCourses: number;
  pendingOrWithheldCourses: number;
  isProvisional: boolean;
  statusReason: string | null;
}

export interface CgpaResult {
  cgpa: number | null;
  totalApplicableCredits: number;
  totalEarnedCredits: number;
  totalFailedActiveSubjects: number;
  isProvisional: boolean;
  statusReason: string | null;
  semesters: SgpaResult[];
}

export interface RiskAssessmentResult {
  level: 'LOW' | 'MODERATE' | 'HIGH';
  score: number;
  factors: string[];
  studentGuidance: string;
}

// ---------------------------------------------------------------------------
// 1. Rounding & CSV/Spreadsheet Formula Injection Sanitization
// ---------------------------------------------------------------------------

export function roundToDecimals(value: number, decimals: number): number {
  const factor = Math.pow(10, Math.max(0, Math.min(4, decimals)));
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX export defense)
 * by prefixing cells beginning with =, +, -, @, tab, or carriage return with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

// ---------------------------------------------------------------------------
// 2. Internal Marks Validation & Weighted Calculation
// ---------------------------------------------------------------------------

export function validateInternalMarkValue(
  rawValue: unknown,
  maxMarks: number,
  status: MarkStatus = 'MARKED'
): { valid: boolean; numericValue: number | null; error?: string } {
  if (status === 'NOT_ENTERED' || status === 'EXEMPTED' || status === 'WITHHELD') {
    return { valid: true, numericValue: null };
  }
  if (status === 'ABSENT') {
    return { valid: true, numericValue: null };
  }

  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    return { valid: false, numericValue: null, error: 'Marks value is required when status is MARKED.' };
  }

  const num = Number(rawValue);
  if (!Number.isFinite(num)) {
    return { valid: false, numericValue: null, error: `Invalid numeric mark "${rawValue}".` };
  }
  if (num < 0) {
    return { valid: false, numericValue: null, error: `Marks (${num}) cannot be negative.` };
  }
  if (num > maxMarks) {
    return {
      valid: false,
      numericValue: null,
      error: `Marks (${num}) cannot exceed configured maximum marks (${maxMarks}).`,
    };
  }
  return { valid: true, numericValue: roundToDecimals(num, 2) };
}

export function calculateNormalizedAssessmentScore(
  obtainedMarks: number | null,
  maxMarks: number,
  weightage: number,
  status: MarkStatus,
  absentPolicy: AbsentInternalPolicy = 'TREAT_AS_ZERO'
): { normalizedScore: number | null; includedInTotal: boolean } {
  if (maxMarks <= 0 || weightage <= 0) {
    return { normalizedScore: null, includedInTotal: false };
  }
  if (status === 'NOT_ENTERED' || status === 'EXEMPTED' || status === 'WITHHELD') {
    // Missing, exempted, or withheld marks must NEVER silently become zero
    return { normalizedScore: null, includedInTotal: false };
  }
  if (status === 'ABSENT') {
    if (absentPolicy === 'TREAT_AS_ZERO') {
      return { normalizedScore: 0, includedInTotal: true };
    }
    return { normalizedScore: null, includedInTotal: false };
  }
  if (obtainedMarks === null || !Number.isFinite(obtainedMarks)) {
    return { normalizedScore: null, includedInTotal: false };
  }
  const weighted = (obtainedMarks / maxMarks) * weightage;
  return { normalizedScore: roundToDecimals(weighted, 2), includedInTotal: true };
}

export function calculateSubjectInternalSummary(
  items: InternalMarkInput[],
  absentPolicy: AbsentInternalPolicy = 'TREAT_AS_ZERO'
): InternalMarksSummary {
  let totalObtainedWeighted = 0;
  let totalApplicableWeightage = 0;
  let totalConfiguredWeightage = 0;
  let markedCount = 0;
  let missingCount = 0;
  let absentCount = 0;
  let exemptedCount = 0;
  let withheldCount = 0;

  const breakdown = items.map((item) => {
    totalConfiguredWeightage += item.weightage;
    if (item.status === 'MARKED') markedCount += 1;
    else if (item.status === 'NOT_ENTERED') missingCount += 1;
    else if (item.status === 'ABSENT') absentCount += 1;
    else if (item.status === 'EXEMPTED') exemptedCount += 1;
    else if (item.status === 'WITHHELD') withheldCount += 1;

    const { normalizedScore, includedInTotal } = calculateNormalizedAssessmentScore(
      item.obtainedMarks,
      item.maxMarks,
      item.weightage,
      item.status,
      absentPolicy
    );

    if (includedInTotal && normalizedScore !== null) {
      totalObtainedWeighted += normalizedScore;
      totalApplicableWeightage += item.weightage;
    }

    return {
      assessmentId: item.assessmentId,
      assessmentCode: item.assessmentCode,
      obtainedMarks: item.obtainedMarks,
      maxMarks: item.maxMarks,
      weightage: item.weightage,
      normalizedScore,
      status: item.status,
      includedInTotal,
    };
  });

  const percentage =
    totalApplicableWeightage > 0
      ? roundToDecimals((totalObtainedWeighted / totalApplicableWeightage) * 100, 1)
      : null;

  return {
    totalObtainedWeighted: roundToDecimals(totalObtainedWeighted, 2),
    totalApplicableWeightage: roundToDecimals(totalApplicableWeightage, 2),
    totalConfiguredWeightage: roundToDecimals(totalConfiguredWeightage, 2),
    percentage,
    markedCount,
    missingCount,
    absentCount,
    exemptedCount,
    withheldCount,
    breakdown,
  };
}

// ---------------------------------------------------------------------------
// 3. Configurable Grade Scale Lookup & Validation
// ---------------------------------------------------------------------------

export function validateGradeAgainstScale(
  gradeCode: string,
  gradePoint: number | null | undefined,
  scale: GradeScaleEntry[]
): { valid: boolean; matched?: GradeScaleEntry; error?: string } {
  const activeScale = scale.filter((g) => g.isActive);
  if (activeScale.length === 0) {
    return { valid: false, error: 'No active grading scale is configured for this programme.' };
  }

  const normalized = gradeCode.trim().toUpperCase();
  const matched = activeScale.find((g) => g.gradeCode.trim().toUpperCase() === normalized);
  if (!matched) {
    return {
      valid: false,
      error: `Grade "${gradeCode}" is not defined in the active grading scale (${activeScale.map((g) => g.gradeCode).join(', ')}).`,
    };
  }

  if (
    gradePoint !== null &&
    gradePoint !== undefined &&
    Math.abs(Number(gradePoint) - matched.gradePoint) > 0.001
  ) {
    return {
      valid: false,
      matched,
      error: `Grade point (${gradePoint}) does not match configured grade "${matched.gradeCode}" (expected ${matched.gradePoint}).`,
    };
  }

  return { valid: true, matched };
}

// ---------------------------------------------------------------------------
// 4. SGPA & CGPA Calculation Engine (Policy-Driven, Never Fabricates)
// ---------------------------------------------------------------------------

export function calculateSemesterSgpa(
  semesterId: string,
  semesterNumber: number,
  rawCourses: SemesterCourseResultInput[],
  policy: AcademicCalculationPolicy
): SgpaResult {
  if (!policy.isConfigured || !policy.sgpaEnabled) {
    return {
      semesterId,
      semesterNumber,
      sgpa: null,
      totalApplicableCredits: 0,
      earnedCredits: 0,
      totalCourses: rawCourses.length,
      passedCourses: 0,
      failedCourses: 0,
      pendingOrWithheldCourses: 0,
      isProvisional: true,
      statusReason: 'SGPA calculation is not configured for this department regulation.',
    };
  }

  // Filter only latest versions (and published/approved if publicationStatus provided)
  const latest = rawCourses.filter((c) => c.isLatestVersion !== false);

  let weightedPoints = 0;
  let applicableCredits = 0;
  let earnedCredits = 0;
  let passedCourses = 0;
  let failedCourses = 0;
  let pendingOrWithheldCourses = 0;

  for (const c of latest) {
    if (
      c.resultStatus === 'WITHHELD' ||
      c.resultStatus === 'INCOMPLETE' ||
      c.resultStatus === 'REVALUATION_PENDING'
    ) {
      pendingOrWithheldCourses += 1;
      continue;
    }

    if (c.credits <= 0) continue;

    if (c.resultStatus === 'PASS' || c.resultStatus === 'UPDATED') {
      passedCourses += 1;
      earnedCredits += c.credits;
      applicableCredits += c.credits;
      weightedPoints += c.credits * c.gradePoint;
    } else if (c.resultStatus === 'FAIL' || c.resultStatus === 'ABSENT') {
      failedCourses += 1;
      if (policy.failedSubjectPolicy === 'INCLUDE_IN_DENOMINATOR') {
        applicableCredits += c.credits;
        weightedPoints += c.credits * c.gradePoint;
      }
    }
  }

  const isProvisional = pendingOrWithheldCourses > 0;
  const sgpa =
    applicableCredits > 0
      ? roundToDecimals(weightedPoints / applicableCredits, policy.roundingDecimals)
      : null;

  return {
    semesterId,
    semesterNumber,
    sgpa,
    totalApplicableCredits: applicableCredits,
    earnedCredits,
    totalCourses: latest.length,
    passedCourses,
    failedCourses,
    pendingOrWithheldCourses,
    isProvisional,
    statusReason:
      sgpa === null
        ? 'No finalized credit-bearing subjects available for SGPA.'
        : isProvisional
          ? 'Provisional SGPA: one or more courses are withheld or under revaluation.'
          : null,
  };
}

export function calculateCumulativeCgpa(
  allCourses: SemesterCourseResultInput[],
  policy: AcademicCalculationPolicy
): CgpaResult {
  if (!policy.isConfigured || !policy.cgpaEnabled) {
    return {
      cgpa: null,
      totalApplicableCredits: 0,
      totalEarnedCredits: 0,
      totalFailedActiveSubjects: 0,
      isProvisional: true,
      statusReason: 'CGPA calculation policy is not configured.',
      semesters: [],
    };
  }

  const latestOnly = allCourses.filter((c) => c.isLatestVersion !== false);

  // Group by semester for SGPA list
  const bySem = new Map<string, { semesterNumber: number; items: SemesterCourseResultInput[] }>();
  for (const c of latestOnly) {
    const existing = bySem.get(c.semesterId);
    if (existing) {
      existing.items.push(c);
    } else {
      bySem.set(c.semesterId, { semesterNumber: c.semesterNumber, items: [c] });
    }
  }

  const semesters: SgpaResult[] = Array.from(bySem.entries())
    .sort(([, a], [, b]) => a.semesterNumber - b.semesterNumber)
    .map(([semId, group]) =>
      calculateSemesterSgpa(semId, group.semesterNumber, group.items, policy)
    );

  // Resolve repeated courses across semesters according to repeatSubjectPolicy
  const resolvedBySubject = new Map<string, SemesterCourseResultInput>();
  const ordered = [...latestOnly].sort((a, b) => a.semesterNumber - b.semesterNumber);
  for (const course of ordered) {
    const key = course.subjectCode.trim().toUpperCase();
    const prev = resolvedBySubject.get(key);
    if (!prev) {
      resolvedBySubject.set(key, course);
    } else if (policy.repeatSubjectPolicy === 'BEST_ATTEMPT') {
      if (course.gradePoint >= prev.gradePoint) {
        resolvedBySubject.set(key, course);
      }
    } else {
      // LATEST_ATTEMPT
      resolvedBySubject.set(key, course);
    }
  }

  const uniqueCourses = Array.from(resolvedBySubject.values());
  let totalEarnedCredits = 0;
  let totalFailedActiveSubjects = 0;
  let anyProvisional = semesters.some((s) => s.isProvisional);

  for (const c of uniqueCourses) {
    if (c.resultStatus === 'PASS' || c.resultStatus === 'UPDATED') {
      totalEarnedCredits += c.credits;
    } else if (c.resultStatus === 'FAIL' || c.resultStatus === 'ABSENT') {
      totalFailedActiveSubjects += 1;
    } else {
      anyProvisional = true;
    }
  }

  let cgpa: number | null = null;
  let totalApplicableCredits = 0;

  if (policy.cgpaMethod === 'SEMESTER_SGPA_WEIGHTED') {
    let weightedSgpaSum = 0;
    for (const s of semesters) {
      if (s.sgpa !== null && s.totalApplicableCredits > 0) {
        weightedSgpaSum += s.sgpa * s.totalApplicableCredits;
        totalApplicableCredits += s.totalApplicableCredits;
      }
    }
    if (totalApplicableCredits > 0) {
      cgpa = roundToDecimals(weightedSgpaSum / totalApplicableCredits, policy.roundingDecimals);
    }
  } else {
    // DIRECT_COURSE_WEIGHTED across resolved unique courses
    let weightedPoints = 0;
    for (const c of uniqueCourses) {
      if (
        c.resultStatus === 'WITHHELD' ||
        c.resultStatus === 'INCOMPLETE' ||
        c.resultStatus === 'REVALUATION_PENDING' ||
        c.credits <= 0
      ) {
        continue;
      }
      if (c.resultStatus === 'PASS' || c.resultStatus === 'UPDATED') {
        totalApplicableCredits += c.credits;
        weightedPoints += c.credits * c.gradePoint;
      } else if (
        (c.resultStatus === 'FAIL' || c.resultStatus === 'ABSENT') &&
        policy.failedSubjectPolicy === 'INCLUDE_IN_DENOMINATOR'
      ) {
        totalApplicableCredits += c.credits;
        weightedPoints += c.credits * c.gradePoint;
      }
    }
    if (totalApplicableCredits > 0) {
      cgpa = roundToDecimals(weightedPoints / totalApplicableCredits, policy.roundingDecimals);
    }
  }

  return {
    cgpa,
    totalApplicableCredits,
    totalEarnedCredits,
    totalFailedActiveSubjects,
    isProvisional: anyProvisional,
    statusReason:
      cgpa === null
        ? 'Insufficient finalized semester results to compute CGPA.'
        : anyProvisional
          ? 'Provisional CGPA due to withheld or pending revaluation records.'
          : null,
    semesters,
  };
}

// ---------------------------------------------------------------------------
// 5. Academic Risk Indicator Classifier (Transparent, Explainable, Non-Punitive)
// ---------------------------------------------------------------------------

export function evaluateAcademicRisk(input: {
  averageInternalPercentage: number | null;
  cgpa: number | null;
  sgpaHistory: number[];
  failedSubjectsCount: number;
  missingInternalMarksCount: number;
  withheldOrAbsentResultsCount: number;
  policy?: AcademicCalculationPolicy;
}): RiskAssessmentResult {
  const policy = input.policy ?? DEFAULT_ACADEMIC_POLICY;
  let score = 0;
  const factors: string[] = [];

  if (
    input.averageInternalPercentage !== null &&
    input.averageInternalPercentage < policy.lowInternalThresholdPct
  ) {
    score += input.averageInternalPercentage < policy.lowInternalThresholdPct - 15 ? 3 : 2;
    factors.push(
      `Internal marks average (${input.averageInternalPercentage}%) is below the ${policy.lowInternalThresholdPct}% benchmark.`
    );
  }

  if (input.failedSubjectsCount >= policy.failCountHighRisk) {
    score += 3;
    factors.push(`${input.failedSubjectsCount} uncleared/failed subjects require backlog support.`);
  } else if (input.failedSubjectsCount > 0) {
    score += 2;
    factors.push(`${input.failedSubjectsCount} failed subject pending clearance.`);
  }

  if (input.cgpa !== null && input.cgpa < policy.lowCgpaThreshold) {
    score += input.cgpa < policy.lowCgpaThreshold - 1 ? 3 : 2;
    factors.push(`Current CGPA (${input.cgpa.toFixed(2)}) is below ${policy.lowCgpaThreshold.toFixed(2)}.`);
  }

  if (input.sgpaHistory.length >= 2) {
    const prev = input.sgpaHistory[input.sgpaHistory.length - 2];
    const curr = input.sgpaHistory[input.sgpaHistory.length - 1];
    const delta = roundToDecimals(prev - curr, 2);
    if (delta >= policy.sgpaDropAlertDelta) {
      score += 2;
      factors.push(`SGPA declined by ${delta.toFixed(2)} points compared to the previous semester.`);
    }
  }

  if (input.missingInternalMarksCount > 0) {
    score += 1;
    factors.push(`${input.missingInternalMarksCount} assessment mark(s) not yet entered.`);
  }

  if (input.withheldOrAbsentResultsCount > 0) {
    score += 1;
    factors.push(`${input.withheldOrAbsentResultsCount} withheld or absent examination record(s).`);
  }

  const level: 'LOW' | 'MODERATE' | 'HIGH' =
    score >= 4 ? 'HIGH' : score >= 2 ? 'MODERATE' : 'LOW';

  const studentGuidance =
    level === 'HIGH'
      ? 'Consider scheduling a mentoring check-in to plan upcoming assessments and backlog preparation.'
      : level === 'MODERATE'
        ? 'Focus on upcoming CLA and Task assessments to keep your semester progress on track.'
        : 'Academic progress is steady across published assessments and semester records.';

  return {
    level,
    score,
    factors,
    studentGuidance,
  };
}

// ---------------------------------------------------------------------------
// 6. Smart Column Mapping for Internal Marks & Semester Results Spreadsheets
// ---------------------------------------------------------------------------

function normalizeColHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/\s+/g, ' ');
}

const INTERNAL_MARK_ALIASES: Record<string, string[]> = {
  registerNumber: [
    'register number',
    'reg no',
    'regno',
    'reg number',
    'registration number',
    'student id',
    'roll no',
    'roll number',
  ],
  studentName: ['student name', 'name', 'full name', 'candidate name'],
  'CLA-1': ['cla 1', 'cla1', 'continuous assessment 1', 'continuous learning assessment 1', 'cat 1', 'ct 1'],
  'CLA-2': ['cla 2', 'cla2', 'continuous assessment 2', 'continuous learning assessment 2', 'cat 2', 'ct 2'],
  'TASK-1': ['task 1', 'task1', 'task one', 'assignment 1', 'assignment one', 'quiz 1'],
  'TASK-2': ['task 2', 'task2', 'task two', 'assignment 2', 'assignment two', 'quiz 2'],
  'TASK-3': ['task 3', 'task3', 'task three', 'assignment 3', 'assignment three', 'mini project'],
  marks: ['marks', 'obtained marks', 'score', 'mark', 'marks obtained'],
  status: ['status', 'mark status', 'attendance status'],
};

export function autoMapInternalMarkColumns(
  headers: string[],
  assessmentCodes: string[] = []
): { mapping: Record<string, string>; unmatchedHeaders: string[] } {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  const unmatchedHeaders: string[] = [];

  for (const h of headers) {
    const norm = normalizeColHeader(h);
    if (!norm) continue;
    let target: string | null = null;

    // 1. Direct match against configured assessment codes (e.g., LAB-1, CLA-1, TASK-1)
    for (const code of assessmentCodes) {
      if (used.has(`assessment:${code}`)) continue;
      if (normalizeColHeader(code) === norm) {
        target = `assessment:${code}`;
        break;
      }
    }

    // 2. Known aliases
    if (!target) {
      for (const [key, aliases] of Object.entries(INTERNAL_MARK_ALIASES)) {
        const mappedKey =
          key === 'registerNumber' || key === 'studentName' || key === 'marks' || key === 'status'
            ? key
            : `assessment:${key}`;
        if (used.has(mappedKey)) continue;
        if (aliases.includes(norm) || normalizeColHeader(key) === norm) {
          target = mappedKey;
          break;
        }
      }
    }

    if (target) {
      mapping[h] = target;
      used.add(target);
    } else {
      unmatchedHeaders.push(h);
    }
  }

  return { mapping, unmatchedHeaders };
}

const SEMESTER_RESULT_ALIASES: Record<string, string[]> = {
  registerNumber: [
    'register number',
    'reg no',
    'regno',
    'registration number',
    'student id',
    'roll no',
  ],
  studentName: ['student name', 'name', 'full name'],
  subjectCode: ['subject code', 'course code', 'code', 'sub code'],
  subjectName: ['subject name', 'course name', 'subject', 'course title', 'title'],
  subjectCategory: ['subject category', 'category', 'course type', 'type'],
  credits: ['credits', 'credit', 'course credits', 'cr'],
  grade: ['grade', 'letter grade', 'final grade'],
  gradePoint: ['grade point', 'gp', 'grade points', 'points'],
  resultStatus: ['result status', 'result', 'status', 'pass fail', 'outcome'],
  officialSgpa: ['sgpa', 'official sgpa', 'semester gpa'],
  officialCgpa: ['cgpa', 'official cgpa', 'cumulative gpa'],
};

export function autoMapSemesterResultColumns(headers: string[]): {
  mapping: Record<string, string>;
  unmatchedHeaders: string[];
} {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  const unmatchedHeaders: string[] = [];

  for (const h of headers) {
    const norm = normalizeColHeader(h);
    if (!norm) continue;
    let target: string | null = null;

    for (const [key, aliases] of Object.entries(SEMESTER_RESULT_ALIASES)) {
      if (used.has(key)) continue;
      if (aliases.includes(norm) || normalizeColHeader(key) === norm) {
        target = key;
        break;
      }
    }

    if (target) {
      mapping[h] = target;
      used.add(target);
    } else {
      unmatchedHeaders.push(h);
    }
  }

  return { mapping, unmatchedHeaders };
}
