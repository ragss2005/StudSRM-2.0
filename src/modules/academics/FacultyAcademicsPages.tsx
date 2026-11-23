import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Save,
  Send,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile, getAccessToken } from '../../services/api';
import { StatusText } from '../../components/StatusText';

interface FacultyAssignment {
  id: string;
  batchId: string;
  batchName: string;
  sectionId: string;
  sectionName: string;
  semesterId: string;
  semesterNumber: number;
  academicYear: string;
  subjectCode: string;
  subjectName: string;
}

interface AssessmentSummary {
  id: string;
  sectionId: string;
  semesterId: string;
  batchId: string;
  subjectCode: string;
  subjectName: string;
  assessmentCode: string;
  assessmentName: string;
  assessmentType: string;
  maxMarks: number;
  weightage: number;
  assessmentDate: string | null;
  publicationStatus: string;
  enteredCount: number;
  absentCount: number;
  averageMarks: number | null;
  averagePercentage: number | null;
}

function FacultyAcademicsNav({ active }: { active: 'overview' | 'entry' | 'upload' }) {
  const tabs = [
    { key: 'overview', label: 'Subjects & Assessments', to: '/faculty/academics' },
    { key: 'entry', label: 'Inline Marks Entry', to: '/faculty/academics/internal-marks/entry' },
    { key: 'upload', label: 'Internal Marks Excel/CSV Upload', to: '/faculty/academics/internal-marks/upload' },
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

// ---------------------------------------------------------------------------
// 1. FACULTY ACADEMICS OVERVIEW & ASSESSMENT CONFIGURATION
// ---------------------------------------------------------------------------

export function FacultyAcademicsOverviewPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['academics', 'faculty'],
    queryFn: () =>
      apiFetch<{
        assignments: FacultyAssignment[];
        assessments: AssessmentSummary[];
        metrics: {
          assignedSubjects: number;
          totalAssessments: number;
          draftAssessments: number;
          pendingReviewAssessments: number;
          publishedAssessments: number;
        };
      }>('/academics/analytics/faculty'),
  });

  const [showCreate, setShowCreate] = useState(false);
  const [assignmentId, setAssignmentId] = useState('');
  const [assessmentCode, setAssessmentCode] = useState('TASK-3');
  const [assessmentName, setAssessmentName] = useState('');
  const [assessmentType, setAssessmentType] = useState<'CLA' | 'TASK' | 'LAB' | 'QUIZ' | 'OTHER'>('TASK');
  const [maxMarks, setMaxMarks] = useState('20');
  const [weightage, setWeightage] = useState('10');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedAssignment = (data?.assignments ?? []).find((a) => a.id === assignmentId) ?? data?.assignments?.[0];

  const createMutation = useMutation({
    mutationFn: () => {
      if (!selectedAssignment) throw new Error('Select an assigned subject first.');
      return apiFetch('/academics/assessments', {
        method: 'POST',
        body: JSON.stringify({
          sectionId: selectedAssignment.sectionId,
          semesterId: selectedAssignment.semesterId,
          subjectCode: selectedAssignment.subjectCode,
          subjectName: selectedAssignment.subjectName,
          academicYear: selectedAssignment.academicYear,
          assessmentCode,
          assessmentName,
          assessmentType,
          maxMarks: Number(maxMarks),
          weightage: Number(weightage),
        }),
      });
    },
    onSuccess: () => {
      setMsg({ type: 'ok', text: `Created assessment ${assessmentCode} in DRAFT status.` });
      setAssessmentName('');
      setShowCreate(false);
      queryClient.invalidateQueries({ queryKey: ['academics', 'faculty'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading faculty academics workspace...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Internal Assessment Management · CLA &amp; Task Evaluation
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Faculty Internal Marks Workspace
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreate((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Configure Assessment
          </button>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/academics/reports/export?type=internal&format=xlsx', 'studsrm-internal-marks.xlsx')
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <Download className="w-3.5 h-3.5" />
            Export XLSX
          </button>
        </div>
      </div>

      <FacultyAcademicsNav active="overview" />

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

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Assigned Subjects', value: data?.metrics.assignedSubjects ?? 0 },
          { label: 'Total Assessments', value: data?.metrics.totalAssessments ?? 0 },
          { label: 'Draft', value: data?.metrics.draftAssessments ?? 0 },
          { label: 'Pending HOD Review', value: data?.metrics.pendingReviewAssessments ?? 0 },
          { label: 'Published / Locked', value: data?.metrics.publishedAssessments ?? 0 },
        ].map((m) => (
          <div key={m.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Create Assessment Form */}
      {showCreate && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Create New Internal Assessment Component
          </h2>
          <form
            className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setMsg(null);
              createMutation.mutate();
            }}
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Assigned Subject &amp; Section
              </label>
              <select
                value={selectedAssignment?.id || ''}
                onChange={(e) => setAssignmentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {(data?.assignments ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.subjectCode} · {a.subjectName} ({a.batchName} Sec {a.sectionName})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Assessment Code
              </label>
              <input
                required
                value={assessmentCode}
                onChange={(e) => setAssessmentCode(e.target.value)}
                placeholder="e.g. CLA-1, TASK-3, LAB-1"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Assessment Title
              </label>
              <input
                required
                value={assessmentName}
                onChange={(e) => setAssessmentName(e.target.value)}
                placeholder="e.g. Mini Project Evaluation"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Type</label>
              <select
                value={assessmentType}
                onChange={(e) => setAssessmentType(e.target.value as 'CLA' | 'TASK' | 'LAB' | 'QUIZ' | 'OTHER')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="CLA">CLA (Continuous Learning Assessment)</option>
                <option value="TASK">Task / Assignment</option>
                <option value="LAB">Laboratory Evaluation</option>
                <option value="QUIZ">Quiz</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Max Marks</label>
              <input
                type="number"
                required
                min={1}
                max={500}
                value={maxMarks}
                onChange={(e) => setMaxMarks(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Weightage</label>
              <input
                type="number"
                required
                min={0}
                max={100}
                value={weightage}
                onChange={(e) => setWeightage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
              >
                {createMutation.isPending ? 'Creating...' : 'Create Assessment'}
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Configured Assessments Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Configured Internal Assessments
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">Subject</th>
                <th className="px-6 py-3 font-semibold">Assessment</th>
                <th className="px-6 py-3 font-semibold">Max / Weight</th>
                <th className="px-6 py-3 font-semibold">Marked</th>
                <th className="px-6 py-3 font-semibold">Class Avg</th>
                <th className="px-6 py-3 font-semibold">Publication</th>
                <th className="px-6 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.assessments ?? []).map((a) => (
                <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-6 py-3.5">
                    <span className="font-mono text-xs text-slate-500 mr-2">{a.subjectCode}</span>
                    <span className="font-medium text-slate-900 dark:text-white">{a.subjectName}</span>
                  </td>
                  <td className="px-6 py-3.5">
                    <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-400 mr-2">
                      {a.assessmentCode}
                    </span>
                    <span>{a.assessmentName}</span>
                  </td>
                  <td className="px-6 py-3.5 font-mono tabular-nums text-xs">
                    {a.maxMarks} / {a.weightage}w
                  </td>
                  <td className="px-6 py-3.5 font-mono tabular-nums text-xs">
                    {a.enteredCount} marked · {a.absentCount} AB
                  </td>
                  <td className="px-6 py-3.5 font-mono tabular-nums text-xs">
                    {a.averageMarks !== null ? `${a.averageMarks} (${a.averagePercentage}%)` : '—'}
                  </td>
                  <td className="px-6 py-3.5">
                    <StatusText status={a.publicationStatus} />
                  </td>
                  <td className="px-6 py-3.5 text-right">
                    <Link
                      to={`/faculty/academics/internal-marks/entry?assessmentId=${a.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Open Marks Grid
                    </Link>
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
// 2. INLINE MARKS ENTRY & AUDITED POST-PUBLICATION CORRECTION
// ---------------------------------------------------------------------------

interface RosterEntry {
  studentId: string;
  registerNumber: string;
  fullName: string;
  markId: string | null;
  obtainedMarks: number | null;
  normalizedScore: number | null;
  status: 'MARKED' | 'NOT_ENTERED' | 'ABSENT' | 'EXEMPTED' | 'WITHHELD';
  remarks: string | null;
  version: number;
}

export function FacultyInternalMarksEntryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const { data: listData } = useQuery({
    queryKey: ['academics', 'assessments-list'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          subjectCode: string;
          subjectName: string;
          assessmentCode: string;
          assessmentName: string;
          sectionName: string;
          batchName: string;
          maxMarks: number;
          weightage: number;
          publicationStatus: string;
        }>;
      }>('/academics/assessments'),
  });

  const selectedId = searchParams.get('assessmentId') || listData?.items[0]?.id || '';

  const { data: detail, isLoading } = useQuery({
    queryKey: ['academics', 'assessment-detail', selectedId],
    queryFn: () =>
      apiFetch<{
        assessment: {
          id: string;
          subjectCode: string;
          subjectName: string;
          assessmentCode: string;
          assessmentName: string;
          maxMarks: number;
          weightage: number;
          publicationStatus: string;
        };
        roster: RosterEntry[];
      }>(`/academics/assessments/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const [drafts, setDrafts] = useState<
    Record<string, { obtainedMarks: string; status: RosterEntry['status']; remarks: string }>
  >({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [correctingRow, setCorrectingRow] = useState<RosterEntry | null>(null);
  const [correctionMarks, setCorrectionMarks] = useState('');
  const [correctionStatus, setCorrectionStatus] = useState<RosterEntry['status']>('MARKED');
  const [correctionReason, setCorrectionReason] = useState('');

  useEffect(() => {
    if (!detail?.roster) return;
    const next: Record<string, { obtainedMarks: string; status: RosterEntry['status']; remarks: string }> = {};
    for (const r of detail.roster) {
      next[r.studentId] = {
        obtainedMarks: r.obtainedMarks !== null ? String(r.obtainedMarks) : '',
        status: r.status,
        remarks: r.remarks || '',
      };
    }
    setDrafts(next);
  }, [detail]);

  const saveDraftMutation = useMutation({
    mutationFn: () => {
      const entries = (detail?.roster ?? []).map((r) => {
        const d = drafts[r.studentId];
        const status = d?.status || 'NOT_ENTERED';
        const val = status === 'MARKED' && d?.obtainedMarks !== '' ? Number(d.obtainedMarks) : null;
        return {
          studentId: r.studentId,
          obtainedMarks: val,
          status,
          remarks: d?.remarks || null,
        };
      });
      return apiFetch<{ savedCount: number }>('/academics/internal-marks', {
        method: 'POST',
        body: JSON.stringify({ assessmentId: selectedId, entries }),
      });
    },
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Saved ${res.savedCount} student mark entries to draft.` });
      queryClient.invalidateQueries({ queryKey: ['academics', 'assessment-detail', selectedId] });
      queryClient.invalidateQueries({ queryKey: ['academics', 'faculty'] });
    },
    onError: (e: Error) => setFeedback({ type: 'err', text: e.message }),
  });

  const submitApprovalMutation = useMutation({
    mutationFn: () =>
      apiFetch('/academics/internal-marks/submit', {
        method: 'POST',
        body: JSON.stringify({ assessmentId: selectedId }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Assessment marks submitted for HOD review and publication.' });
      queryClient.invalidateQueries({ queryKey: ['academics', 'assessment-detail', selectedId] });
      queryClient.invalidateQueries({ queryKey: ['academics', 'assessments-list'] });
      queryClient.invalidateQueries({ queryKey: ['academics', 'faculty'] });
    },
    onError: (e: Error) => setFeedback({ type: 'err', text: e.message }),
  });

  const correctionMutation = useMutation({
    mutationFn: () => {
      if (!correctingRow?.markId) throw new Error('Mark record ID missing.');
      return apiFetch(`/academics/internal-marks/${correctingRow.markId}/correct`, {
        method: 'POST',
        body: JSON.stringify({
          obtainedMarks: correctionStatus === 'MARKED' ? Number(correctionMarks) : null,
          status: correctionStatus,
          reason: correctionReason,
        }),
      });
    },
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Audited post-publication mark correction saved.' });
      setCorrectingRow(null);
      setCorrectionReason('');
      queryClient.invalidateQueries({ queryKey: ['academics', 'assessment-detail', selectedId] });
    },
    onError: (e: Error) => setFeedback({ type: 'err', text: e.message }),
  });

  const isPublishedOrLocked =
    detail?.assessment.publicationStatus === 'PUBLISHED' || detail?.assessment.publicationStatus === 'LOCKED';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Direct Roster Grading · Explicit Absent / Exempted / Not Entered States
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Inline Internal Marks Entry
        </h1>
      </div>

      <FacultyAcademicsNav active="entry" />

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="flex-1 max-w-xl">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Select Assessment Component
          </label>
          <select
            value={selectedId}
            onChange={(e) => {
              setSearchParams({ assessmentId: e.target.value });
              setFeedback(null);
            }}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          >
            {(listData?.items ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.subjectCode} · {a.assessmentCode} ({a.assessmentName}) — {a.batchName} Sec {a.sectionName} [{a.publicationStatus}]
              </option>
            ))}
          </select>
        </div>

        {detail && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
              Max: <strong>{detail.assessment.maxMarks}</strong> · Weightage: <strong>{detail.assessment.weightage}</strong> ·{' '}
              <StatusText status={detail.assessment.publicationStatus} />
            </div>
            {!isPublishedOrLocked && (
              <>
                <button
                  type="button"
                  disabled={saveDraftMutation.isPending}
                  onClick={() => {
                    setFeedback(null);
                    saveDraftMutation.mutate();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={submitApprovalMutation.isPending}
                  onClick={() => {
                    setFeedback(null);
                    submitApprovalMutation.mutate();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                >
                  <Send className="w-3.5 h-3.5" />
                  Submit for HOD Approval
                </button>
              </>
            )}
          </div>
        )}
      </section>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {correctingRow && (
        <section className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Audited Post-Publication Correction — {correctingRow.fullName} ({correctingRow.registerNumber})
          </h3>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <select
                value={correctionStatus}
                onChange={(e) => setCorrectionStatus(e.target.value as RosterEntry['status'])}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="MARKED">Marked</option>
                <option value="ABSENT">Absent</option>
                <option value="EXEMPTED">Exempted</option>
                <option value="WITHHELD">Withheld</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Corrected Marks (Max {detail?.assessment.maxMarks})
              </label>
              <input
                type="number"
                step="0.5"
                disabled={correctionStatus !== 'MARKED'}
                value={correctionMarks}
                onChange={(e) => setCorrectionMarks(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Mandatory Audit Reason</label>
              <input
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="e.g. Answer script re-totaling verified"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={correctionMutation.isPending}
              onClick={() => correctionMutation.mutate()}
              className="px-3.5 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold"
            >
              Commit Audited Correction
            </button>
            <button
              type="button"
              onClick={() => setCorrectingRow(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-6 text-sm text-slate-500">Loading section roster...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-3 font-semibold">Register Number</th>
                  <th className="px-6 py-3 font-semibold">Student Name</th>
                  <th className="px-6 py-3 font-semibold">Mark Status</th>
                  <th className="px-6 py-3 font-semibold">Obtained Marks</th>
                  <th className="px-6 py-3 font-semibold">Weighted</th>
                  <th className="px-6 py-3 font-semibold">Remarks / Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(detail?.roster ?? []).map((row) => {
                  const d = drafts[row.studentId] ?? {
                    obtainedMarks: '',
                    status: row.status,
                    remarks: row.remarks || '',
                  };
                  return (
                    <tr key={row.studentId}>
                      <td className="px-6 py-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {row.registerNumber}
                      </td>
                      <td className="px-6 py-3 font-medium text-slate-900 dark:text-white">{row.fullName}</td>
                      <td className="px-6 py-3">
                        {isPublishedOrLocked ? (
                          <StatusText status={row.status} />
                        ) : (
                          <select
                            value={d.status}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [row.studentId]: {
                                  ...d,
                                  status: e.target.value as RosterEntry['status'],
                                },
                              }))
                            }
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          >
                            <option value="MARKED">MARKED</option>
                            <option value="NOT_ENTERED">NOT ENTERED</option>
                            <option value="ABSENT">ABSENT</option>
                            <option value="EXEMPTED">EXEMPTED</option>
                            <option value="WITHHELD">WITHHELD</option>
                          </select>
                        )}
                      </td>
                      <td className="px-6 py-3">
                        {isPublishedOrLocked ? (
                          <span className="font-mono tabular-nums font-semibold">
                            {row.status === 'MARKED' && row.obtainedMarks !== null
                              ? `${row.obtainedMarks} / ${detail?.assessment.maxMarks}`
                              : '—'}
                          </span>
                        ) : (
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={detail?.assessment.maxMarks ?? 100}
                            disabled={d.status !== 'MARKED'}
                            value={d.obtainedMarks}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [row.studentId]: { ...d, obtainedMarks: e.target.value },
                              }))
                            }
                            className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono tabular-nums disabled:opacity-40"
                          />
                        )}
                      </td>
                      <td className="px-6 py-3 font-mono tabular-nums text-xs">
                        {row.normalizedScore !== null ? row.normalizedScore.toFixed(2) : '—'}
                      </td>
                      <td className="px-6 py-3">
                        {isPublishedOrLocked ? (
                          row.markId && detail?.assessment.publicationStatus !== 'LOCKED' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectingRow(row);
                                setCorrectionStatus(row.status);
                                setCorrectionMarks(row.obtainedMarks !== null ? String(row.obtainedMarks) : '');
                                setCorrectionReason('');
                              }}
                              className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                            >
                              Audited Correction (v{row.version})
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">Locked / v{row.version}</span>
                          )
                        ) : (
                          <input
                            value={d.remarks}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [row.studentId]: { ...d, remarks: e.target.value },
                              }))
                            }
                            placeholder="Optional note"
                            className="w-full max-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. SEPARATE INTERNAL MARKS EXCEL/CSV UPLOAD ENGINE
// ---------------------------------------------------------------------------

interface InternalImportPreview {
  jobId: string;
  fileName: string;
  conflictPolicy: string;
  summary: {
    totalRows: number;
    newCount: number;
    updatedCount: number;
    skippedCount: number;
    rejectedCount: number;
  };
  rows: Array<{
    rowNumber: number;
    registerNumber: string;
    studentName: string;
    action: string;
    entries: Array<{
      assessmentCode: string;
      maxMarks: number;
      newMarks: number | null;
      newStatus: string;
      cellAction: string;
    }>;
    errors: string[];
  }>;
  errors: Array<{
    rowNumber: number;
    registerNumber: string;
    fieldName: string;
    errorMessage: string;
  }>;
}

export function FacultyInternalMarksUploadPage() {
  const queryClient = useQueryClient();
  const { data: facData } = useQuery({
    queryKey: ['academics', 'faculty'],
    queryFn: () =>
      apiFetch<{ assignments: FacultyAssignment[] }>('/academics/analytics/faculty'),
  });
  const { data: historyData } = useQuery({
    queryKey: ['academics', 'internal-import-history'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          fileName: string;
          subjectCode: string;
          sectionName: string;
          semesterNumber: number;
          conflictPolicy: string;
          totalRows: number;
          successfulRows: number;
          updatedRows: number;
          rejectedRows: number;
          status: string;
          uploadedAt: string;
        }>;
      }>('/academics/internal-marks/import/history'),
  });

  const [assignmentId, setAssignmentId] = useState('');
  const [conflictPolicy, setConflictPolicy] = useState<'SKIP' | 'UPDATE'>('SKIP');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<InternalImportPreview | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedAssignment =
    (facData?.assignments ?? []).find((a) => a.id === assignmentId) ?? facData?.assignments?.[0];

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !selectedAssignment) {
      setMessage({ type: 'err', text: 'Select a subject assignment and an Excel/CSV file.' });
      return;
    }
    setUploading(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('semesterId', selectedAssignment.semesterId);
      form.append('batchId', selectedAssignment.batchId);
      form.append('sectionId', selectedAssignment.sectionId);
      form.append('subjectCode', selectedAssignment.subjectCode);
      form.append('subjectName', selectedAssignment.subjectName);
      form.append('academicYear', selectedAssignment.academicYear);
      form.append('conflictPolicy', conflictPolicy);

      const token = getAccessToken();
      const res = await fetch('/api/v1/academics/internal-marks/import/preview', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
        credentials: 'include',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Preview validation failed.');
      setPreview(json);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Preview failed.' });
    } finally {
      setUploading(false);
    }
  };

  const confirmMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string; createdMarks: number; updatedMarks: number }>(
        '/academics/internal-marks/import/confirm',
        {
          method: 'POST',
          body: JSON.stringify({ jobId: preview?.jobId }),
        }
      ),
    onSuccess: (res) => {
      setMessage({
        type: 'ok',
        text: `${res.message} (${res.createdMarks} created, ${res.updatedMarks} updated).`,
      });
      setPreview(null);
      setFile(null);
      queryClient.invalidateQueries({ queryKey: ['academics', 'internal-import-history'] });
      queryClient.invalidateQueries({ queryKey: ['academics', 'faculty'] });
    },
    onError: (e: Error) => setMessage({ type: 'err', text: e.message }),
  });

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Dedicated Internal Assessment Bulk Importer (Separate from Student &amp; Semester Result Imports)
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Internal Marks Excel / CSV Upload
        </h1>
      </div>

      <FacultyAcademicsNav active="upload" />

      {message && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            message.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Upload & Template Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Step 1: Select Subject Scope &amp; Upload Spreadsheet
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Supports CLA-1, CLA-2, TASK-1..3 columns plus explicit AB (Absent), EX (Exempted), WH (Withheld) values.
            </p>
          </div>
          {selectedAssignment && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/academics/internal-marks/template?format=xlsx&sectionId=${selectedAssignment.sectionId}&subjectCode=${selectedAssignment.subjectCode}&semesterId=${selectedAssignment.semesterId}`,
                    `internal-marks-${selectedAssignment.subjectCode}.xlsx`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                XLSX Template
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/academics/internal-marks/template?format=csv&sectionId=${selectedAssignment.sectionId}&subjectCode=${selectedAssignment.subjectCode}&semesterId=${selectedAssignment.semesterId}`,
                    `internal-marks-${selectedAssignment.subjectCode}.csv`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                CSV Template
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handlePreview} className="grid sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Subject &amp; Class Section
            </label>
            <select
              value={selectedAssignment?.id || ''}
              onChange={(e) => setAssignmentId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {(facData?.assignments ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.subjectCode} · {a.subjectName} — Batch {a.batchName} / Sem {a.semesterNumber} / Sec {a.sectionName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Existing Mark Conflict Policy
            </label>
            <select
              value={conflictPolicy}
              onChange={(e) => setConflictPolicy(e.target.value as 'SKIP' | 'UPDATE')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="SKIP">Skip Existing Marks (Safe Default)</option>
              <option value="UPDATE">Update Existing Draft Marks (Audited)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Spreadsheet File (.xlsx, .xls, .csv)
            </label>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-50 dark:file:bg-indigo-950 file:text-indigo-700 dark:file:text-indigo-300 file:font-semibold"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={uploading || !file}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Validating...' : 'Validate & Preview Marks'}
            </button>
          </div>
        </form>
      </section>

      {/* Preview Panel */}
      {preview && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Step 2: Validation Preview — {preview.fileName}
              </h2>
              <p className="text-xs font-mono text-slate-500 mt-1">
                Total: {preview.summary.totalRows} · New: {preview.summary.newCount} · Update:{' '}
                {preview.summary.updatedCount} · Skipped: {preview.summary.skippedCount} · Rejected:{' '}
                {preview.summary.rejectedCount}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {preview.errors.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthenticatedFile(
                      `/academics/internal-marks/import/${preview.jobId}/errors?format=csv`,
                      `internal-marks-errors-${preview.jobId.slice(0, 8)}.csv`
                    )
                  }
                  className="px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-xs font-semibold"
                >
                  Download Rejected Rows CSV
                </button>
              )}
              <button
                type="button"
                disabled={confirmMutation.isPending || preview.summary.newCount + preview.summary.updatedCount === 0}
                onClick={() => confirmMutation.mutate()}
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {confirmMutation.isPending ? 'Committing...' : 'Confirm & Commit Valid Marks'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Row</th>
                  <th className="px-4 py-2.5 font-semibold">Register No</th>
                  <th className="px-4 py-2.5 font-semibold">Student</th>
                  <th className="px-4 py-2.5 font-semibold">Action</th>
                  <th className="px-4 py-2.5 font-semibold">Assessment Marks</th>
                  <th className="px-4 py-2.5 font-semibold">Validation Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.rows.slice(0, 25).map((r) => (
                  <tr key={r.rowNumber}>
                    <td className="px-4 py-2.5 font-mono">{r.rowNumber}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold">{r.registerNumber}</td>
                    <td className="px-4 py-2.5">{r.studentName}</td>
                    <td className="px-4 py-2.5">
                      <StatusText status={r.action === 'REJECT' ? 'REJECTED' : r.action === 'CREATE' ? 'VALID' : r.action} />
                    </td>
                    <td className="px-4 py-2.5 font-mono">
                      {r.entries
                        .map((e) => `${e.assessmentCode}: ${e.newStatus === 'MARKED' ? e.newMarks : e.newStatus}`)
                        .join(' · ')}
                    </td>
                    <td className="px-4 py-2.5 text-rose-600 dark:text-rose-400">
                      {r.errors.length > 0 ? r.errors.join('; ') : 'Ready'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Import History */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Internal Marks Import Audit History
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">File</th>
                <th className="px-6 py-3 font-semibold">Subject / Section</th>
                <th className="px-6 py-3 font-semibold">Policy</th>
                <th className="px-6 py-3 font-semibold">Counts</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Uploaded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(historyData?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-6 text-center text-slate-500">
                    No internal marks files imported yet.
                  </td>
                </tr>
              ) : (
                (historyData?.items ?? []).map((h) => (
                  <tr key={h.id}>
                    <td className="px-6 py-3 font-medium text-slate-900 dark:text-white">{h.fileName}</td>
                    <td className="px-6 py-3 font-mono">
                      {h.subjectCode} · Sem {h.semesterNumber} Sec {h.sectionName}
                    </td>
                    <td className="px-6 py-3 font-mono">{h.conflictPolicy}</td>
                    <td className="px-6 py-3 font-mono tabular-nums">
                      {h.totalRows} total · {h.successfulRows} new · {h.updatedRows} upd · {h.rejectedRows} err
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
