import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoMapInternalMarkColumns,
  autoMapSemesterResultColumns,
  calculateCumulativeCgpa,
  calculateNormalizedAssessmentScore,
  calculateSemesterSgpa,
  calculateSubjectInternalSummary,
  DEFAULT_ACADEMIC_POLICY,
  evaluateAcademicRisk,
  sanitizeSpreadsheetCell,
  validateGradeAgainstScale,
  validateInternalMarkValue,
  type GradeScaleEntry,
} from './academicEngine';

const SAMPLE_GRADE_SCALE: GradeScaleEntry[] = [
  { gradeCode: 'O', gradeName: 'Outstanding', gradePoint: 10, isPass: true, isActive: true },
  { gradeCode: 'A+', gradeName: 'Excellent', gradePoint: 9, isPass: true, isActive: true },
  { gradeCode: 'A', gradeName: 'Very Good', gradePoint: 8, isPass: true, isActive: true },
  { gradeCode: 'B+', gradeName: 'Good', gradePoint: 7, isPass: true, isActive: true },
  { gradeCode: 'B', gradeName: 'Above Average', gradePoint: 6, isPass: true, isActive: true },
  { gradeCode: 'C', gradeName: 'Average', gradePoint: 5, isPass: true, isActive: true },
  { gradeCode: 'F', gradeName: 'Fail', gradePoint: 0, isPass: false, isActive: true },
];

test('validateInternalMarkValue rejects negative and out-of-bounds marks while distinguishing missing from zero', () => {
  assert.equal(validateInternalMarkValue(-1, 30, 'MARKED').valid, false);
  assert.equal(validateInternalMarkValue(31, 30, 'MARKED').valid, false);
  assert.equal(validateInternalMarkValue('abc', 30, 'MARKED').valid, false);
  assert.equal(validateInternalMarkValue('', 30, 'MARKED').valid, false);

  const zero = validateInternalMarkValue(0, 30, 'MARKED');
  assert.equal(zero.valid, true);
  assert.equal(zero.numericValue, 0);

  const missing = validateInternalMarkValue(null, 30, 'NOT_ENTERED');
  assert.equal(missing.valid, true);
  assert.equal(missing.numericValue, null);
});

test('weighted internal marks calculation excludes NOT_ENTERED and EXEMPTED without turning them into zero', () => {
  const cla1 = calculateNormalizedAssessmentScore(24, 30, 20, 'MARKED');
  assert.equal(cla1.includedInTotal, true);
  assert.equal(cla1.normalizedScore, 16);

  const missing = calculateNormalizedAssessmentScore(null, 30, 20, 'NOT_ENTERED');
  assert.equal(missing.includedInTotal, false);
  assert.equal(missing.normalizedScore, null);

  const summary = calculateSubjectInternalSummary(
    [
      { assessmentId: '1', assessmentCode: 'CLA-1', maxMarks: 30, weightage: 20, obtainedMarks: 24, status: 'MARKED' },
      { assessmentId: '2', assessmentCode: 'CLA-2', maxMarks: 30, weightage: 20, obtainedMarks: null, status: 'NOT_ENTERED' },
      { assessmentId: '3', assessmentCode: 'TASK-1', maxMarks: 10, weightage: 10, obtainedMarks: 9, status: 'MARKED' },
      { assessmentId: '4', assessmentCode: 'TASK-2', maxMarks: 10, weightage: 10, obtainedMarks: null, status: 'ABSENT' },
    ],
    'TREAT_AS_ZERO'
  );

  // Applicable weightage = 20 (CLA-1) + 10 (TASK-1) + 10 (TASK-2 ABSENT=0) = 40; CLA-2 NOT_ENTERED excluded
  assert.equal(summary.totalApplicableWeightage, 40);
  assert.equal(summary.totalObtainedWeighted, 25); // 16 + 9 + 0
  assert.equal(summary.percentage, 62.5);
  assert.equal(summary.missingCount, 1);
  assert.equal(summary.absentCount, 1);
});

test('grade scale validation enforces configured grade-to-grade-point mapping', () => {
  const ok = validateGradeAgainstScale('A+', 9, SAMPLE_GRADE_SCALE);
  assert.equal(ok.valid, true);
  assert.equal(ok.matched?.gradePoint, 9);

  const mismatch = validateGradeAgainstScale('A+', 8, SAMPLE_GRADE_SCALE);
  assert.equal(mismatch.valid, false);

  const unknown = validateGradeAgainstScale('Z', 4, SAMPLE_GRADE_SCALE);
  assert.equal(unknown.valid, false);
});

