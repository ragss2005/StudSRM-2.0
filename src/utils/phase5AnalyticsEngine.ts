// ---------------------------------------------------------------------------
// Phase 5 — Pure Analytics Engines (Zero DB Dependencies, Fully Unit-Tested)
// ---------------------------------------------------------------------------
// Covers:
//   1. Attendance Shortage Analysis + Skippable Classes + Rule-Based Projection
//   2. Placement Eligibility Engine (Admin-configured criteria, zero invented rules)
//   3. Transparent Configurable Student Development Scorecard (Advisory only)
//   4. Multi-Factor Explainable Academic Risk Engine (LOW | MODERATE | HIGH | CRITICAL)

export interface AttendanceShortageAnalytics {
  conductedClasses: number;
  attendedClasses: number;
  currentPercentage: number;
  minimumRequiredPercentage: number;
  isShortage: boolean;
  isWarning: boolean;
  classesNeededToReachThreshold: number | null;
  maxClassesCanMiss: number;
  remainingPlannedClasses: number;
  projectedPercentageAt90Percent: number;
  projectedPercentageAtCurrentRate: number;
  projectionNote: string;
}

/**
 * Calculates subject or overall attendance shortage math and transparent rule-based projections.
 * Projections are explicitly labeled as estimates and never mutate attendance records.
 */
export function computeAttendanceIntelligence(params: {
  conductedClasses: number;
  attendedClasses: number;
  minimumRequiredPercentage: number;
  warningThresholdPercentage?: number;
  estimatedRemainingClasses?: number;
}): AttendanceShortageAnalytics {
  const conducted = Math.max(0, Math.round(params.conductedClasses));
  const attended = Math.max(0, Math.min(conducted, Math.round(params.attendedClasses)));
  const minReq = Math.min(100, Math.max(1, params.minimumRequiredPercentage));
  const warnReq = Math.max(minReq, params.warningThresholdPercentage ?? minReq + 5);
  const remaining = Math.max(0, Math.round(params.estimatedRemainingClasses ?? 10));

  const currentPercentage =
    conducted === 0 ? 100 : Math.round((attended / conducted) * 1000) / 10;

  const targetFraction = minReq / 100;
  let classesNeeded: number | null = 0;
  let maxCanMiss = 0;

  if (conducted > 0 && currentPercentage < minReq) {
    if (targetFraction >= 1) {
      classesNeeded = null; // mathematically unreachable once a class is missed
    } else {
      const needed = Math.ceil((targetFraction * conducted - attended) / (1 - targetFraction));
      classesNeeded = Math.max(1, needed);
    }
    maxCanMiss = 0;
  } else if (conducted > 0) {
    classesNeeded = 0;
    // Max consecutive misses x such that attended / (conducted + x) >= targetFraction
    const maxTotal = Math.floor(attended / targetFraction);
    maxCanMiss = Math.max(0, maxTotal - conducted);
  }

  const futureTotal = conducted + remaining;
  const projected90Attended = attended + Math.round(remaining * 0.9);
  const projectedPercentageAt90Percent =
    futureTotal === 0 ? 100 : Math.round((projected90Attended / futureTotal) * 1000) / 10;

  const currentRate = conducted === 0 ? 1 : attended / conducted;
  const projectedCurrentAttended = attended + Math.round(remaining * currentRate);
  const projectedPercentageAtCurrentRate =
    futureTotal === 0 ? 100 : Math.round((projectedCurrentAttended / futureTotal) * 1000) / 10;

  const projectionNote =
    remaining > 0
      ? `Estimate: Attending 90% of the next ${remaining} classes projects ~${projectedPercentageAt90Percent}% attendance by semester end.`
      : 'No remaining sessions configured for projection.';

  return {
    conductedClasses: conducted,
    attendedClasses: attended,
    currentPercentage,
    minimumRequiredPercentage: minReq,
    isShortage: conducted > 0 && currentPercentage < minReq,
    isWarning: conducted > 0 && currentPercentage >= minReq && currentPercentage < warnReq,
    classesNeededToReachThreshold: classesNeeded,
    maxClassesCanMiss: maxCanMiss,
    remainingPlannedClasses: remaining,
    projectedPercentageAt90Percent,
    projectedPercentageAtCurrentRate,
    projectionNote,
  };
}

