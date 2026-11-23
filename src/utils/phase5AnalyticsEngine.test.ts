import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAttendanceIntelligence,
  computeStudentDevelopmentScorecard,
  evaluatePhase5AcademicRisk,
  evaluateStudentPlacementEligibility,
} from './phase5AnalyticsEngine';

test('computeAttendanceIntelligence calculates shortage recovery, skippable classes, and projections', () => {
  // 12 attended out of 20 = 60% -> to reach 75%, need (0.75*20 - 12)/(1 - 0.75) = 3 / 0.25 = 12 consecutive classes
  const shortage = computeAttendanceIntelligence({
    conductedClasses: 20,
    attendedClasses: 12,
    minimumRequiredPercentage: 75,
    estimatedRemainingClasses: 10,
  });
  assert.equal(shortage.currentPercentage, 60);
  assert.equal(shortage.isShortage, true);
  assert.equal(shortage.classesNeededToReachThreshold, 12);
  assert.equal(shortage.maxClassesCanMiss, 0);
  assert.equal(shortage.projectedPercentageAt90Percent, 70); // (12 + 9) / 30 = 70%

  // 18 attended out of 20 = 90% -> can miss floor(18/0.75) - 20 = 24 - 20 = 4 classes
  const safe = computeAttendanceIntelligence({
    conductedClasses: 20,
    attendedClasses: 18,
    minimumRequiredPercentage: 75,
    estimatedRemainingClasses: 10,
  });
  assert.equal(safe.isShortage, false);
  assert.equal(safe.classesNeededToReachThreshold, 0);
  assert.equal(safe.maxClassesCanMiss, 4);
});

test('evaluateStudentPlacementEligibility identifies eligible, conditional, and ineligible students with exact reasons', () => {
  const rule = {
    id: 'rule-1',
    companyName: 'Core Systems Corp',
    minimumCgpa: 7.5,
    maximumActiveBacklogs: 0,
    minimumAttendance: 75,
    requiredCertifications: ['AWS'],
    requiredInternship: true,
    requiredGlobalisation: false,
  };

  const eligible = evaluateStudentPlacementEligibility(
    {
      studentId: 's1',
      registerNumber: 'RA2411003050218',
      fullName: 'Raghunath Narayanan',
      batchName: '2024-2028',
      sectionName: 'A',
      currentSemester: 3,
      cgpa: 8.8,
      activeBacklogs: 0,
      attendancePercentage: 86,
      verifiedInternshipsCount: 1,
      verifiedCertifications: [{ name: 'AWS Cloud Practitioner', provider: 'AWS', category: 'CLOUD' }],
      hasGlobalisationVerified: true,
    },
    rule
  );
  assert.equal(eligible.status, 'ELIGIBLE');
  assert.equal(eligible.reasons.length, 0);

  const ineligible = evaluateStudentPlacementEligibility(
    {
      studentId: 's2',
      registerNumber: 'RA2411003050219',
      fullName: 'Test Student',
      batchName: '2024-2028',
      sectionName: 'A',
      currentSemester: 3,
      cgpa: 7.1,
      activeBacklogs: 1,
      attendancePercentage: 72,
      verifiedInternshipsCount: 0,
      verifiedCertifications: [],
      hasGlobalisationVerified: false,
    },
    rule
  );
  assert.equal(ineligible.status, 'NOT_ELIGIBLE');
  assert.equal(ineligible.reasons.length, 5);

  const conditional = evaluateStudentPlacementEligibility(
    {
      studentId: 's3',
      registerNumber: 'RA2411003050220',
      fullName: 'Missing CGPA Student',
      batchName: '2024-2028',
      sectionName: 'A',
      currentSemester: 3,
      cgpa: null,
      activeBacklogs: 0,
      attendancePercentage: 85,
      verifiedInternshipsCount: 1,
      verifiedCertifications: [{ name: 'AWS Solutions', provider: 'AWS', category: 'CLOUD' }],
      hasGlobalisationVerified: true,
    },
    rule
  );
  assert.equal(conditional.status, 'CONDITIONAL');
  assert.equal(conditional.missingData.length, 1);
});

test('computeStudentDevelopmentScorecard applies configurable weights transparently', () => {
  const card = computeStudentDevelopmentScorecard(
    {
      cgpa: 8.5,
      attendancePercentage: 80,
      verifiedInternshipsCount: 1,
      verifiedCertificationsCount: 2,
    },
    {
      academicWeight: 40,
      attendanceWeight: 25,
      internshipWeight: 20,
      certificationWeight: 15,
      requiredCertificationsCount: 2,
      requiredInternshipsCount: 1,
    }
  );
  assert.equal(card.maxScore, 100);
  // 8.5/10*40 = 34, 0.8*25 = 20, 1*20 = 20, 1*15 = 15 => 89
  assert.equal(card.totalScore, 89);
});

test('evaluatePhase5AcademicRisk classifies CRITICAL and explains contributing factors', () => {
  const risk = evaluatePhase5AcademicRisk({
    attendancePercentage: 62,
    minimumAttendanceThreshold: 75,
    cgpa: 5.8,
    sgpaHistory: [7.2, 5.8],
    averageInternalPercentage: 44,
    activeBacklogs: 2,
    missingSemesterResults: false,
    verifiedCertificationsCount: 0,
  });
  assert.equal(risk.riskLevel, 'CRITICAL');
  assert.ok(risk.factors.length >= 4);
});