test('SGPA and CGPA calculations handle credits, failures, withheld results, repeat attempts, and unconfigured guard', () => {
  // Unconfigured policy must never fabricate a number
  const unconfigured = calculateSemesterSgpa(
    'sem-1',
    1,
    [{ semesterId: 'sem-1', semesterNumber: 1, subjectCode: 'CS101', credits: 4, grade: 'A', gradePoint: 8, resultStatus: 'PASS' }],
    { ...DEFAULT_ACADEMIC_POLICY, isConfigured: false }
  );
  assert.equal(unconfigured.sgpa, null);

  // Standard SGPA: (4*9 + 3*8 + 3*0) / (4+3+3) = 60 / 10 = 6.00 (with failed included in denominator)
  const sgpaWithFail = calculateSemesterSgpa(
    'sem-1',
    1,
    [
      { semesterId: 'sem-1', semesterNumber: 1, subjectCode: 'CS101', credits: 4, grade: 'A+', gradePoint: 9, resultStatus: 'PASS' },
      { semesterId: 'sem-1', semesterNumber: 1, subjectCode: 'CS102', credits: 3, grade: 'A', gradePoint: 8, resultStatus: 'PASS' },
      { semesterId: 'sem-1', semesterNumber: 1, subjectCode: 'CS103', credits: 3, grade: 'F', gradePoint: 0, resultStatus: 'FAIL' },
      { semesterId: 'sem-1', semesterNumber: 1, subjectCode: 'CS104', credits: 3, grade: 'W', gradePoint: 0, resultStatus: 'WITHHELD' },
    ],
    DEFAULT_ACADEMIC_POLICY
  );
  assert.equal(sgpaWithFail.sgpa, 6);
  assert.equal(sgpaWithFail.earnedCredits, 7);
  assert.equal(sgpaWithFail.isProvisional, true);

  // CGPA with repeat attempt clearing CS103 in Sem 2 (LATEST_ATTEMPT replaces F with B+ = 7)
  const cgpa = calculateCumulativeCgpa(
    [
      { semesterId: 'sem-1', semesterNumber: 1, subjectCode: 'CS101', credits: 4, grade: 'A+', gradePoint: 9, resultStatus: 'PASS' },
      { semesterId: 'sem-1', semesterNumber: 1, subjectCode: 'CS103', credits: 3, grade: 'F', gradePoint: 0, resultStatus: 'FAIL' },
      { semesterId: 'sem-2', semesterNumber: 2, subjectCode: 'CS103', credits: 3, grade: 'B+', gradePoint: 7, resultStatus: 'PASS' },
      { semesterId: 'sem-2', semesterNumber: 2, subjectCode: 'CS201', credits: 3, grade: 'O', gradePoint: 10, resultStatus: 'PASS' },
    ],
    DEFAULT_ACADEMIC_POLICY
  );
  // Unique courses: CS101(4*9=36) + CS103(3*7=21) + CS201(3*10=30) = 87 / 10 = 8.70
  assert.equal(cgpa.cgpa, 8.7);
  assert.equal(cgpa.totalEarnedCredits, 10);
  assert.equal(cgpa.totalFailedActiveSubjects, 0);
});

test('smart column mapping and spreadsheet formula sanitization protect imports and exports', () => {
  const internalMap = autoMapInternalMarkColumns(
    ['Reg No', 'Student Name', 'Continuous Assessment 1', 'CLA-2', 'Task One', 'Assignment 2', 'Unknown Col'],
    ['CLA-1', 'CLA-2', 'TASK-1', 'TASK-2']
  );
  assert.equal(internalMap.mapping['Reg No'], 'registerNumber');
  assert.equal(internalMap.mapping['Continuous Assessment 1'], 'assessment:CLA-1');
  assert.equal(internalMap.mapping['Task One'], 'assessment:TASK-1');
  assert.deepEqual(internalMap.unmatchedHeaders, ['Unknown Col']);

  const semMap = autoMapSemesterResultColumns([
    'Registration Number',
    'Course Code',
    'Subject Name',
    'Credits',
    'Letter Grade',
    'GP',
    'Result Status',
  ]);
  assert.equal(semMap.mapping['Registration Number'], 'registerNumber');
  assert.equal(semMap.mapping['Course Code'], 'subjectCode');
  assert.equal(semMap.mapping['Letter Grade'], 'grade');
  assert.equal(semMap.mapping['GP'], 'gradePoint');

  assert.equal(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(sanitizeSpreadsheetCell('+2+3'), "'+2+3");
  assert.equal(sanitizeSpreadsheetCell('RA2411003050218'), 'RA2411003050218');
});

test('academic risk classifier explains contributing factors transparently', () => {
  const highRisk = evaluateAcademicRisk({
    averageInternalPercentage: 42,
    cgpa: 5.8,
    sgpaHistory: [7.4, 6.2],
    failedSubjectsCount: 2,
    missingInternalMarksCount: 1,
    withheldOrAbsentResultsCount: 0,
  });
  assert.equal(highRisk.level, 'HIGH');
  assert.ok(highRisk.factors.length >= 3);

  const lowRisk = evaluateAcademicRisk({
    averageInternalPercentage: 84,
    cgpa: 8.9,
    sgpaHistory: [8.7, 9.1],
    failedSubjectsCount: 0,
    missingInternalMarksCount: 0,
    withheldOrAbsentResultsCount: 0,
  });
  assert.equal(lowRisk.level, 'LOW');
  assert.equal(lowRisk.factors.length, 0);
});
