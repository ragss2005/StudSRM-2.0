import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Award,
  BookOpen,
  Calculator,
  CheckCircle2,
  FileWarning,
  Send,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../../services/api';
import { StatusText } from '../../components/StatusText';

interface InternalAssessmentRow {
  assessmentId: string;
  assessmentCode: string;
  assessmentName: string;
  assessmentType: string;
  maxMarks: number;
  weightage: number;
  assessmentDate: string | null;
  publicationStatus: string;
  markId: string | null;
  obtainedMarks: number | null;
  normalizedScore: number | null;
  status: string;
}

interface InternalSubjectGroup {
  subjectCode: string;
  subjectName: string;
  semesterId: string;
  semesterNumber: number;
  academicYear: string;
  assessments: InternalAssessmentRow[];
  summary: {
    totalObtainedWeighted: number;
    totalApplicableWeightage: number;
    totalConfiguredWeightage: number;
    percentage: number | null;
    markedCount: number;
    missingCount: number;
    absentCount: number;
    exemptedCount: number;
    withheldCount: number;
  };
}

interface SemesterCourseRow {
  id: string;
  subjectCode: string;
  subjectName: string;
  subjectCategory: string;
  credits: number;
  grade: string;
  gradePoint: number;
  resultStatus: string;
  sourceType: string;
  publicationStatus: string;
  version: number;
}

interface SemesterSummary {
  semesterId: string;
  semesterNumber: number;
  academicYear: string;
  examinationSession: string;
  sgpa: number | null;
  officialSgpa: number | null;
  totalApplicableCredits: number;
  earnedCredits: number;
  totalCourses: number;
  passedCourses: number;
  failedCourses: number;
  pendingOrWithheldCourses: number;
  isProvisional: boolean;
  statusReason: string | null;
  courses: SemesterCourseRow[];
}

interface StudentAcademicProfile {
  student: {
    id: string;
    registerNumber: string;
    fullName: string;
    departmentCode: string;
    programmeCode: string;
    programmeName: string;
    batchName: string;
    sectionName: string;
    currentSemester: number;
  };
  policy: {
    regulationCode: string;
    cgpaMethod: string;
    failedSubjectPolicy: string;
    repeatSubjectPolicy: string;
    absentInternalPolicy: string;
    roundingDecimals: number;
    calculationVersion: number;
    studentDiscrepancyEnabled: boolean;
  };
  internalMarks: {
    averagePercentage: number | null;
    totalSubjects: number;
    missingMarksCount: number;
    subjects: InternalSubjectGroup[];
  };
  semesterResults: {
    calculatedCgpa: number | null;
    officialCgpa: number | null;
    isProvisional: boolean;
    statusReason: string | null;
    totalApplicableCredits: number;
    totalEarnedCredits: number;
    activeBacklogs: number;
    semesters: SemesterSummary[];
    gradeDistribution: Array<{ grade: string; count: number }>;
  };
  risk: {
    level: 'LOW' | 'MODERATE' | 'HIGH';
    score: number;
    factors: string[];
    studentGuidance: string;
  };
  calculationHistory: Array<{
    id: string;
    academicYear: string;
    calculationType: string;
    calculatedValue: number | null;
    officialValue: number | null;
    totalCredits: number;
    earnedCredits: number;
    isProvisional: boolean;
    calculationVersion: number;
    gradingPolicyVersion: string;
    source: string;
    calculatedAt: string;
  }>;
}

