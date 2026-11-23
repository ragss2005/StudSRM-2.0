import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, downloadAuthenticatedFile, getAccessToken } from '../../services/api';
import { StatusText } from '../../components/StatusText';

// ---------------------------------------------------------------------------
// 1. MENTOR ACADEMIC ANALYTICS & EXPLAINABLE AT-RISK SHORTLIST
// ---------------------------------------------------------------------------

export function MentorAcademicsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['academics', 'mentor'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          menteeCount: number;
          averageCgpa: number | null;
          highRiskCount: number;
          moderateRiskCount: number;
          studentsWithBacklogs: number;
        };
        students: Array<{
          studentId: string;
          registerNumber: string;
          fullName: string;
          batchName: string;
          sectionName: string;
          calculatedCgpa: number | null;
          averageInternalPercentage: number | null;
          activeBacklogs: number;
          missingInternalMarks: number;
          riskLevel: string;
          riskReasons: string[];
        }>;
        atRiskShortlist: Array<{
          studentId: string;
          registerNumber: string;
          fullName: string;
          riskLevel: string;
          riskReasons: string[];
          calculatedCgpa: number | null;
          averageInternalPercentage: number | null;
        }>;
      }>('/academics/analytics/mentor'),
  });

  const { data: discrepanciesData } = useQuery({
    queryKey: ['academics', 'discrepancies-assigned'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          registerNumber: string;
          studentName: string;
          subjectCode: string;
          subjectName: string;
          requestType: string;
          description: string;
          status: string;
          reviewComment: string | null;
        }>;
      }>('/academics/discrepancies/assigned'),
  });

  const [reviewComment, setReviewComment] = useState('');
  const reviewMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/academics/discrepancies/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewComment: reviewComment || `Reviewed as ${status}` }),
      }),
    onSuccess: () => {
      setReviewComment('');
      queryClient.invalidateQueries({ queryKey: ['academics', 'discrepancies-assigned'] });
    },
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading mentee academic analytics...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Mentor Academic Oversight · Explainable Intervention Tracking
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Mentee Academic Performance &amp; Risk Support
          </h1>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadAuthenticatedFile('/academics/reports/export?type=semester&format=xlsx', 'studsrm-mentee-academics.xlsx')
          }
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
        >
          <Download className="w-3.5 h-3.5" />
          Export Report
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Assigned Mentees', value: data?.metrics.menteeCount ?? 0 },
          {
            label: 'Class Average CGPA',
            value: data?.metrics.averageCgpa !== null && data?.metrics.averageCgpa !== undefined ? data.metrics.averageCgpa.toFixed(2) : '—',
          },
          { label: 'High Priority Support', value: data?.metrics.highRiskCount ?? 0 },
          { label: 'Moderate Watchlist', value: data?.metrics.moderateRiskCount ?? 0 },
          { label: 'Active Backlogs', value: data?.metrics.studentsWithBacklogs ?? 0 },
        ].map((m) => (
          <div key={m.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Explainable At-Risk Shortlist */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Explainable Academic Support Shortlist
          </h2>
        </div>
        {(data?.atRiskShortlist ?? []).length === 0 ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 mt-3">
            No mentees currently trigger moderate or high academic risk rules.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.atRiskShortlist ?? []).map((st) => (
              <div key={st.studentId} className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Link
                      to={`/students/${st.studentId}`}
                      className="text-sm font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                    >
                      {st.fullName}
                    </Link>
                    <span className="font-mono text-xs text-slate-500">{st.registerNumber}</span>
                    <StatusText status={st.riskLevel} />
                  </div>
                  <ul className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4 space-y-0.5">
                    {st.riskReasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
                <div className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 shrink-0">
                  CGPA: <strong>{st.calculatedCgpa !== null ? st.calculatedCgpa.toFixed(2) : '—'}</strong> · Internal:{' '}
                  <strong>{st.averageInternalPercentage !== null ? `${st.averageInternalPercentage}%` : '—'}</strong>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Full Mentee Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">All Assigned Mentees</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">Register No</th>
                <th className="px-6 py-3 font-semibold">Student</th>
                <th className="px-6 py-3 font-semibold">Batch / Sec</th>
                <th className="px-6 py-3 font-semibold">Calc. CGPA</th>
                <th className="px-6 py-3 font-semibold">Internal Avg</th>
                <th className="px-6 py-3 font-semibold">Backlogs</th>
                <th className="px-6 py-3 font-semibold">Standing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.students ?? []).map((st) => (
                <tr key={st.studentId}>
                  <td className="px-6 py-3 font-mono text-xs font-semibold">{st.registerNumber}</td>
                  <td className="px-6 py-3">
                    <Link to={`/students/${st.studentId}`} className="font-medium text-indigo-700 dark:text-indigo-400 hover:underline">
                      {st.fullName}
                    </Link>
                  </td>
                  <td className="px-6 py-3 font-mono text-xs">
                    {st.batchName} · Sec {st.sectionName}
                  </td>
                  <td className="px-6 py-3 font-mono tabular-nums font-semibold">
                    {st.calculatedCgpa !== null ? st.calculatedCgpa.toFixed(2) : '—'}
                  </td>
                  <td className="px-6 py-3 font-mono tabular-nums">
                    {st.averageInternalPercentage !== null ? `${st.averageInternalPercentage}%` : '—'}
                  </td>
                  <td className="px-6 py-3 font-mono tabular-nums">{st.activeBacklogs}</td>
                  <td className="px-6 py-3">
                    <StatusText status={st.riskLevel} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Discrepancy Queue */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Student Mark Discrepancy Queue
          </h2>
          <input
            value={reviewComment}
            onChange={(e) => setReviewComment(e.target.value)}
            placeholder="Optional reviewer note for next action..."
            className="w-full sm:w-72 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
          />
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {(discrepanciesData?.items ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">No discrepancy requests in your scope.</p>
          ) : (
            (discrepanciesData?.items ?? []).map((d) => (
              <div key={d.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    {d.studentName} (<span className="font-mono text-xs">{d.registerNumber}</span>) ·{' '}
                    <span className="font-mono text-xs text-indigo-700 dark:text-indigo-400">{d.subjectCode}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{d.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusText status={d.status} />
                  {['SUBMITTED', 'UNDER_REVIEW'].includes(d.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => reviewMutation.mutate({ id: d.id, status: 'RESOLVED' })}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewMutation.mutate({ id: d.id, status: 'REJECTED' })}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-rose-700 dark:text-rose-400 text-xs font-semibold"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. HOD ACADEMICS DASHBOARD, APPROVALS & VERSIONED RESULT CORRECTION
// ---------------------------------------------------------------------------

export function HodAcademicsPage() {
  const queryClient = useQueryClient();
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [newGrade, setNewGrade] = useState('A+');
  const [reason, setReason] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['academics', 'hod'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          totalStudents: number;
          departmentAverageCgpa: number | null;
          highRiskStudents: number;
          pendingAssessmentApprovals: number;
          openDiscrepancies: number;
        };
        pendingAssessments: Array<{
          id: string;
          subjectCode: string;
          subjectName: string;
          assessmentCode: string;
          assessmentName: string;
          batchName: string;
          sectionName: string;
          publicationStatus: string;
        }>;
        allAssessments: Array<{
          id: string;
          subjectCode: string;
          subjectName: string;
          assessmentCode: string;
          assessmentName: string;
          batchName: string;
          sectionName: string;
          publicationStatus: string;
        }>;
        sectionComparison: Array<{ section: string; averageCgpa: number; studentCount: number }>;
        gradeDistribution: Array<{ grade: string; count: number }>;
      }>('/academics/analytics/hod'),
  });

  const { data: resultsData } = useQuery({
    queryKey: ['academics', 'semester-results-list'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          registerNumber: string;
          studentName: string;
          semesterNumber: number;
          examinationSession: string;
          subjectCode: string;
          subjectName: string;
          credits: number;
          grade: string;
          gradePoint: number;
          resultStatus: string;
          version: number;
        }>;
      }>('/academics/semester-results'),
  });

  const assessmentStatusMutation = useMutation({
    mutationFn: ({ id, publicationStatus }: { id: string; publicationStatus: string }) =>
      apiFetch(`/academics/assessments/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          publicationStatus,
          reason: `HOD set status to ${publicationStatus}`,
        }),
      }),
    onSuccess: (_, vars) => {
      setMsg({ type: 'ok', text: `Assessment updated to ${vars.publicationStatus}.` });
      queryClient.invalidateQueries({ queryKey: ['academics', 'hod'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const correctResultMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/academics/semester-results/${correctingId}/correct`, {
        method: 'POST',
        body: JSON.stringify({ grade: newGrade, reason }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Created new versioned semester result and recalculated student GPA snapshot.' });
      setCorrectingId(null);
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['academics', 'semester-results-list'] });
      queryClient.invalidateQueries({ queryKey: ['academics', 'hod'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading HOD academic analytics...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Department Academic Governance · Publication &amp; Official Results
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            HOD Academic Oversight
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/hod/academics/semester-results/upload"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Semester Results Excel/CSV
          </Link>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/academics/reports/export?type=semester&format=xlsx', 'studsrm-cse-results.xlsx')
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Export Results XLSX
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total CSE Students', value: data?.metrics.totalStudents ?? 0 },
          {
            label: 'Department Avg CGPA',
            value:
              data?.metrics.departmentAverageCgpa !== null && data?.metrics.departmentAverageCgpa !== undefined
                ? data.metrics.departmentAverageCgpa.toFixed(2)
                : '—',
          },
          { label: 'High-Risk Students', value: data?.metrics.highRiskStudents ?? 0 },
          { label: 'Pending Marks Approvals', value: data?.metrics.pendingAssessmentApprovals ?? 0 },
          { label: 'Open Discrepancies', value: data?.metrics.openDiscrepancies ?? 0 },
        ].map((m) => (
          <div key={m.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            Section-Wise Average CGPA
          </h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.sectionComparison ?? []} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="section" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 10]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="averageCgpa" name="Avg CGPA" fill="#4338ca" radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            Department Grade Distribution
          </h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.gradeDistribution ?? []} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="grade" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Course Grades" fill="#059669" radius={[6, 6, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Internal Assessment Approval Queue */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Internal Marks Publication &amp; Lock Control
          </h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {(data?.allAssessments ?? []).slice(0, 12).map((a) => (
            <div key={a.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  <span className="font-mono text-xs text-indigo-700 dark:text-indigo-400 mr-2">
                    {a.subjectCode} · {a.assessmentCode}
                  </span>
                  {a.assessmentName}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Batch {a.batchName} / Sec {a.sectionName}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <StatusText status={a.publicationStatus} />
                {a.publicationStatus !== 'PUBLISHED' && a.publicationStatus !== 'LOCKED' && (
                  <button
                    type="button"
                    onClick={() => assessmentStatusMutation.mutate({ id: a.id, publicationStatus: 'PUBLISHED' })}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                  >
                    Approve &amp; Publish
                  </button>
                )}
                {a.publicationStatus === 'SUBMITTED' && (
                  <button
                    type="button"
                    onClick={() => assessmentStatusMutation.mutate({ id: a.id, publicationStatus: 'REJECTED' })}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-rose-700 dark:text-rose-400 text-xs font-semibold"
                  >
                    Return
                  </button>
                )}
                {a.publicationStatus === 'PUBLISHED' && (
                  <button
                    type="button"
                    onClick={() => assessmentStatusMutation.mutate({ id: a.id, publicationStatus: 'LOCKED' })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    <Lock className="w-3 h-3" />
                    Lock
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Versioned Semester Results Correction Modal Bar */}
      {correctingId && (
        <section className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Create Revaluation / Versioned Semester Result Revision
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            The prior published result version is preserved permanently; a new latest version is created and SGPA/CGPA recalculated.
          </p>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Revised Grade</label>
              <select
                value={newGrade}
                onChange={(e) => setNewGrade(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              >
                {['O', 'A+', 'A', 'B+', 'B', 'C', 'F', 'AB'].map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Revaluation / Audit Reason</label>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. COE Revaluation Circular #2026-09"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={correctResultMutation.isPending || reason.trim().length < 5}
              onClick={() => correctResultMutation.mutate()}
              className="px-3.5 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              Publish Revised Version
            </button>
            <button
              type="button"
              onClick={() => setCorrectingId(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {/* Semester Results Directory */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Latest Published Semester Results ({(resultsData?.items ?? []).length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-5 py-3 font-semibold">Student</th>
                <th className="px-5 py-3 font-semibold">Sem / Session</th>
                <th className="px-5 py-3 font-semibold">Course</th>
                <th className="px-5 py-3 font-semibold">Cr / Grade / GP</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold text-right">Revision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(resultsData?.items ?? []).slice(0, 25).map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3">
                    <p className="font-medium text-slate-900 dark:text-white">{r.studentName}</p>
                    <p className="font-mono text-[11px] text-slate-500">{r.registerNumber}</p>
                  </td>
                  <td className="px-5 py-3 font-mono">
                    Sem {r.semesterNumber} · {r.examinationSession}
                  </td>
                  <td className="px-5 py-3">
                    <span className="font-mono font-semibold mr-1.5">{r.subjectCode}</span>
                    {r.subjectName}
                  </td>
                  <td className="px-5 py-3 font-mono tabular-nums font-semibold">
                    {r.credits}cr · {r.grade} ({r.gradePoint})
                  </td>
                  <td className="px-5 py-3">
                    <StatusText status={r.resultStatus} />
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setCorrectingId(r.id);
                        setNewGrade(r.grade);
                        setReason('');
                      }}
                      className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                    >
                      Revise (v{r.version})
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. SEPARATE SEMESTER RESULTS EXCEL/CSV UPLOAD ENGINE (HOD / ADMIN)
// ---------------------------------------------------------------------------

interface SemResultPreview {
  jobId: string;
  fileName: string;
  conflictPolicy: string;
  publishImmediately: boolean;
  summary: {
    totalRows: number;
    newCount: number;
    updatedCount: number;
    skippedCount: number;
    rejectedCount: number;
  };
  rows: Array<{
    rowNumber: number;
    action: string;
    registerNumber: string;
    studentName: string;
    subjectCode: string;
    credits: number;
    grade: string;
    gradePoint: number;
    resultStatus: string;
    errors: string[];
  }>;
  errors: Array<{
    rowNumber: number;
    registerNumber: string;
    fieldName: string;
    errorMessage: string;
  }>;
}

export function HodSemesterResultsUploadPage() {
  const queryClient = useQueryClient();
  const { data: progData } = useQuery({
    queryKey: ['catalog', 'programmes'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; programmeCode: string; programmeName: string }> }>('/programmes'),
  });
  const { data: batchData } = useQuery({
    queryKey: ['catalog', 'batches'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; batchName: string; programmeId: string }> }>('/batches'),
  });
  const { data: semData } = useQuery({
    queryKey: ['catalog', 'semesters'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; semesterNumber: number }> }>('/semesters'),
  });
  const { data: historyData } = useQuery({
    queryKey: ['academics', 'sem-results-import-history'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          fileName: string;
          examinationSession: string;
          semesterNumber: number;
          programmeCode: string;
          totalRows: number;
          successfulRows: number;
          updatedRows: number;
          rejectedRows: number;
          status: string;
          uploadedAt: string;
        }>;
      }>('/academics/semester-results/import/history'),
  });

  const [programmeId, setProgrammeId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [semesterId, setSemesterId] = useState('');
  const [academicYear, setAcademicYear] = useState('2025-2026');
  const [examinationSession, setExaminationSession] = useState('APR-MAY 2026');
  const [conflictPolicy, setConflictPolicy] = useState<'SKIP' | 'NEW_VERSION'>('NEW_VERSION');
  const [publishImmediately, setPublishImmediately] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SemResultPreview | null>(null);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const effProg = programmeId || progData?.items[0]?.id || '';
  const effBatch = batchId || batchData?.items[0]?.id || '';
  const effSem = semesterId || semData?.items[0]?.id || '';

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setMsg(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('programmeId', effProg);
      form.append('batchId', effBatch);
      form.append('semesterId', effSem);
      form.append('academicYear', academicYear);
      form.append('examinationSession', examinationSession);
      form.append('conflictPolicy', conflictPolicy);
      form.append('publishImmediately', String(publishImmediately));

      const token = getAccessToken();
      const res = await fetch('/api/v1/academics/semester-results/import/preview', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
        credentials: 'include',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Semester results preview failed.');
      setPreview(json);
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Preview failed.' });
    } finally {
      setUploading(false);
    }
  };

  const confirmMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string; createdCount: number; versionedCount: number }>(
        '/academics/semester-results/import/confirm',
        {
          method: 'POST',
          body: JSON.stringify({ jobId: preview?.jobId, publishImmediately }),
        }
      ),
    onSuccess: (res) => {
      setMsg({
        type: 'ok',
        text: `${res.message} (${res.createdCount} new records, ${res.versionedCount} new versions).`,
      });
      setPreview(null);
      setFile(null);
      queryClient.invalidateQueries({ queryKey: ['academics', 'sem-results-import-history'] });
      queryClient.invalidateQueries({ queryKey: ['academics', 'hod'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Dedicated Official Examination Result Importer (Separate from Student &amp; Internal Marks Imports)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Semester Results Excel / CSV Upload
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/academics/semester-results/template?format=xlsx', 'studsrm-semester-results-template.xlsx')
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            XLSX Template
          </button>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/academics/semester-results/template?format=csv', 'studsrm-semester-results-template.csv')
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            CSV Template
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <form onSubmit={handlePreview} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Programme</label>
            <select
              value={effProg}
              onChange={(e) => setProgrammeId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {(progData?.items ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.programmeCode} · {p.programmeName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Batch</label>
            <select
              value={effBatch}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {(batchData?.items ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Semester</label>
            <select
              value={effSem}
              onChange={(e) => setSemesterId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {(semData?.items ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  Semester {s.semesterNumber}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Academic Year</label>
            <input
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Examination Session</label>
            <input
              required
              value={examinationSession}
              onChange={(e) => setExaminationSession(e.target.value)}
              placeholder="e.g. NOV-DEC 2025"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Duplicate Result Policy</label>
            <select
              value={conflictPolicy}
              onChange={(e) => setConflictPolicy(e.target.value as 'SKIP' | 'NEW_VERSION')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="NEW_VERSION">Create New Version (Preserve History)</option>
              <option value="SKIP">Skip Existing Results</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Official COE Result File (.xlsx, .xls, .csv)</label>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-50 dark:file:bg-indigo-950 file:text-indigo-700 dark:file:text-indigo-300 file:font-semibold"
            />
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-2">
              <input
                type="checkbox"
                checked={publishImmediately}
                onChange={(e) => setPublishImmediately(e.target.checked)}
              />
              Publish imported results immediately and notify students
            </label>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={uploading || !file}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Validating Grades...' : 'Validate Against Grade Scale'}
            </button>
          </div>
        </form>
      </section>

      {preview && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Validation Preview — {preview.fileName}
              </h2>
              <p className="text-xs font-mono text-slate-500 mt-1">
                Total: {preview.summary.totalRows} · New: {preview.summary.newCount} · Versioned:{' '}
                {preview.summary.updatedCount} · Skipped: {preview.summary.skippedCount} · Rejected:{' '}
                {preview.summary.rejectedCount}
              </p>
            </div>
            <div className="flex gap-2">
              {preview.errors.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthenticatedFile(
                      `/academics/semester-results/import/${preview.jobId}/errors?format=csv`,
                      `semester-results-errors-${preview.jobId.slice(0, 8)}.csv`
                    )
                  }
                  className="px-3 py-2 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold"
                >
                  Download Errors CSV
                </button>
              )}
              <button
                type="button"
                disabled={confirmMutation.isPending || preview.summary.newCount + preview.summary.updatedCount === 0}
                onClick={() => confirmMutation.mutate()}
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {confirmMutation.isPending ? 'Committing...' : 'Confirm & Commit Results'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Row</th>
                  <th className="px-4 py-2.5 font-semibold">Register No</th>
                  <th className="px-4 py-2.5 font-semibold">Subject</th>
                  <th className="px-4 py-2.5 font-semibold">Credits / Grade</th>
                  <th className="px-4 py-2.5 font-semibold">Action</th>
                  <th className="px-4 py-2.5 font-semibold">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.rows.slice(0, 25).map((r) => (
                  <tr key={r.rowNumber}>
                    <td className="px-4 py-2.5 font-mono">{r.rowNumber}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold">{r.registerNumber}</td>
                    <td className="px-4 py-2.5 font-mono">{r.subjectCode}</td>
                    <td className="px-4 py-2.5 font-mono">
                      {r.credits}cr · {r.grade} ({r.gradePoint}) · {r.resultStatus}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusText status={r.action === 'REJECT' ? 'REJECTED' : r.action} />
                    </td>
                    <td className="px-4 py-2.5 text-rose-600 dark:text-rose-400">
                      {r.errors.length > 0 ? r.errors.join('; ') : 'Valid'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* History */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Semester Results Import History
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">File</th>
                <th className="px-6 py-3 font-semibold">Programme / Sem / Session</th>
                <th className="px-6 py-3 font-semibold">Rows Summary</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Uploaded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(historyData?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-6 text-center text-slate-500">
                    No semester result sheets uploaded yet.
                  </td>
                </tr>
              ) : (
                (historyData?.items ?? []).map((h) => (
                  <tr key={h.id}>
                    <td className="px-6 py-3 font-medium text-slate-900 dark:text-white">{h.fileName}</td>
                    <td className="px-6 py-3 font-mono">
                      {h.programmeCode} · Sem {h.semesterNumber} · {h.examinationSession}
                    </td>
                    <td className="px-6 py-3 font-mono tabular-nums">
                      {h.totalRows} total · {h.successfulRows} new · {h.updatedRows} ver · {h.rejectedRows} err
                    </td>
                    <td className="px-6 py-3">
                      <StatusText status={h.status} />
                    </td>
                    <td className="px-6 py-3 font-mono text-slate-500">{new Date(h.uploadedAt).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. ADMIN ACADEMIC GOVERNANCE (GRADE SCALES, POLICIES, AUDIT LOGS)
// ---------------------------------------------------------------------------

export function AdminAcademicsGovernancePage() {
  const queryClient = useQueryClient();
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: overview } = useQuery({
    queryKey: ['academics', 'admin'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          activeGradeScaleRows: number;
          totalAssessments: number;
          publishedAssessments: number;
          publishedSemesterResults: number;
          openDiscrepancies: number;
          calculationPolicyVersion: number;
        };
        policy: {
          regulationCode: string;
          cgpaMethod: string;
          failedSubjectPolicy: string;
          repeatSubjectPolicy: string;
          absentInternalPolicy: string;
          roundingDecimals: number;
          internalMarksApprovalRequired: boolean;
          studentDiscrepancyEnabled: boolean;
          lowInternalThresholdPct: number;
          lowCgpaThreshold: number;
          calculationVersion: number;
        };
        recentAudit: Array<{
          id: string;
          recordType: string;
          action: string;
          reason: string;
          performedByEmail: string;
          performedByRole: string;
          performedAt: string;
        }>;
      }>('/academics/analytics/admin'),
  });

  const { data: scalesData } = useQuery({
    queryKey: ['academics', 'grade-scales'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          programmeCode: string;
          academicRegulation: string;
          gradeCode: string;
          gradeName: string;
          minimumScore: number | null;
          maximumScore: number | null;
          gradePoint: number;
          isPass: boolean;
          isActive: boolean;
        }>;
      }>('/academics/grading-scales'),
  });

  const { data: progData } = useQuery({
    queryKey: ['catalog', 'programmes'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; programmeCode: string }> }>('/programmes'),
  });

  const [cgpaMethod, setCgpaMethod] = useState('DIRECT_COURSE_WEIGHTED');
  const [failedSubjectPolicy, setFailedSubjectPolicy] = useState('INCLUDE_IN_DENOMINATOR');
  const [repeatSubjectPolicy, setRepeatSubjectPolicy] = useState('LATEST_ATTEMPT');
  const [absentInternalPolicy, setAbsentInternalPolicy] = useState('TREAT_AS_ZERO');
  const [lowCgpaThreshold, setLowCgpaThreshold] = useState('6.5');

  const [gradeCode, setGradeCode] = useState('');
  const [gradeName, setGradeName] = useState('');
  const [gradePoint, setGradePoint] = useState('10');

  const updatePolicyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/academics/policies', {
        method: 'PUT',
        body: JSON.stringify({
          cgpaMethod,
          failedSubjectPolicy,
          repeatSubjectPolicy,
          absentInternalPolicy,
          lowCgpaThreshold: Number(lowCgpaThreshold),
          reason: 'Updated from Admin Academic Governance Console',
        }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'Academic SGPA/CGPA calculation policy updated and versioned.' });
      queryClient.invalidateQueries({ queryKey: ['academics', 'admin'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const addGradeMutation = useMutation({
    mutationFn: () =>
      apiFetch('/academics/grading-scales', {
        method: 'POST',
        body: JSON.stringify({
          programmeId: progData?.items[0]?.id,
          gradeCode,
          gradeName,
          gradePoint: Number(gradePoint),
          isPass: Number(gradePoint) > 0,
        }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: `Added grade scale entry ${gradeCode.toUpperCase()}.` });
      setGradeCode('');
      setGradeName('');
      queryClient.invalidateQueries({ queryKey: ['academics', 'grade-scales'] });
      queryClient.invalidateQueries({ queryKey: ['academics', 'admin'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Academic Regulations, Grade Scales &amp; Policy-Driven GPA Engine
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Admin Academic Governance
          </h1>
        </div>
        <Link
          to="/hod/academics/semester-results/upload"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
        >
          <Upload className="w-3.5 h-3.5" />
          Semester Results Upload
        </Link>
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Active Grade Scale Rows', value: overview?.metrics.activeGradeScaleRows ?? 0 },
          { label: 'Published Assessments', value: overview?.metrics.publishedAssessments ?? 0 },
          { label: 'Published Sem Results', value: overview?.metrics.publishedSemesterResults ?? 0 },
          { label: 'Open Discrepancies', value: overview?.metrics.openDiscrepancies ?? 0 },
          { label: 'Policy Version', value: `v${overview?.metrics.calculationPolicyVersion ?? 1}` },
        ].map((m) => (
          <div key={m.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">{m.label}</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">{m.value}</p>
          </div>
        ))}
      </div>

      {/* Policy Form */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            SGPA / CGPA Calculation &amp; Risk Policy ({overview?.policy.regulationCode})
          </h2>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">CGPA Method</label>
            <select
              value={cgpaMethod}
              onChange={(e) => setCgpaMethod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="DIRECT_COURSE_WEIGHTED">Direct Credit-Weighted Courses</option>
              <option value="SEMESTER_SGPA_WEIGHTED">Semester SGPA Credit-Weighted</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Failed Subject Policy</label>
            <select
              value={failedSubjectPolicy}
              onChange={(e) => setFailedSubjectPolicy(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="INCLUDE_IN_DENOMINATOR">Include Failed Credits in Denominator</option>
              <option value="EXCLUDE_UNTIL_CLEARED">Exclude Failed Until Cleared</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Repeat Attempt Policy</label>
            <select
              value={repeatSubjectPolicy}
              onChange={(e) => setRepeatSubjectPolicy(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="LATEST_ATTEMPT">Latest Attempt Counts</option>
              <option value="BEST_ATTEMPT">Best Grade Attempt Counts</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Absent Internal Assessment Policy</label>
            <select
              value={absentInternalPolicy}
              onChange={(e) => setAbsentInternalPolicy(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="TREAT_AS_ZERO">Treat Absent as 0 in Weightage</option>
              <option value="EXCLUDE_FROM_WEIGHT">Exclude Absent from Denominator</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Low CGPA Risk Threshold</label>
            <input
              type="number"
              step="0.1"
              min={3}
              max={9.5}
              value={lowCgpaThreshold}
              onChange={(e) => setLowCgpaThreshold(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={updatePolicyMutation.isPending}
              onClick={() => updatePolicyMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Save Versioned Policy
            </button>
          </div>
        </div>
      </section>

      {/* Grade Scale Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Configured Programme Grade Scale
          </h2>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addGradeMutation.mutate();
            }}
          >
            <input
              required
              value={gradeCode}
              onChange={(e) => setGradeCode(e.target.value)}
              placeholder="Grade (e.g. D)"
              className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
            />
            <input
              required
              value={gradeName}
              onChange={(e) => setGradeName(e.target.value)}
              placeholder="Label (e.g. Pass)"
              className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            />
            <input
              required
              type="number"
              step="0.5"
              value={gradePoint}
              onChange={(e) => setGradePoint(e.target.value)}
              placeholder="Pts"
              className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Grade
            </button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">Regulation</th>
                <th className="px-6 py-3 font-semibold">Grade</th>
                <th className="px-6 py-3 font-semibold">Description</th>
                <th className="px-6 py-3 font-semibold">Score Band</th>
                <th className="px-6 py-3 font-semibold">Grade Point</th>
                <th className="px-6 py-3 font-semibold">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
              {(scalesData?.items ?? []).map((g) => (
                <tr key={g.id}>
                  <td className="px-6 py-2.5 text-slate-500">{g.academicRegulation}</td>
                  <td className="px-6 py-2.5 font-bold text-slate-900 dark:text-white">{g.gradeCode}</td>
                  <td className="px-6 py-2.5 font-sans">{g.gradeName}</td>
                  <td className="px-6 py-2.5 tabular-nums">
                    {g.minimumScore !== null && g.maximumScore !== null ? `${g.minimumScore}–${g.maximumScore}` : '—'}
                  </td>
                  <td className="px-6 py-2.5 tabular-nums font-semibold">{g.gradePoint}</td>
                  <td className="px-6 py-2.5 font-sans">
                    <StatusText status={g.isPass ? 'PASS' : 'FAIL'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Academic Audit Trail */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Recent Academic Audit Trail
          </h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {(overview?.recentAudit ?? []).map((a) => (
            <div key={a.id} className="px-6 py-3 flex items-start justify-between gap-4 text-xs">
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">
                  {a.action.replace(/_/g, ' ')} · <span className="font-mono text-slate-500">{a.recordType}</span>
                </p>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">{a.reason}</p>
                <p className="font-mono text-slate-400 mt-0.5">
                  {a.performedByEmail} ({a.performedByRole})
                </p>
              </div>
              <span className="font-mono text-slate-400 whitespace-nowrap">
                {new Date(a.performedAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