// ---------------------------------------------------------------------------
// 2. Placement Readiness Eligibility Engine
// ---------------------------------------------------------------------------

export interface PlacementCriteriaRule {
  id: string;
  companyName: string;
  roleTitle?: string | null;
  minimumCgpa: number;
  maximumActiveBacklogs: number;
  minimumAttendance: number;
  requiredCertifications: string[];
  requiredInternship: boolean;
  requiredGlobalisation?: boolean;
  eligibleBatches?: string[];
}

export interface StudentPlacementInput {
  studentId: string;
  registerNumber: string;
  fullName: string;
  batchName: string;
  sectionName: string;
  currentSemester: number;
  cgpa: number | null;
  activeBacklogs: number | null;
  attendancePercentage: number | null;
  verifiedInternshipsCount: number;
  verifiedCertifications: Array<{ name: string; provider: string; category: string }>;
  hasGlobalisationVerified: boolean;
}

export type PlacementEligibilityOutcome = 'ELIGIBLE' | 'CONDITIONAL' | 'NOT_ELIGIBLE';

export interface StudentPlacementEvaluation {
  studentId: string;
  registerNumber: string;
  fullName: string;
  batchName: string;
  sectionName: string;
  status: PlacementEligibilityOutcome;
  reasons: string[];
  missingData: string[];
  metrics: {
    cgpa: number | null;
    activeBacklogs: number | null;
    attendancePercentage: number | null;
    verifiedInternshipsCount: number;
    verifiedCertificationsCount: number;
    hasGlobalisationVerified: boolean;
  };
}