interface DiscrepancyRow {
  id: string;
  semesterId: string;
  academicYear: string;
  subjectCode: string;
  subjectName: string;
  requestType: string;
  description: string;
  status: string;
  reviewComment: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

function StudentAcademicsNav({ active }: { active: 'overview' | 'internals' | 'results' | 'discrepancies' }) {
  const tabs = [
    { key: 'overview', label: 'Overview & Trends', to: '/student/academics' },
    { key: 'internals', label: 'Internal Marks (CLA & Tasks)', to: '/student/academics/internal-marks' },
    { key: 'results', label: 'Semester Results & SGPA/CGPA', to: '/student/academics/semester-results' },
    { key: 'discrepancies', label: 'Discrepancy Requests', to: '/student/academics/discrepancies' },
  ] as const;

  return (
    <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 pb-3">
      {tabs.map((t) => (
        <Link
          key={t.key}
          to={t.to}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            active === t.key
              ? 'bg-indigo-700 text-white dark:bg-indigo-600'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

function useStudentAcademics() {
  return useQuery({
    queryKey: ['academics', 'student'],
    queryFn: () =>
      apiFetch<{ profile: StudentAcademicProfile; discrepancies: DiscrepancyRow[] }>(
        '/academics/analytics/student'
      ),
  });
}

function formatMarkCell(status: string, obtained: number | null, maxMarks: number) {
  if (status === 'MARKED' && obtained !== null) {
    return `${obtained} / ${maxMarks}`;
  }
  if (status === 'ABSENT') return 'Absent';
  if (status === 'EXEMPTED') return 'Exempted';
  if (status === 'WITHHELD') return 'Withheld';
  return 'Not Entered';
}

// ---------------------------------------------------------------------------
// 1. STUDENT ACADEMICS OVERVIEW DASHBOARD
// ---------------------------------------------------------------------------

export function StudentAcademicsDashboardPage() {
  const { data, isLoading, error } = useStudentAcademics();

  if (isLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-64 bg-slate-200 dark:bg-slate-800 rounded-lg" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-800 dark:text-rose-200">
        Unable to load academic performance records right now.
      </div>
    );
  }

  const { profile, discrepancies } = data;
  const sgpaChartData = profile.semesterResults.semesters.map((s) => ({
    semester: `Sem ${s.semesterNumber}`,
    calculatedSgpa: s.sgpa,
    officialSgpa: s.officialSgpa,
  }));

  const internalChartData = profile.internalMarks.subjects.map((subj) => ({
    subject: subj.subjectCode,
    percentage: subj.summary.percentage ?? 0,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Academic Performance · {profile.policy.regulationCode}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Academic Performance &amp; GPA Insights
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 font-mono">
            {profile.student.registerNumber} · {profile.student.programmeCode} · Batch {profile.student.batchName} · Sem{' '}
            {profile.student.currentSemester} / Sec {profile.student.sectionName}
          </p>
        </div>
        <Link
          to="/student/academics/discrepancies"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <FileWarning className="w-3.5 h-3.5" />
          Report Mark Discrepancy
        </Link>
      </div>

      <StudentAcademicsNav active="overview" />

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>StudSRM Calculated CGPA</span>
            <Calculator className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {profile.semesterResults.calculatedCgpa !== null
              ? profile.semesterResults.calculatedCgpa.toFixed(profile.policy.roundingDecimals)
              : '—'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {profile.semesterResults.officialCgpa !== null
              ? `Official Imported CGPA: ${profile.semesterResults.officialCgpa.toFixed(2)}`
              : profile.semesterResults.isProvisional
                ? 'Provisional (pending/withheld course)'
                : `Policy v${profile.policy.calculationVersion} (${profile.policy.cgpaMethod.replace(/_/g, ' ')})`}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Published Internal Average</span>
            <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {profile.internalMarks.averagePercentage !== null
              ? `${profile.internalMarks.averagePercentage.toFixed(1)}%`
              : '—'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Across {profile.internalMarks.totalSubjects} published subjects
            {profile.internalMarks.missingMarksCount > 0
              ? ` · ${profile.internalMarks.missingMarksCount} not entered`
              : ''}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Credits Earned</span>
            <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {profile.semesterResults.totalEarnedCredits}
            <span className="text-base font-normal text-slate-400">
              {' '}
              / {profile.semesterResults.totalApplicableCredits}
            </span>
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Active backlogs:{' '}
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {profile.semesterResults.activeBacklogs}
            </span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Academic Standing</span>
            <TrendingUp className="w-4 h-4 text-slate-500" />
          </div>
          <div className="mt-2.5">
            <StatusText status={profile.risk.level} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
            {profile.risk.studentGuidance}
          </p>
        </div>
      </div>

      {/* Explainable Risk Factors (if any) */}
      {profile.risk.factors.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Transparent Academic Standing Notes
            </h2>
          </div>
          <ul className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-disc pl-5">
            {profile.risk.factors.map((f, idx) => (
              <li key={idx}>{f}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-baseline justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Semester SGPA Progression
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                StudSRM Calculated SGPA compared with Official Imported SGPA
              </p>
            </div>
          </div>
          {sgpaChartData.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              No published semester examination results available yet.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={sgpaChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                  <XAxis dataKey="semester" tick={{ fontSize: 12 }} />
                  <YAxis domain={[0, 10]} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="calculatedSgpa"
                    name="StudSRM Calculated SGPA"
                    stroke="#4338ca"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="officialSgpa"
                    name="Official Imported SGPA"
                    stroke="#059669"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-baseline justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Current Semester Internal Score (%)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Weighted score across published CLA &amp; Task assessments
              </p>
            </div>
          </div>
          {internalChartData.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              No published internal assessments yet.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={internalChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                  <XAxis dataKey="subject" tick={{ fontSize: 12 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(value) => [`${value ?? 0}%`, 'Internal Score']} />
                  <Bar dataKey="percentage" name="Internal %" fill="#4338ca" radius={[6, 6, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Recent Discrepancies Summary */}
      {discrepancies.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Discrepancy Requests
            </h2>
            <Link to="/student/academics/discrepancies" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
              Manage all
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {discrepancies.slice(0, 4).map((d) => (
              <div key={d.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    <span className="font-mono text-xs text-slate-500 mr-2">{d.subjectCode}</span>
                    {d.subjectName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{d.description}</p>
                </div>
                <StatusText status={d.status} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. STUDENT INTERNAL MARKS (CLA-1, CLA-2, TASK 1–3)
// ---------------------------------------------------------------------------

export function StudentInternalMarksPage() {
  const { data, isLoading } = useStudentAcademics();

  if (isLoading) {
    return <div className="p-6 text-sm text-slate-500">Loading published internal marks...</div>;
  }

  const subjects = data?.profile.internalMarks.subjects ?? [];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Continuous Learning Assessments &amp; Course Tasks
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Published Internal Marks
        </h1>
      </div>

      <StudentAcademicsNav active="internals" />

      {subjects.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          No published internal assessment marks are available for your current section yet.
        </div>
      ) : (
        <div className="space-y-5">
          {subjects.map((subj) => (
            <section
              key={`${subj.semesterId}-${subj.subjectCode}`}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    <span className="font-mono text-xs text-indigo-700 dark:text-indigo-400 mr-2">
                      {subj.subjectCode}
                    </span>
                    {subj.subjectName}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Semester {subj.semesterNumber} · {subj.academicYear}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Weighted Internal Total</p>
                  <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-white">
                    {subj.summary.totalObtainedWeighted} / {subj.summary.totalApplicableWeightage}
                    {subj.summary.percentage !== null && (
                      <span className="text-xs font-normal text-slate-500 ml-2">
                        ({subj.summary.percentage.toFixed(1)}%)
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-6 py-3 font-semibold">Assessment</th>
                      <th className="px-6 py-3 font-semibold">Type</th>
                      <th className="px-6 py-3 font-semibold">Score</th>
                      <th className="px-6 py-3 font-semibold">Weightage</th>
                      <th className="px-6 py-3 font-semibold">Weighted Score</th>
                      <th className="px-6 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {subj.assessments.map((a) => (
                      <tr key={a.assessmentId}>
                        <td className="px-6 py-3.5">
                          <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 mr-2">
                            {a.assessmentCode}
                          </span>
                          <span className="text-slate-900 dark:text-slate-100">{a.assessmentName}</span>
                        </td>
                        <td className="px-6 py-3.5 text-xs font-mono text-slate-500">{a.assessmentType}</td>
                        <td className="px-6 py-3.5 font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                          {formatMarkCell(a.status, a.obtainedMarks, a.maxMarks)}
                        </td>
                        <td className="px-6 py-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {a.weightage}
                        </td>
                        <td className="px-6 py-3.5 font-mono tabular-nums text-slate-900 dark:text-white">
                          {a.normalizedScore !== null ? a.normalizedScore.toFixed(2) : '—'}
                        </td>
                        <td className="px-6 py-3.5">
                          <StatusText status={a.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. STUDENT SEMESTER RESULTS & SGPA/CGPA BREAKDOWN
// ---------------------------------------------------------------------------

export function StudentSemesterResultsPage() {
  const { data, isLoading } = useStudentAcademics();

  if (isLoading) {
    return <div className="p-6 text-sm text-slate-500">Loading semester results...</div>;
  }

  const profile = data?.profile;
  if (!profile) return null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Official Examination Transcript &amp; Policy-Driven GPA Engine
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Semester Results &amp; SGPA / CGPA
        </h1>
      </div>

      <StudentAcademicsNav active="results" />

      {/* Explicit Official vs Calculated Callout */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid sm:grid-cols-3 gap-6">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">StudSRM Calculated CGPA</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-indigo-700 dark:text-indigo-400 mt-1">
            {profile.semesterResults.calculatedCgpa !== null
              ? profile.semesterResults.calculatedCgpa.toFixed(profile.policy.roundingDecimals)
              : 'Not Available'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {profile.semesterResults.isProvisional
              ? 'Provisional calculation (pending/withheld courses excluded)'
              : `Calculated under ${profile.policy.regulationCode} v${profile.policy.calculationVersion}`}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Official University Imported CGPA</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {profile.semesterResults.officialCgpa !== null
              ? profile.semesterResults.officialCgpa.toFixed(2)
              : 'Not Imported'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Stored verbatim from official COE result sheet when present
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Calculation Policy</p>
          <p className="text-sm font-semibold text-slate-900 dark:text-white mt-1">
            {profile.policy.cgpaMethod.replace(/_/g, ' ')}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Failed: {profile.policy.failedSubjectPolicy.replace(/_/g, ' ')} · Repeat:{' '}
            {profile.policy.repeatSubjectPolicy.replace(/_/g, ' ')}
          </p>
        </div>
      </section>

      {profile.semesterResults.semesters.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          No published semester examination results have been imported yet.
        </div>
      ) : (
        <div className="space-y-5">
          {profile.semesterResults.semesters.map((sem) => (
            <section
              key={sem.semesterId}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Semester {sem.semesterNumber} · {sem.examinationSession}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {sem.academicYear} · Credits Earned:{' '}
                    <span className="font-mono tabular-nums font-semibold">
                      {sem.earnedCredits}/{sem.totalApplicableCredits}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-6 text-right">
                  <div>
                    <p className="text-[11px] text-slate-500">Calculated SGPA</p>
                    <p className="font-mono tabular-nums text-lg font-semibold text-indigo-700 dark:text-indigo-400">
                      {sem.sgpa !== null ? sem.sgpa.toFixed(profile.policy.roundingDecimals) : '—'}
                    </p>
                  </div>
                  {sem.officialSgpa !== null && (
                    <div>
                      <p className="text-[11px] text-slate-500">Official Imported SGPA</p>
                      <p className="font-mono tabular-nums text-lg font-semibold text-emerald-700 dark:text-emerald-400">
                        {sem.officialSgpa.toFixed(2)}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-6 py-3 font-semibold">Course Code</th>
                      <th className="px-6 py-3 font-semibold">Subject Name</th>
                      <th className="px-6 py-3 font-semibold">Credits</th>
                      <th className="px-6 py-3 font-semibold">Grade</th>
                      <th className="px-6 py-3 font-semibold">Grade Point</th>
                      <th className="px-6 py-3 font-semibold">Result Status</th>
                      <th className="px-6 py-3 font-semibold">Version</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sem.courses.map((c) => (
                      <tr key={c.id}>
                        <td className="px-6 py-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {c.subjectCode}
                        </td>
                        <td className="px-6 py-3 text-slate-900 dark:text-slate-100">{c.subjectName}</td>
                        <td className="px-6 py-3 font-mono tabular-nums">{c.credits}</td>
                        <td className="px-6 py-3 font-mono font-bold text-slate-900 dark:text-white">{c.grade}</td>
                        <td className="px-6 py-3 font-mono tabular-nums">{c.gradePoint}</td>
                        <td className="px-6 py-3">
                          <StatusText status={c.resultStatus} />
                        </td>
                        <td className="px-6 py-3 font-mono text-xs text-slate-500">v{c.version}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Calculation Snapshot Audit History */}
      {profile.calculationHistory.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recorded GPA Calculation Snapshots
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-2.5 font-semibold">Type</th>
                  <th className="px-6 py-2.5 font-semibold">Calculated</th>
                  <th className="px-6 py-2.5 font-semibold">Official</th>
                  <th className="px-6 py-2.5 font-semibold">Credits</th>
                  <th className="px-6 py-2.5 font-semibold">Source</th>
                  <th className="px-6 py-2.5 font-semibold">Policy</th>
                  <th className="px-6 py-2.5 font-semibold">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {profile.calculationHistory.slice(0, 10).map((snap) => (
                  <tr key={snap.id}>
                    <td className="px-6 py-2.5 font-semibold">{snap.calculationType}</td>
                    <td className="px-6 py-2.5 tabular-nums">
                      {snap.calculatedValue !== null ? snap.calculatedValue.toFixed(2) : '—'}
                    </td>
                    <td className="px-6 py-2.5 tabular-nums">
                      {snap.officialValue !== null ? snap.officialValue.toFixed(2) : '—'}
                    </td>
                    <td className="px-6 py-2.5 tabular-nums">
                      {snap.earnedCredits}/{snap.totalCredits}
                    </td>
                    <td className="px-6 py-2.5">{snap.source.replace(/_/g, ' ')}</td>
                    <td className="px-6 py-2.5">{snap.gradingPolicyVersion} v{snap.calculationVersion}</td>
                    <td className="px-6 py-2.5 text-slate-500">{new Date(snap.calculatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. STUDENT DISCREPANCY REQUESTS
// ---------------------------------------------------------------------------

export function StudentDiscrepanciesPage() {
  const queryClient = useQueryClient();
  const { data } = useStudentAcademics();
  const { data: semData } = useQuery({
    queryKey: ['catalog', 'semesters'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; semesterNumber: number }> }>('/semesters'),
  });

  const [semesterId, setSemesterId] = useState('');
  const [requestType, setRequestType] = useState<'INTERNAL_MARK' | 'SEMESTER_RESULT'>('INTERNAL_MARK');
  const [subjectCode, setSubjectCode] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [description, setDescription] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const submitMutation = useMutation({
    mutationFn: () =>
      apiFetch('/academics/discrepancies', {
        method: 'POST',
        body: JSON.stringify({
          semesterId: semesterId || semData?.items[0]?.id,
          academicYear: '2025-2026',
          requestType,
          subjectCode,
          subjectName,
          description,
        }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Discrepancy request submitted for Faculty / HOD review.' });
      setSubjectCode('');
      setSubjectName('');
      setDescription('');
      queryClient.invalidateQueries({ queryKey: ['academics', 'student'] });
    },
    onError: (err: Error) => setFeedback({ type: 'err', text: err.message }),
  });

  const discrepancies = data?.discrepancies ?? [];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Transparent Review &amp; Correction Tracking
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Academic Discrepancy Requests
        </h1>
      </div>

      <StudentAcademicsNav active="discrepancies" />

      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Raise a Mark or Grade Discrepancy
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Flag missing, mismatched, or revaluation-pending internal marks or semester results.
          </p>

          {feedback && (
            <div
              className={`mt-4 p-3 rounded-lg text-xs flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
              }`}
            >
              {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setFeedback(null);
              submitMutation.mutate();
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Record Type
                </label>
                <select
                  value={requestType}
                  onChange={(e) => setRequestType(e.target.value as 'INTERNAL_MARK' | 'SEMESTER_RESULT')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="INTERNAL_MARK">Internal Mark (CLA/Task)</option>
                  <option value="SEMESTER_RESULT">Semester Result / Grade</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Semester
                </label>
                <select
                  value={semesterId || semData?.items[0]?.id || ''}
                  onChange={(e) => setSemesterId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {(semData?.items ?? []).map((sm) => (
                    <option key={sm.id} value={sm.id}>
                      Semester {sm.semesterNumber}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Subject Code
                </label>
                <input
                  required
                  value={subjectCode}
                  onChange={(e) => setSubjectCode(e.target.value)}
                  placeholder="e.g. 21CSC302J"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Subject Name
                </label>
                <input
                  required
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  placeholder="e.g. Computer Networks"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Detailed Explanation
              </label>
              <textarea
                required
                minLength={10}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain the assessment code, expected score, or revaluation reference..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitMutation.isPending}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              {submitMutation.isPending ? 'Submitting...' : 'Submit Discrepancy Request'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              My Submitted Requests ({discrepancies.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {discrepancies.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">You have not raised any academic discrepancies.</p>
            ) : (
              discrepancies.map((d) => (
                <div key={d.id} className="p-5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        <span className="font-mono text-xs text-indigo-700 dark:text-indigo-400 mr-2">
                          {d.subjectCode}
                        </span>
                        {d.subjectName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {d.requestType.replace(/_/g, ' ')} · Submitted {new Date(d.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <StatusText status={d.status} />
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{d.description}</p>
                  {d.reviewComment && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">Reviewer Response:</span> {d.reviewComment}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
