import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  HelpCircle,
  Plus,
  RefreshCw,
  Settings,
  XCircle,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { hasAnyRole } from '../../utils/rbac';
import { StatusText } from '../../components/StatusText';

interface StaffOdApp {
  id: string;
  registerNumber: string;
  studentName: string;
  batchName: string;
  sectionName: string;
  odTitle: string;
  eventName: string;
  organizer: string;
  eventLocation: string;
  startDate: string;
  endDate: string;
  eligibilityStatus: string;
  isExceptionRequest: boolean;
  workflowStatus: string;
  currentApproverRole: string | null;
  reconciliationStatus: string;
  categoryName: string | null;
  submittedAt: string | null;
}

async function downloadSignedDoc(docId: string) {
  const signed = await apiFetch<{ downloadUrl: string; fileName: string }>(
    `/od/documents/${docId}/signed-url`
  );
  const res = await fetch(signed.downloadUrl);
  if (!res.ok) throw new Error('Failed to fetch signed document.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = signed.fileName || 'od-attachment';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// 1. STAFF OD QUEUE, CALENDAR & REPORTS (FACULTY / MENTOR / HOD / ADMIN)
// ---------------------------------------------------------------------------

export function StaffOdQueuePage() {
  const { user } = useAuth();
  const isApprover = Boolean(user && hasAnyRole(user.roles, ['MENTOR', 'HOD', 'ADMIN']));
  const isAdmin = Boolean(user && hasAnyRole(user.roles, ['ADMIN']));

  const { data: overview, isLoading } = useQuery({
    queryKey: ['od', 'staff-overview'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          totalApplications: number;
          approvedCount: number;
          pendingMentorCount: number;
          pendingHodCount: number;
          pendingFinalCount: number;
          exceptionRequestsCount: number;
          rejectedCount: number;
        };
        applications: StaffOdApp[];
        approvedCalendar: StaffOdApp[];
      }>('/od/staff/overview'),
  });

  const { data: pendingData } = useQuery({
    queryKey: ['od', 'approvals-pending'],
    queryFn: () => apiFetch<{ items: StaffOdApp[] }>('/od/approvals/pending'),
    enabled: isApprover,
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading Online Duty workspace...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Online Duty Approval Workflow &amp; Approved Calendar
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {isApprover ? 'OD Approval Queue & Governance' : 'Approved Student OD Calendar'}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isApprover && (
            <button
              type="button"
              onClick={() => downloadAuthenticatedFile('/od/reports?format=xlsx', 'studsrm-od-report.xlsx')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              Export OD XLSX
            </button>
          )}
          {isAdmin && (
            <Link
              to="/admin/od/settings"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
            >
              <Settings className="w-3.5 h-3.5" />
              OD Policies &amp; Categories
            </Link>
          )}
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        {[
          { label: 'Total Scoped ODs', value: overview?.metrics.totalApplications ?? 0 },
          { label: 'Pending Mentor', value: overview?.metrics.pendingMentorCount ?? 0 },
          { label: 'Pending HOD', value: overview?.metrics.pendingHodCount ?? 0 },
          { label: 'Pending Final', value: overview?.metrics.pendingFinalCount ?? 0 },
          { label: 'Approved ODs', value: overview?.metrics.approvedCount ?? 0 },
          { label: 'Exception Routes', value: overview?.metrics.exceptionRequestsCount ?? 0 },
        ].map((m) => (
          <div key={m.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Pending Actionable Approval Queue */}
      {isApprover && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Awaiting Your Review ({(pendingData?.items ?? []).length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(pendingData?.items ?? []).length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No OD applications are currently awaiting your approval stage.</p>
            ) : (
              (pendingData?.items ?? []).map((app) => (
                <Link
                  key={app.id}
                  to={`/od/review/${app.id}`}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{app.odTitle}</p>
                      {app.isExceptionRequest && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Attendance Exception
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      <span className="font-medium text-slate-700 dark:text-slate-200">{app.studentName}</span> (
                      <span className="font-mono">{app.registerNumber}</span> · {app.batchName} Sec {app.sectionName}) ·{' '}
                      <span className="font-mono">
                        {app.startDate} to {app.endDate}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <StatusText status={app.workflowStatus} />
                    <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">Review →</span>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>
      )}

      {/* Approved OD Calendar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-emerald-600" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Approved OD Schedule ({(overview?.approvedCalendar ?? []).length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">Student</th>
                <th className="px-6 py-3 font-semibold">Event / Title</th>
                <th className="px-6 py-3 font-semibold">Dates</th>
                <th className="px-6 py-3 font-semibold">Reconciliation</th>
                <th className="px-6 py-3 font-semibold text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(overview?.approvedCalendar ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-6 text-center text-slate-500">
                    No approved OD events in scope yet.
                  </td>
                </tr>
              ) : (
                (overview?.approvedCalendar ?? []).map((app) => (
                  <tr key={app.id}>
                    <td className="px-6 py-3">
                      <p className="font-medium text-slate-900 dark:text-white">{app.studentName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {app.registerNumber} · Sec {app.sectionName}
                      </p>
                    </td>
                    <td className="px-6 py-3">
                      <p className="font-medium">{app.odTitle}</p>
                      <p className="text-slate-500">{app.organizer}</p>
                    </td>
                    <td className="px-6 py-3 font-mono">
                      {app.startDate} → {app.endDate}
                    </td>
                    <td className="px-6 py-3">
                      <StatusText status={app.reconciliationStatus} />
                    </td>
                    <td className="px-6 py-3 text-right">
                      <Link
                        to={`/od/review/${app.id}`}
                        className="font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                      >
                        Inspect
                      </Link>
                    </td>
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
// 2. STAFF OD REVIEW & DECISION DETAIL PAGE
// ---------------------------------------------------------------------------

export function StaffOdReviewDetailPage() {
  const { applicationId } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [remarks, setRemarks] = useState('');
  const [internalRemarks, setInternalRemarks] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['od', 'detail', applicationId],
    queryFn: () =>
      apiFetch<{
        application: StaffOdApp & {
          studentEmail: string;
          departmentCode: string;
          semesterNumber: number;
          reason: string;
          exceptionJustification: string | null;
        };
        subjectsSnapshot: Array<{
          subjectCode: string;
          subjectName: string;
          totalClasses: number;
          attendedClasses: number;
          attendancePercentage: number | null;
          requiredPercentage: number;
          eligibilityStatus: string;
        }>;
        steps: Array<{
          id: string;
          stepType: string;
          stepOrder: number;
          assignedRole: string;
          status: string;
          remarks: string | null;
          internalRemarks: string | null;
          decisionAt: string | null;
        }>;
        history: Array<{
          id: string;
          action: string;
          newStatus: string;
          remarks: string | null;
          performedByEmail: string;
          performedByRole: string;
          performedAt: string;
        }>;
        attachments: Array<{
          id: string;
          fileName: string;
          fileSize: number;
        }>;
        attendanceLinks: Array<{
          id: string;
          previousStatus: string | null;
          newStatus: string;
          appliedPolicy: string;
        }>;
      }>(`/od/applications/${applicationId}`),
    enabled: Boolean(applicationId),
  });

  const actionMutation = useMutation({
    mutationFn: (action: 'approve' | 'reject' | 'request-information') =>
      apiFetch(`/od/approvals/${applicationId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ remarks, internalRemarks }),
      }),
    onSuccess: (_, action) => {
      setMsg({ type: 'ok', text: `Action "${action.replace(/-/g, ' ')}" recorded successfully.` });
      setRemarks('');
      setInternalRemarks('');
      queryClient.invalidateQueries({ queryKey: ['od', 'detail', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['od', 'approvals-pending'] });
      queryClient.invalidateQueries({ queryKey: ['od', 'staff-overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const reconcileMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; linkedCount: number; preservedQrCount: number }>(
        `/od/applications/${applicationId}/reconcile`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      setMsg({
        type: 'ok',
        text: `Attendance reconciliation complete: ${res.linkedCount} session(s) updated, ${res.preservedQrCount} genuine QR-present session(s) preserved.`,
      });
      queryClient.invalidateQueries({ queryKey: ['od', 'detail', applicationId] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading OD review dossier...</div>;
  if (!data) return <div className="p-6 text-sm text-rose-600">Application not found.</div>;

  const { application: app, subjectsSnapshot, steps, history, attachments, attendanceLinks } = data;
  const isHodOrAdmin = Boolean(user && hasAnyRole(user.roles, ['HOD', 'ADMIN']));
  const canReview =
    user &&
    ((app.workflowStatus === 'PENDING_MENTOR' && hasAnyRole(user.roles, ['MENTOR', 'ADMIN'])) ||
      (app.workflowStatus === 'PENDING_HOD' && hasAnyRole(user.roles, ['HOD', 'ADMIN'])) ||
      (app.workflowStatus === 'PENDING_FINAL_APPROVAL' && hasAnyRole(user.roles, ['HOD', 'ADMIN'])));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {app.studentName} · <span className="font-mono">{app.registerNumber}</span> · {app.batchName} Sec {app.sectionName}
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">{app.odTitle}</h1>
          <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs">
            <StatusText status={app.workflowStatus} />
            <span>·</span>
            <StatusText status={app.eligibilityStatus} />
          </div>
        </div>
        {isHodOrAdmin && app.workflowStatus === 'APPROVED' && (
          <button
            type="button"
            disabled={reconcileMutation.isPending}
            onClick={() => reconcileMutation.mutate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reconcile Phase 2 Attendance
          </button>
        )}
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-xl text-xs border ${
            msg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Decision Console */}
      {canReview && (
        <section className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Reviewer Decision Panel ({app.workflowStatus.replace(/_/g, ' ')})
          </h2>
          {app.isExceptionRequest && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
              <strong>Attendance Exception Route:</strong> Student has one or more subjects below threshold. Written justification remarks are mandatory to approve.
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Decision Remarks (Visible to Student)</label>
              <textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Enter approval remarks, rejection reason, or clarification requested..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Internal Reviewer Note (Staff-Only, Hidden from Student)</label>
              <textarea
                rows={3}
                value={internalRemarks}
                onChange={(e) => setInternalRemarks(e.target.value)}
                placeholder="Optional internal note for HOD / Admin..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={actionMutation.isPending}
              onClick={() => actionMutation.mutate('approve')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Approve &amp; Forward
            </button>
            <button
              type="button"
              disabled={actionMutation.isPending}
              onClick={() => actionMutation.mutate('request-information')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-amber-400 text-amber-800 dark:text-amber-300 text-xs font-semibold"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Request Information
            </button>
            <button
              type="button"
              disabled={actionMutation.isPending}
              onClick={() => actionMutation.mutate('reject')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-xs font-semibold"
            >
              <XCircle className="w-3.5 h-3.5" />
              Reject OD
            </button>
          </div>
        </section>
      )}

      {/* Details & Frozen Subject Attendance */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Application Dossier</h2>
          <dl className="grid sm:grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-slate-500">Event &amp; Organizer</dt>
              <dd className="font-medium text-slate-900 dark:text-white mt-0.5">
                {app.eventName} — {app.organizer}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Venue &amp; Dates</dt>
              <dd className="font-mono mt-0.5">
                {app.eventLocation} · {app.startDate} to {app.endDate}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-slate-500">Student Justification</dt>
              <dd className="text-slate-800 dark:text-slate-200 mt-0.5 leading-relaxed">{app.reason}</dd>
            </div>
            {app.exceptionJustification && (
              <div className="sm:col-span-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
                <dt className="font-semibold text-amber-800 dark:text-amber-300">Attendance Exception Justification</dt>
                <dd className="mt-1">{app.exceptionJustification}</dd>
              </div>
            )}
          </dl>

          {/* Attachments */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Private Supporting Documents ({attachments.length})
            </h3>
            {attachments.length === 0 ? (
              <p className="text-xs text-slate-500 mt-1">No supporting files uploaded.</p>
            ) : (
              <div className="mt-2 space-y-2">
                {attachments.map((doc) => (
                  <div key={doc.id} className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                    <span className="flex items-center gap-2 font-medium truncate">
                      <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                      {doc.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadSignedDoc(doc.id).catch((e) => setMsg({ type: 'err', text: e.message }))}
                      className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-400 hover:underline shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Approval Steps (including staff internal notes) */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Workflow Stages</h3>
            {steps.map((s) => (
              <div key={s.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold">
                    Stage {s.stepOrder}: {s.stepType} ({s.assignedRole})
                  </span>
                  <StatusText status={s.status} />
                </div>
                {s.remarks && <p className="mt-1 text-slate-700 dark:text-slate-300">Remarks: {s.remarks}</p>}
                {s.internalRemarks && (
                  <p className="mt-1 text-indigo-700 dark:text-indigo-400 font-medium">
                    Internal Staff Note: {s.internalRemarks}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Subject-Wise Attendance Eligibility Snapshot
            </h2>
            <div className="space-y-2 text-xs">
              {subjectsSnapshot.map((s) => (
                <div key={s.subjectCode} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <div>
                    <span className="font-mono font-semibold mr-1.5">{s.subjectCode}</span>
                    <span>{s.subjectName}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono">
                    <strong>{s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : 'N/A'}</strong>
                    <StatusText status={s.eligibilityStatus} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Audit History</h2>
            <div className="space-y-2.5 text-xs">
              {history.map((h) => (
                <div key={h.id} className="border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0">
                  <div className="flex justify-between">
                    <span className="font-semibold">{h.action.replace(/_/g, ' ')}</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(h.performedAt).toLocaleString()}
                    </span>
                  </div>
                  {h.remarks && <p className="text-slate-600 dark:text-slate-300 mt-0.5">{h.remarks}</p>}
                  <p className="font-mono text-[11px] text-slate-400">
                    {h.performedByEmail} ({h.performedByRole})
                  </p>
                </div>
              ))}
            </div>
          </div>

          {attendanceLinks.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-xs">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                Reconciled Phase 2 Sessions ({attendanceLinks.length})
              </h2>
              {attendanceLinks.map((l) => (
                <div key={l.id} className="font-mono py-1 flex justify-between">
                  <span>
                    {l.previousStatus || 'NONE'} → <strong>{l.newStatus}</strong>
                  </span>
                  <span className="text-slate-400">{l.appliedPolicy}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. ADMIN OD POLICY, CATEGORIES & AUDIT GOVERNANCE
// ---------------------------------------------------------------------------

export function AdminOdGovernancePage() {
  const queryClient = useQueryClient();
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: policyData } = useQuery({
    queryKey: ['od', 'policies'],
    queryFn: () =>
      apiFetch<{
        policy: {
          minimumAttendancePercentage: number;
          mentorReviewRequired: boolean;
          hodReviewRequired: boolean;
          finalApprovalRequired: boolean;
          finalApproverRole: 'HOD' | 'ADMIN';
          exceptionWorkflowEnabled: boolean;
          odAttendancePolicy: string;
          maxApplicationDays: number;
          allowPastDateRequests: boolean;
          allowOverlappingApplications: boolean;
          policyVersion: number;
        };
      }>('/od/policies'),
  });

  const { data: catsData } = useQuery({
    queryKey: ['od', 'categories'],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: string; categoryName: string; categoryCode: string; requiresDocument: boolean; isActive: boolean }>;
      }>('/od/categories'),
  });

  const { data: auditData } = useQuery({
    queryKey: ['od', 'audit-logs'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          odTitle: string;
          action: string;
          remarks: string | null;
          performedByEmail: string;
          performedByRole: string;
          performedAt: string;
        }>;
      }>('/od/audit-logs'),
  });

  const p = policyData?.policy;
  const [minAtt, setMinAtt] = useState('75');
  const [maxDays, setMaxDays] = useState('10');
  const [finalRole, setFinalRole] = useState<'HOD' | 'ADMIN'>('ADMIN');
  const [attPolicy, setAttPolicy] = useState('RECORD_OD_STATUS');
  const [excEnabled, setExcEnabled] = useState(true);
  const [catName, setCatName] = useState('');
  const [catCode, setCatCode] = useState('');

  const savePolicyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/od/policies', {
        method: 'PUT',
        body: JSON.stringify({
          minimumAttendancePercentage: Number(minAtt),
          maxApplicationDays: Number(maxDays),
          finalApproverRole: finalRole,
          odAttendancePolicy: attPolicy,
          exceptionWorkflowEnabled: excEnabled,
          reason: 'Updated via Admin OD Policy Settings',
        }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'OD policy saved and version incremented.' });
      queryClient.invalidateQueries({ queryKey: ['od', 'policies'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const addCatMutation = useMutation({
    mutationFn: () =>
      apiFetch('/od/categories', {
        method: 'POST',
        body: JSON.stringify({ categoryName: catName, categoryCode: catCode, requiresDocument: true }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: `Created OD category ${catName}.` });
      setCatName('');
      setCatCode('');
      queryClient.invalidateQueries({ queryKey: ['od', 'categories'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          OD Policy Engine · Policy Version v{p?.policyVersion ?? 1}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Admin OD Policy &amp; Category Governance
        </h1>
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

      {/* Policy Controls */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Eligibility, Approval Chain &amp; Phase 2 Attendance Reconciliation Policy
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Minimum Subject Attendance (%)</label>
            <input
              type="number"
              min={50}
              max={95}
              value={minAtt}
              onChange={(e) => setMinAtt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Max OD Application Days</label>
            <input
              type="number"
              min={1}
              max={30}
              value={maxDays}
              onChange={(e) => setMaxDays(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Final Approver Role</label>
            <select
              value={finalRole}
              onChange={(e) => setFinalRole(e.target.value as 'HOD' | 'ADMIN')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="ADMIN">Admin (3-Stage: Mentor → HOD → Admin)</option>
              <option value="HOD">HOD (2-Stage: Mentor → HOD)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Phase 2 Attendance Reconciliation Mode</label>
            <select
              value={attPolicy}
              onChange={(e) => setAttPolicy(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="RECORD_OD_STATUS">Record OD Status (Preserves QR-Marked PRESENT)</option>
              <option value="COUNT_AS_PRESENT_IF_ABSENT">Convert Absent to OD Present Credit</option>
              <option value="DO_NOT_MODIFY">Do Not Auto-Modify Attendance Records</option>
            </select>
          </div>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={excEnabled} onChange={(e) => setExcEnabled(e.target.checked)} />
              Enable Mentor Exception Route (&lt; Threshold)
            </label>
          </div>
        </div>
        <button
          type="button"
          disabled={savePolicyMutation.isPending}
          onClick={() => savePolicyMutation.mutate()}
          className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
        >
          Save OD Policy
        </button>
      </section>

      {/* Categories */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">OD Categories</h2>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addCatMutation.mutate();
            }}
          >
            <input
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Category Name"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
            />
            <input
              required
              value={catCode}
              onChange={(e) => setCatCode(e.target.value)}
              placeholder="CODE"
              className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
            />
            <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold">
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(catsData?.items ?? []).map((c) => (
            <div key={c.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between">
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">{c.categoryName}</p>
                <p className="font-mono text-[11px] text-slate-500">{c.categoryCode}</p>
              </div>
              <StatusText status={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
            </div>
          ))}
        </div>
      </section>

      {/* Audit Logs */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">OD Workflow Audit Trail</h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {(auditData?.items ?? []).slice(0, 15).map((a) => (
            <div key={a.id} className="px-6 py-3 flex items-start justify-between gap-4 text-xs">
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">
                  {a.action.replace(/_/g, ' ')} — {a.odTitle}
                </p>
                {a.remarks && <p className="text-slate-600 dark:text-slate-400 mt-0.5">{a.remarks}</p>}
                <p className="font-mono text-slate-400">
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
