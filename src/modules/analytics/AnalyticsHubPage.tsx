import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { AlertTriangle, BarChart3, CheckCircle2, Sliders, Table2 } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { StatusText } from '../../components/StatusText';
import { useAuth } from '../../context/AuthContext';
import { hasAnyRole } from '../../utils/rbac';

type AnalyticsTab = 'OVERVIEW' | 'ACADEMIC' | 'ATTENDANCE' | 'DEVELOPMENT';

function KpiCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
        {value}
      </p>
      {sub && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}

export function AnalyticsHubPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canEditPolicy = Boolean(user && hasAnyRole(user.roles, ['ADMIN', 'HOD']));

  const [tab, setTab] = useState<AnalyticsTab>('OVERVIEW');
  const [batch, setBatch] = useState('');
  const [section, setSection] = useState('');
  const [semester, setSemester] = useState('');
  const [viewMode, setViewMode] = useState<'CHARTS' | 'TABLES'>('CHARTS');

  // Scorecard policy form state
  const [editingWeights, setEditingWeights] = useState(false);
  const [weightsForm, setWeightsForm] = useState({
    academicWeight: 40,
    attendanceWeight: 25,
    internshipWeight: 20,
    certificationWeight: 15,
    requiredCertificationsCount: 2,
    requiredInternshipsCount: 1,
  });
  const [policyMsg, setPolicyMsg] = useState<string | null>(null);

  const qs = new URLSearchParams();
  if (batch) qs.set('batch', batch);
  if (section) qs.set('section', section);
  if (semester) qs.set('semester', semester);
  const querySuffix = qs.toString() ? `?${qs.toString()}` : '';

  const { data: overview, isLoading: loadingOverview } = useQuery({
    queryKey: ['analytics', 'overview', querySuffix],
    queryFn: () =>
      apiFetch<{
        scopeDescription: string;
        attendanceThreshold: number;
        filters: { batches: string[]; sections: string[]; semesters: number[] };
        kpis: {
          totalStudents: number;
          activeStudents: number;
          totalFaculty: number;
          totalMentors: number;
          averageCgpa: number | null;
          averageInternalPercentage: number | null;
          overallAttendancePercentage: number | null;
          studentsBelowAttendanceThreshold: number;
          studentsWithBacklogs: number;
          internshipCompletionRate: number;
          certificationCompletionRate: number;
          placementEligibleCount: number;
        };
      }>(`/analytics/overview${querySuffix}`),
  });

  const { data: academic } = useQuery({
    queryKey: ['analytics', 'academic', querySuffix],
    queryFn: () =>
      apiFetch<{
        cgpaDistribution: Array<{ range: string; count: number }>;
        subjectAverages: Array<{ subjectCode: string; subjectName: string; averagePercentage: number; entriesCount: number }>;
        assessmentComparison: Array<{ assessmentCode: string; assessmentType: string; averagePercentage: number; submissions: number }>;
        sectionComparison: Array<{ label: string; studentCount: number; avgCgpa: number; avgAttendance: number; avgInternalPct: number }>;
        subjectFailureAnalysis: Array<{ subjectCode: string; subjectName: string; total: number; failed: number; passRate: number }>;
        topPerformers: Array<{ id: string; registerNumber: string; fullName: string; section: string; semester: number; cgpa: number; attendancePercentage: number | null }>;
        supportRequired: Array<{ id: string; registerNumber: string; fullName: string; section: string; cgpa: number | null; attendancePercentage: number | null; activeBacklogs: number; riskLevel: string; factors: string[] }>;
      }>(`/analytics/academic${querySuffix}`),
    enabled: tab === 'ACADEMIC' || tab === 'OVERVIEW',
  });

  const { data: attendance } = useQuery({
    queryKey: ['analytics', 'attendance', querySuffix],
    queryFn: () =>
      apiFetch<{
        threshold: number;
        warningThreshold: number;
        departmentAttendancePercentage: number | null;
        brackets: { belowThreshold: number; warningBand: number; healthyBand: number; above90: number };
        subjectWise: Array<{ subjectCode: string; subjectName: string; conducted: number; attended: number; averagePercentage: number; shortageStudents: number }>;
        sectionComparison: Array<{ section: string; averagePercentage: number; studentsCount: number }>;
        dailySessionTrend: Array<{ date: string; sessionsConducted: number }>;
        studentShortageAnalysis: Array<{
          studentId: string;
          registerNumber: string;
          fullName: string;
          section: string;
          conductedClasses: number;
          attendedClasses: number;
          currentPercentage: number;
          isShortage: boolean;
          isWarning: boolean;
          classesNeededToReachThreshold: number | null;
          maxClassesCanMiss: number;
          projectedPercentageAt90Percent: number;
          projectionNote: string;
        }>;
      }>(`/analytics/attendance${querySuffix}`),
    enabled: tab === 'ATTENDANCE',
  });

  const { data: internships } = useQuery({
    queryKey: ['analytics', 'internships', querySuffix],
    queryFn: () =>
      apiFetch<{
        summary: {
          totalSubmissions: number;
          completedVerified: number;
          ongoing: number;
          pendingVerification: number;
          studentsWithoutVerifiedInternship: number;
        };
        byCompany: Array<{ name: string; count: number }>;
        byDomain: Array<{ name: string; count: number }>;
        byDuration: Array<{ name: string; count: number }>;
      }>(`/analytics/internships${querySuffix}`),
    enabled: tab === 'DEVELOPMENT',
  });

  const { data: certifications } = useQuery({
    queryKey: ['analytics', 'certifications', querySuffix],
    queryFn: () =>
      apiFetch<{
        summary: {
          verifiedCertifications: number;
          pendingVerification: number;
          studentsWithoutCertifications: number;
          studentsWithGlobalisation: number;
          meetingConfiguredCertTarget: number;
        };
        byProvider: Array<{ name: string; count: number }>;
        byCategory: Array<{ name: string; count: number }>;
        scorecardPolicy: typeof weightsForm;
        scorecards: Array<{
          studentId: string;
          registerNumber: string;
          fullName: string;
          section: string;
          totalScore: number;
          maxScore: number;
          components: {
            academic: { score: number; max: number; basis: string };
            attendance: { score: number; max: number; basis: string };
            internships: { score: number; max: number; basis: string };
            certifications: { score: number; max: number; basis: string };
          };
          disclaimer: string;
        }>;
      }>(`/analytics/certifications${querySuffix}`),
    enabled: tab === 'DEVELOPMENT',
  });

  const savePrefMutation = useMutation({
    mutationFn: (mode: 'CHARTS' | 'TABLES') =>
      apiFetch('/dashboard/preferences', {
        method: 'PUT',
        body: JSON.stringify({ preferredViewMode: mode, defaultBatch: batch, defaultSection: section }),
      }),
  });

  const updatePolicyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/analytics/scorecard-policy', {
        method: 'PUT',
        body: JSON.stringify(weightsForm),
      }),
    onSuccess: () => {
      setPolicyMsg('Scorecard policy updated.');
      setEditingWeights(false);
      queryClient.invalidateQueries({ queryKey: ['analytics', 'certifications'] });
    },
    onError: (e: Error) => setPolicyMsg(e.message),
  });

  const handleToggleView = (mode: 'CHARTS' | 'TABLES') => {
    setViewMode(mode);
    savePrefMutation.mutate(mode);
  };

  return (
    <div className="space-y-8">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Phase 5 · {overview?.scopeDescription || 'Role-Scoped Departmental Intelligence'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Advanced Departmental Analytics
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by batch"
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="">All Batches</option>
            {(overview?.filters.batches || []).map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <select
            aria-label="Filter by section"
            value={section}
            onChange={(e) => setSection(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="">All Sections</option>
            {(overview?.filters.sections || []).map((s) => (
              <option key={s} value={s}>Section {s}</option>
            ))}
          </select>
          <select
            aria-label="Filter by semester"
            value={semester}
            onChange={(e) => setSemester(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="">All Semesters</option>
            {(overview?.filters.semesters || []).map((sem) => (
              <option key={sem} value={sem}>Semester {sem}</option>
            ))}
          </select>
          <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => handleToggleView('CHARTS')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium ${
                viewMode === 'CHARTS'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Charts
            </button>
            <button
              type="button"
              onClick={() => handleToggleView('TABLES')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium ${
                viewMode === 'TABLES'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Tables
            </button>
          </div>
        </div>
      </div>

      {/* Segmented Module Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit overflow-x-auto max-w-full">
        {(
          [
            ['OVERVIEW', 'Department Overview'],
            ['ACADEMIC', 'Academic & Risk'],
            ['ATTENDANCE', 'Attendance Intelligence'],
            ['DEVELOPMENT', 'Internships, Certs & Scorecard'],
          ] as Array<[AnalyticsTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              tab === key
                ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'OVERVIEW' && (
        <div className="space-y-6">
          {loadingOverview || !overview ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard
                  label="Authorized Students"
                  value={overview.kpis.totalStudents}
                  sub={`${overview.kpis.activeStudents} active · ${overview.kpis.totalFaculty} faculty / ${overview.kpis.totalMentors} mentors`}
                />
                <KpiCard
                  label="Average CGPA"
                  value={overview.kpis.averageCgpa !== null ? overview.kpis.averageCgpa.toFixed(2) : '—'}
                  sub={
                    overview.kpis.averageInternalPercentage !== null
                      ? `Avg Internal Marks: ${overview.kpis.averageInternalPercentage}%`
                      : 'Published internal marks pending'
                  }
                />
                <KpiCard
                  label="Overall Attendance"
                  value={
                    overview.kpis.overallAttendancePercentage !== null
                      ? `${overview.kpis.overallAttendancePercentage}%`
                      : '—'
                  }
                  sub={`${overview.kpis.studentsBelowAttendanceThreshold} student(s) below ${overview.attendanceThreshold}%`}
                />
                <KpiCard
                  label="Academic Backlogs"
                  value={overview.kpis.studentsWithBacklogs}
                  sub={`${overview.kpis.placementEligibleCount} eligible for configured drives`}
                />
                <KpiCard
                  label="Verified Internship Rate"
                  value={`${overview.kpis.internshipCompletionRate}%`}
                  sub="Counts staff-verified internships only"
                />
                <KpiCard
                  label="Verified Certification Rate"
                  value={`${overview.kpis.certificationCompletionRate}%`}
                  sub="Technical & Globalisation credentials"
                />
              </div>

              {academic && (
                <div className="grid lg:grid-cols-2 gap-6">
                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      CGPA Distribution
                    </h2>
                    <div className="h-64 mt-4">
                      {viewMode === 'CHARTS' ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={academic.cgpaDistribution}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                            <XAxis dataKey="range" tick={{ fontSize: 12 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                            <Tooltip />
                            <Bar dataKey="count" name="Students" fill="#4338ca" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <table className="w-full text-sm text-left">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                              <th className="py-2">CGPA Band</th>
                              <th className="py-2 text-right">Students</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {academic.cgpaDistribution.map((r) => (
                              <tr key={r.range}>
                                <td className="py-2.5">{r.range}</td>
                                <td className="py-2.5 text-right font-mono tabular-nums">{r.count}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </section>

                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Section-Wise Academic &amp; Attendance Comparison
                    </h2>
                    <div className="overflow-x-auto mt-4">
                      <table className="w-full text-sm text-left">
                        <thead className="text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-2">Section</th>
                            <th className="py-2 text-right">Students</th>
                            <th className="py-2 text-right">Avg CGPA</th>
                            <th className="py-2 text-right">Avg Internal</th>
                            <th className="py-2 text-right">Avg Attendance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {academic.sectionComparison.map((s) => (
                            <tr key={s.label}>
                              <td className="py-3 font-medium">{s.label}</td>
                              <td className="py-3 text-right font-mono tabular-nums">{s.studentCount}</td>
                              <td className="py-3 text-right font-mono tabular-nums">{s.avgCgpa.toFixed(2)}</td>
                              <td className="py-3 text-right font-mono tabular-nums">{s.avgInternalPct}%</td>
                              <td className="py-3 text-right font-mono tabular-nums">{s.avgAttendance}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: ACADEMIC & RISK */}
      {tab === 'ACADEMIC' && academic && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                CLA-1 vs CLA-2 &amp; Task Performance (%)
              </h2>
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={academic.assessmentComparison}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="assessmentCode" tick={{ fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="averagePercentage" name="Average %" fill="#0f766e" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Subject-Wise Average Internal Score (%)
              </h2>
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={academic.subjectAverages}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="subjectCode" tick={{ fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="averagePercentage" name="Avg %" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Explainable Academic Risk Watchlist */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Explainable Academic Risk Indicators
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Rule-based indicators for authorized staff support review — every flag lists exact contributing factors.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3">Student</th>
                    <th className="px-4 py-3">Sec</th>
                    <th className="px-4 py-3 text-right">CGPA</th>
                    <th className="px-4 py-3 text-right">Attendance</th>
                    <th className="px-4 py-3">Risk Level</th>
                    <th className="px-6 py-3">Explained Contributing Factors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {academic.supportRequired.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8 text-center text-slate-500">
                        No students currently flagged above LOW risk in the selected filter scope.
                      </td>
                    </tr>
                  ) : (
                    academic.supportRequired.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-6 py-3.5">
                          <Link
                            to={`/students/${s.id}`}
                            className="font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
                          >
                            {s.fullName}
                          </Link>
                          <p className="text-xs font-mono text-slate-500">{s.registerNumber}</p>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs">{s.section}</td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                          {s.cgpa !== null ? s.cgpa.toFixed(2) : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                          {s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusText status={s.riskLevel} />
                        </td>
                        <td className="px-6 py-3.5 text-xs text-slate-600 dark:text-slate-400">
                          {s.factors.join(' · ')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Top Performers */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Top-Performing Students (by CGPA)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3">Rank</th>
                    <th className="px-6 py-3">Register No.</th>
                    <th className="px-6 py-3">Student</th>
                    <th className="px-4 py-3">Section</th>
                    <th className="px-6 py-3 text-right">CGPA</th>
                    <th className="px-6 py-3 text-right">Attendance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {academic.topPerformers.map((t, idx) => (
                    <tr key={t.id}>
                      <td className="px-6 py-3 font-mono tabular-nums">#{idx + 1}</td>
                      <td className="px-6 py-3 font-mono text-xs">{t.registerNumber}</td>
                      <td className="px-6 py-3 font-medium">
                        <Link to={`/students/${t.id}`} className="hover:underline text-indigo-700 dark:text-indigo-400">
                          {t.fullName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{t.section}</td>
                      <td className="px-6 py-3 text-right font-mono tabular-nums font-semibold">
                        {t.cgpa.toFixed(2)}
                      </td>
                      <td className="px-6 py-3 text-right font-mono tabular-nums">
                        {t.attendancePercentage !== null ? `${t.attendancePercentage.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: ATTENDANCE INTELLIGENCE */}
      {tab === 'ATTENDANCE' && attendance && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Department Attendance"
              value={
                attendance.departmentAttendancePercentage !== null
                  ? `${attendance.departmentAttendancePercentage}%`
                  : '—'
              }
              sub={`Threshold: ${attendance.threshold}%`}
            />
            <KpiCard
              label={`Below ${attendance.threshold}% (Shortage)`}
              value={attendance.brackets.belowThreshold}
            />
            <KpiCard
              label={`${attendance.threshold}% – ${attendance.warningThreshold}% (Warning)`}
              value={attendance.brackets.warningBand}
            />
            <KpiCard label="Above 90% (Exemplary)" value={attendance.brackets.above90} />
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Subject-Wise Average Attendance (%)
              </h2>
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={attendance.subjectWise}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="subjectCode" tick={{ fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="averagePercentage" name="Attendance %" fill="#4338ca" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Daily Conducted Sessions Trend
              </h2>
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={attendance.dailySessionTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="sessionsConducted"
                      name="Sessions"
                      stroke="#0f766e"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Shortage Recovery &amp; Rule-Based Attendance Projections
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Projected values are transparent mathematical estimates (assuming 90% future attendance over 15 planned sessions) and never modify official Phase 2 records.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3">Student</th>
                    <th className="px-4 py-3 text-right">Attended / Total</th>
                    <th className="px-4 py-3 text-right">Current %</th>
                    <th className="px-4 py-3 text-right">Classes Needed</th>
                    <th className="px-4 py-3 text-right">Can Miss</th>
                    <th className="px-4 py-3 text-right">Projected (Est.)</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {attendance.studentShortageAnalysis.map((row) => (
                    <tr key={row.studentId}>
                      <td className="px-6 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{row.fullName}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {row.registerNumber} · Sec {row.section}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {row.attendedClasses} / {row.conductedClasses}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                        {row.currentPercentage.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {row.classesNeededToReachThreshold === null
                          ? 'Unreachable'
                          : row.classesNeededToReachThreshold}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {row.maxClassesCanMiss}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                        ~{row.projectedPercentageAt90Percent}%
                      </td>
                      <td className="px-4 py-3">
                        <StatusText
                          status={row.isShortage ? 'SHORTAGE' : row.isWarning ? 'WARNING' : 'SAFE'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: INTERNSHIPS, CERTIFICATIONS & SCORECARD */}
      {tab === 'DEVELOPMENT' && internships && certifications && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <KpiCard
              label="Verified Internships"
              value={internships.summary.completedVerified}
              sub={`${internships.summary.pendingVerification} pending review`}
            />
            <KpiCard
              label="Without Internship"
              value={internships.summary.studentsWithoutVerifiedInternship}
            />
            <KpiCard
              label="Verified Certifications"
              value={certifications.summary.verifiedCertifications}
              sub={`${certifications.summary.pendingVerification} pending review`}
            />
            <KpiCard
              label="Globalisation Verified"
              value={certifications.summary.studentsWithGlobalisation}
            />
            <KpiCard
              label="Without Certifications"
              value={certifications.summary.studentsWithoutCertifications}
            />
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Certifications by Provider
              </h2>
              <div className="h-60 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={certifications.byProvider}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Certifications" fill="#4338ca" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Internships by Organization
              </h2>
              <div className="h-60 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={internships.byCompany}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Internships" fill="#0f766e" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Transparent Configurable Student Development Scorecard */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Configurable Student Development Scorecard
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Weights: Academic {certifications.scorecardPolicy.academicWeight}% · Attendance{' '}
                  {certifications.scorecardPolicy.attendanceWeight}% · Internships{' '}
                  {certifications.scorecardPolicy.internshipWeight}% · Certifications{' '}
                  {certifications.scorecardPolicy.certificationWeight}% (Advisory index — not an official university grade).
                </p>
              </div>
              {canEditPolicy && (
                <button
                  type="button"
                  onClick={() => {
                    setWeightsForm(certifications.scorecardPolicy);
                    setEditingWeights((v) => !v);
                    setPolicyMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  Configure Weights
                </button>
              )}
            </div>

            {editingWeights && (
              <div className="p-6 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  {(
                    [
                      ['academicWeight', 'Academic %'],
                      ['attendanceWeight', 'Attendance %'],
                      ['internshipWeight', 'Internship %'],
                      ['certificationWeight', 'Certification %'],
                      ['requiredInternshipsCount', 'Target Internships'],
                      ['requiredCertificationsCount', 'Target Certs'],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="block text-xs">
                      <span className="text-slate-600 dark:text-slate-400">{label}</span>
                      <input
                        type="number"
                        value={weightsForm[field]}
                        onChange={(e) =>
                          setWeightsForm((prev) => ({ ...prev, [field]: Number(e.target.value) }))
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
                      />
                    </label>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
                    Weight Sum:{' '}
                    {weightsForm.academicWeight +
                      weightsForm.attendanceWeight +
                      weightsForm.internshipWeight +
                      weightsForm.certificationWeight}{' '}
                    / 100
                  </span>
                  <button
                    type="button"
                    onClick={() => updatePolicyMutation.mutate()}
                    disabled={updatePolicyMutation.isPending}
                    className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                  >
                    Save Policy
                  </button>
                </div>
                {policyMsg && <p className="text-xs text-indigo-700 dark:text-indigo-400">{policyMsg}</p>}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3">Student</th>
                    <th className="px-4 py-3 text-right">Academic</th>
                    <th className="px-4 py-3 text-right">Attendance</th>
                    <th className="px-4 py-3 text-right">Internships</th>
                    <th className="px-4 py-3 text-right">Certifications</th>
                    <th className="px-6 py-3 text-right">Total Index</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {certifications.scorecards.map((sc) => (
                    <tr key={sc.studentId}>
                      <td className="px-6 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{sc.fullName}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {sc.registerNumber} · Sec {sc.section}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {sc.components.academic.score} / {sc.components.academic.max}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {sc.components.attendance.score} / {sc.components.attendance.max}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {sc.components.internships.score} / {sc.components.internships.max}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {sc.components.certifications.score} / {sc.components.certifications.max}
                      </td>
                      <td className="px-6 py-3 text-right font-mono tabular-nums font-semibold text-indigo-700 dark:text-indigo-400">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {sc.totalScore} / {sc.maxScore}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