export function evaluateStudentPlacementEligibility(
  student: StudentPlacementInput,
  rule: PlacementCriteriaRule
): StudentPlacementEvaluation {
  const reasons: string[] = [];
  const missingData: string[] = [];

  if (rule.eligibleBatches && rule.eligibleBatches.length > 0 && !rule.eligibleBatches.includes(student.batchName)) {
    reasons.push(`Batch ${student.batchName} is outside configured eligible batches (${rule.eligibleBatches.join(', ')}).`);
  }

  if (student.cgpa === null || Number.isNaN(student.cgpa)) {
    missingData.push('Official or calculated CGPA not yet recorded.');
  } else if (student.cgpa < rule.minimumCgpa) {
    reasons.push(`CGPA ${student.cgpa.toFixed(2)} is below minimum required ${rule.minimumCgpa.toFixed(2)}.`);
  }

  if (student.activeBacklogs === null) {
    missingData.push('Semester backlog count unavailable.');
  } else if (student.activeBacklogs > rule.maximumActiveBacklogs) {
    reasons.push(`Active backlogs (${student.activeBacklogs}) exceed allowed maximum (${rule.maximumActiveBacklogs}).`);
  }

  if (student.attendancePercentage === null) {
    missingData.push('Attendance percentage not yet recorded.');
  } else if (student.attendancePercentage < rule.minimumAttendance) {
    reasons.push(`Attendance ${student.attendancePercentage.toFixed(1)}% is below required ${rule.minimumAttendance}%.`);
  }

  if (rule.requiredInternship && student.verifiedInternshipsCount < 1) {
    reasons.push('Requires at least 1 staff-verified completed internship.');
  }

  if (rule.requiredGlobalisation && !student.hasGlobalisationVerified) {
    reasons.push('Requires verified Globalisation certification.');
  }

  for (const reqCert of rule.requiredCertifications || []) {
    const needle = reqCert.trim().toLowerCase();
    if (!needle) continue;
    const matched = student.verifiedCertifications.some(
      (c) =>
        c.name.toLowerCase().includes(needle) ||
        c.provider.toLowerCase().includes(needle) ||
        c.category.toLowerCase().includes(needle)
    );
    if (!matched) {
      reasons.push(`Missing verified certification matching "${reqCert}".`);
    }
  }

  let status: PlacementEligibilityOutcome = 'ELIGIBLE';
  if (reasons.length > 0) {
    status = 'NOT_ELIGIBLE';
  } else if (missingData.length > 0) {
    status = 'CONDITIONAL';
  }

  return {
    studentId: student.studentId,
    registerNumber: student.registerNumber,
    fullName: student.fullName,
    batchName: student.batchName,
    sectionName: student.sectionName,
    status,
    reasons,
    missingData,
    metrics: {
      cgpa: student.cgpa,
      activeBacklogs: student.activeBacklogs,
      attendancePercentage: student.attendancePercentage,
      verifiedInternshipsCount: student.verifiedInternshipsCount,
      verifiedCertificationsCount: student.verifiedCertifications.length,
      hasGlobalisationVerified: student.hasGlobalisationVerified,
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Configurable Student Development Scorecard (Transparent & Advisory)
// ---------------------------------------------------------------------------

export interface ScorecardPolicyConfig {
  academicWeight: number; // e.g. 40
  attendanceWeight: number; // e.g. 25
  internshipWeight: number; // e.g. 20
  certificationWeight: number; // e.g. 15
  requiredCertificationsCount: number; // e.g. 2
  requiredInternshipsCount: number; // e.g. 1
}

export const DEFAULT_SCORECARD_POLICY: ScorecardPolicyConfig = {
  academicWeight: 40,
  attendanceWeight: 25,
  internshipWeight: 20,
  certificationWeight: 15,
  requiredCertificationsCount: 2,
  requiredInternshipsCount: 1,
};

export interface StudentScorecardBreakdown {
  totalScore: number;
  maxScore: number;
  components: {
    academic: { score: number; max: number; basis: string };
    attendance: { score: number; max: number; basis: string };
    internships: { score: number; max: number; basis: string };
    certifications: { score: number; max: number; basis: string };
  };
  disclaimer: string;
}

export function computeStudentDevelopmentScorecard(
  input: {
    cgpa: number | null;
    attendancePercentage: number | null;
    verifiedInternshipsCount: number;
    verifiedCertificationsCount: number;
  },
  policy: ScorecardPolicyConfig = DEFAULT_SCORECARD_POLICY
): StudentScorecardBreakdown {
  const cgpaRatio = input.cgpa !== null ? Math.min(1, Math.max(0, input.cgpa / 10)) : 0;
  const attRatio =
    input.attendancePercentage !== null
      ? Math.min(1, Math.max(0, input.attendancePercentage / 100))
      : 0;
  const internTarget = Math.max(1, policy.requiredInternshipsCount);
  const internRatio = Math.min(1, Math.max(0, input.verifiedInternshipsCount / internTarget));
  const certTarget = Math.max(1, policy.requiredCertificationsCount);
  const certRatio = Math.min(1, Math.max(0, input.verifiedCertificationsCount / certTarget));

  const academicScore = Math.round(cgpaRatio * policy.academicWeight * 10) / 10;
  const attendanceScore = Math.round(attRatio * policy.attendanceWeight * 10) / 10;
  const internshipScore = Math.round(internRatio * policy.internshipWeight * 10) / 10;
  const certScore = Math.round(certRatio * policy.certificationWeight * 10) / 10;

  const maxScore =
    policy.academicWeight +
    policy.attendanceWeight +
    policy.internshipWeight +
    policy.certificationWeight;
  const totalScore = Math.round((academicScore + attendanceScore + internshipScore + certScore) * 10) / 10;

  return {
    totalScore,
    maxScore,
    components: {
      academic: {
        score: academicScore,
        max: policy.academicWeight,
        basis: input.cgpa !== null ? `CGPA ${input.cgpa.toFixed(2)} / 10` : 'No CGPA recorded',
      },
      attendance: {
        score: attendanceScore,
        max: policy.attendanceWeight,
        basis:
          input.attendancePercentage !== null
            ? `${input.attendancePercentage.toFixed(1)}% attendance`
            : 'No attendance recorded',
      },
      internships: {
        score: internshipScore,
        max: policy.internshipWeight,
        basis: `${input.verifiedInternshipsCount} / ${internTarget} verified internship(s)`,
      },
      certifications: {
        score: certScore,
        max: policy.certificationWeight,
        basis: `${input.verifiedCertificationsCount} / ${certTarget} verified certification(s)`,
      },
    },
    disclaimer:
      'Advisory departmental development index based on configured weights; not an official university grade or placement decision.',
  };
}

// ---------------------------------------------------------------------------
// 4. Phase 5 Enhanced Explainable Academic Risk Classifier
// ---------------------------------------------------------------------------

export type Phase5RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface Phase5RiskAssessment {
  riskLevel: Phase5RiskLevel;
  score: number;
  factors: string[];
}

export function evaluatePhase5AcademicRisk(input: {
  attendancePercentage: number | null;
  minimumAttendanceThreshold?: number;
  cgpa: number | null;
  sgpaHistory: number[];
  averageInternalPercentage: number | null;
  activeBacklogs: number;
  missingSemesterResults: boolean;
  verifiedCertificationsCount: number;
}): Phase5RiskAssessment {
  const minAtt = input.minimumAttendanceThreshold ?? 75;
  const factors: string[] = [];
  let points = 0;

  if (input.attendancePercentage !== null) {
    if (input.attendancePercentage < minAtt - 10) {
      points += 40;
      factors.push(
        `Overall attendance (${input.attendancePercentage.toFixed(1)}%) is severely below ${minAtt}% threshold.`
      );
    } else if (input.attendancePercentage < minAtt) {
      points += 25;
      factors.push(
        `Overall attendance (${input.attendancePercentage.toFixed(1)}%) is below configured ${minAtt}% threshold.`
      );
    } else if (input.attendancePercentage < minAtt + 5) {
      points += 10;
      factors.push(
        `Attendance (${input.attendancePercentage.toFixed(1)}%) is within 5% warning margin of ${minAtt}%.`
      );
    }
  }

  if (input.activeBacklogs >= 2) {
    points += 35;
    factors.push(`Student has ${input.activeBacklogs} active subject backlogs.`);
  } else if (input.activeBacklogs === 1) {
    points += 20;
    factors.push('Student has 1 active subject backlog.');
  }

  if (input.cgpa !== null && input.cgpa < 6.0) {
    points += 25;
    factors.push(`Cumulative CGPA (${input.cgpa.toFixed(2)}) is below 6.00.`);
  } else if (input.cgpa !== null && input.cgpa < 7.0) {
    points += 10;
    factors.push(`Cumulative CGPA (${input.cgpa.toFixed(2)}) is below 7.00.`);
  }

  if (input.sgpaHistory.length >= 2) {
    const prev = input.sgpaHistory[input.sgpaHistory.length - 2];
    const curr = input.sgpaHistory[input.sgpaHistory.length - 1];
    if (prev - curr >= 0.75) {
      points += 20;
      factors.push(
        `Declining SGPA trend (${prev.toFixed(2)} -> ${curr.toFixed(2)}, drop of ${(prev - curr).toFixed(2)}).`
      );
    }
  }

  if (input.averageInternalPercentage !== null && input.averageInternalPercentage < 50) {
    points += 20;
    factors.push(
      `Average published internal marks (${input.averageInternalPercentage.toFixed(1)}%) below 50%.`
    );
  }

  if (input.missingSemesterResults) {
    points += 10;
    factors.push('Published semester results are missing for completed terms.');
  }

  let riskLevel: Phase5RiskLevel = 'LOW';
  if (points >= 65) riskLevel = 'CRITICAL';
  else if (points >= 40) riskLevel = 'HIGH';
  else if (points >= 20) riskLevel = 'MODERATE';

  return { riskLevel, score: points, factors };
}
