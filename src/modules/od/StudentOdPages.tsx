import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch, getAccessToken } from '../../services/api';
import { StatusText } from '../../components/StatusText';

interface EligibilitySubject {
  subjectCode: string;
  subjectName: string;
  totalClasses: number;
  attendedClasses: number;
  attendancePercentage: number | null;
  requiredPercentage: number;
  eligibilityStatus: string;
}

interface EligibilityResult {
  eligibilityStatus: string;
  canSubmit: boolean;
  requiresExceptionRoute: boolean;
  explanation: string;
  subjectsBelowThreshold: string[];
  subjects: EligibilitySubject[];
}

interface OdApplicationSummary {
  id: string;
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
  categoryName?: string | null;
  submittedAt: string | null;
  createdAt: string;
}

async function downloadPrivateOdDocument(docId: string) {
  const signed = await apiFetch<{ downloadUrl: string; fileName: string }>(
    `/od/documents/${docId}/signed-url`
  );
  const res = await fetch(signed.downloadUrl);
  if (!res.ok) throw new Error('Unable to retrieve private document.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = signed.fileName || 'od-document';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// 1. STUDENT OD DASHBOARD
// ---------------------------------------------------------------------------

export function StudentOdDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['od', 'student-overview'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          totalApplications: number;
          approvedCount: number;
          pendingCount: number;
          rejectedCount: number;
        };
        eligibility: EligibilityResult;
        policy: {
          minimumAttendancePercentage: number;
          exceptionWorkflowEnabled: boolean;
          maxApplicationDays: number;
        };
        recentApplications: OdApplicationSummary[];
      }>('/od/student/overview'),
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading Online Duty portal...</div>;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Online Duty (OD) Workflow · Subject-Wise Attendance Policy ({data.policy.minimumAttendancePercentage}%)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Online Duty (OD) Applications
          </h1>
        </div>
        <Link
          to="/student/od/apply"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Apply for OD
        </Link>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total OD Requests', value: data.metrics.totalApplications },
          { label: 'Approved', value: data.metrics.approvedCount },
          { label: 'In Review / Pending', value: data.metrics.pendingCount },
          { label: 'Rejected', value: data.metrics.rejectedCount },
        ].map((m) => (
          <div key={m.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-1">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Live Subject-Wise Eligibility Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Live Subject-Wise Attendance Eligibility (Phase 2 Attendance Engine)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {data.eligibility.explanation}
            </p>
          </div>
          <StatusText status={data.eligibility.eligibilityStatus} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-2.5 font-semibold">Subject</th>
                <th className="px-6 py-2.5 font-semibold">Classes Attended</th>
                <th className="px-6 py-2.5 font-semibold">Current %</th>
                <th className="px-6 py-2.5 font-semibold">Required %</th>
                <th className="px-6 py-2.5 font-semibold">Eligibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.eligibility.subjects.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-5 text-center text-slate-500">
                    No attendance sessions conducted yet.
                  </td>
                </tr>
              ) : (
                data.eligibility.subjects.map((sub) => (
                  <tr key={sub.subjectCode}>
                    <td className="px-6 py-2.5">
                      <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-400 mr-2">
                        {sub.subjectCode}
                      </span>
                      <span className="text-slate-900 dark:text-slate-100">{sub.subjectName}</span>
                    </td>
                    <td className="px-6 py-2.5 font-mono tabular-nums">
                      {sub.attendedClasses} / {sub.totalClasses}
                    </td>
                    <td className="px-6 py-2.5 font-mono tabular-nums font-semibold">
                      {sub.attendancePercentage !== null ? `${sub.attendancePercentage.toFixed(1)}%` : 'N/A'}
                    </td>
                    <td className="px-6 py-2.5 font-mono tabular-nums text-slate-500">
                      {sub.requiredPercentage}%
                    </td>
                    <td className="px-6 py-2.5">
                      <StatusText status={sub.eligibilityStatus} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Applications List */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            My OD Applications
          </h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.recentApplications.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">You have not submitted any Online Duty applications yet.</p>
          ) : (
            data.recentApplications.map((app) => (
              <Link
                key={app.id}
                to={`/student/od/${app.id}`}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{app.odTitle}</p>
                    {app.isExceptionRequest && (
                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        · Mentor Exception Route
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {app.eventName} · {app.organizer} ·{' '}
                    <span className="font-mono">
                      {app.startDate} to {app.endDate}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <StatusText status={app.workflowStatus} />
                </div>
              </Link>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. STUDENT OD APPLICATION FORM (AUTO-POPULATED + LIVE SUBJECT ELIGIBILITY)
// ---------------------------------------------------------------------------

export function StudentOdApplyPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: eligData, isLoading } = useQuery({
    queryKey: ['od', 'eligibility-check'],
    queryFn: () =>
      apiFetch<{
        student: {
          registerNumber: string;
          fullName: string;
          institutionalEmail: string;
          departmentCode: string;
          departmentName: string;
          programmeName: string;
          batchName: string;
          sectionName: string;
          currentSemester: number;
        };
        assignedMentor: { fullName: string; email: string } | null;
        policy: {
          minimumAttendancePercentage: number;
          maxApplicationDays: number;
          partialDayEnabled: boolean;
          requireSupportingDocument: boolean;
        };
        eligibility: EligibilityResult;
      }>('/od/eligibility/check', { method: 'POST', body: JSON.stringify({}) }),
  });

  const { data: catData } = useQuery({
    queryKey: ['od', 'categories'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; categoryName: string; requiresDocument: boolean; isActive: boolean }> }>(
        '/od/categories'
      ),
  });

  const activeCategories = (catData?.items ?? []).filter((c) => c.isActive);

  const [odCategoryId, setOdCategoryId] = useState('');
  const [odTitle, setOdTitle] = useState('');
  const [eventName, setEventName] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [organizerContact, setOrganizerContact] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 4);
    return d.toISOString().slice(0, 10);
  });
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [reason, setReason] = useState('');
  const [exceptionJustification, setExceptionJustification] = useState('');
  const [supportingFile, setSupportingFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrText(null);
    try {
      const created = await apiFetch<{ application: { id: string } }>('/od/applications', {
        method: 'POST',
        body: JSON.stringify({
          odCategoryId: odCategoryId || activeCategories[0]?.id || null,
          odTitle,
          eventName,
          organizer,
          organizerContact: organizerContact || null,
          eventLocation,
          startDate,
          endDate,
          startTime: startDate === endDate && startTime ? startTime : null,
          endTime: startDate === endDate && endTime ? endTime : null,
          reason,
          exceptionJustification: eligData?.eligibility.requiresExceptionRoute ? exceptionJustification : null,
          submitImmediately: true,
        }),
      });

      if (supportingFile) {
        const form = new FormData();
        form.append('file', supportingFile);
        form.append('documentCategory', 'EVENT_INVITATION');
        const token = getAccessToken();
        const upRes = await fetch(`/api/v1/od/applications/${created.application.id}/documents`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
          credentials: 'include',
        });
        if (!upRes.ok) {
          const j = await upRes.json().catch(() => ({}));
          throw new Error(j.error || 'OD created, but supporting document upload failed.');
        }
      }

      queryClient.invalidateQueries({ queryKey: ['od'] });
      navigate(`/student/od/${created.application.id}`);
    } catch (err) {
      setErrText(err instanceof Error ? err.message : 'Failed to submit OD application.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Checking live subject-wise attendance eligibility...</div>;
  if (!eligData) return null;

  const { student, assignedMentor, eligibility, policy } = eligData;

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Online Duty Application · Server-Verified Identity &amp; Subject Eligibility
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Apply for Online Duty (OD)
          </h1>
        </div>
        <Link to="/student/od" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
          Back to OD Hub
        </Link>
      </div>

      {/* Auto-Populated Verified Student Profile (Read-Only) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          Auto-Populated Verified Student Identity (Locked from Database)
        </div>
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-4 text-xs">
          <div>
            <dt className="text-slate-500">Student Name</dt>
            <dd className="font-semibold text-slate-900 dark:text-white mt-0.5">{student.fullName}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Register Number</dt>
            <dd className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">{student.registerNumber}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Academic Scope</dt>
            <dd className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
              {student.departmentCode} · {student.batchName} · Sem {student.currentSemester} / Sec {student.sectionName}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Assigned Mentor (Stage 1 Reviewer)</dt>
            <dd className="text-slate-800 dark:text-slate-200 mt-0.5">
              {assignedMentor ? `${assignedMentor.fullName} (${assignedMentor.email})` : 'Department Mentor Pool'}
            </dd>
          </div>
        </dl>
      </section>

      {/* Live Subject-Wise Eligibility Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Subject-Wise Attendance Eligibility Check (Minimum {policy.minimumAttendancePercentage}% Required Per Subject)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{eligibility.explanation}</p>
          </div>
          <StatusText status={eligibility.eligibilityStatus} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-2.5 font-semibold">Subject</th>
                <th className="px-6 py-2.5 font-semibold">Attended</th>
                <th className="px-6 py-2.5 font-semibold">Percentage</th>
                <th className="px-6 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {eligibility.subjects.map((sub) => (
                <tr key={sub.subjectCode}>
                  <td className="px-6 py-2.5">
                    <span className="font-mono font-semibold mr-2">{sub.subjectCode}</span>
                    {sub.subjectName}
                  </td>
                  <td className="px-6 py-2.5 font-mono tabular-nums">
                    {sub.attendedClasses} / {sub.totalClasses}
                  </td>
                  <td className="px-6 py-2.5 font-mono tabular-nums font-semibold">
                    {sub.attendancePercentage !== null ? `${sub.attendancePercentage.toFixed(1)}%` : 'N/A'}
                  </td>
                  <td className="px-6 py-2.5">
                    <StatusText status={sub.eligibilityStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {errText && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errText}</span>
        </div>
      )}

      {/* Application Form */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">OD Category</label>
              <select
                value={odCategoryId || activeCategories[0]?.id || ''}
                onChange={(e) => setOdCategoryId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.categoryName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">OD Application Title</label>
              <input
                required
                minLength={4}
                value={odTitle}
                onChange={(e) => setOdTitle(e.target.value)}
                placeholder="e.g. Smart India Hackathon Regional Finale"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Event / Activity Name</label>
              <input
                required
                minLength={3}
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                placeholder="e.g. SIH 2026 Hardware Track"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Organizer / Institution</label>
              <input
                required
                minLength={2}
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="e.g. IIT Madras / IEEE CS"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Venue / Location</label>
              <input
                required
                minLength={2}
                value={eventLocation}
                onChange={(e) => setEventLocation(e.target.value)}
                placeholder="e.g. Chennai, Tamil Nadu"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Organizer Contact (Optional)</label>
              <input
                value={organizerContact}
                onChange={(e) => setOrganizerContact(e.target.value)}
                placeholder="Coordinator email or phone"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Start Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">End Date (Max {policy.maxApplicationDays} days)</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            {startDate === endDate && policy.partialDayEnabled && (
              <>
                <div>
                  <label className="block text-xs font-medium mb-1">Start Time (Optional Partial Day)</label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">End Time (Optional Partial Day)</label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Purpose &amp; Academic Relevance</label>
            <textarea
              required
              minLength={10}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain your participation role, paper/project details, and expected academic outcome..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          {eligibility.requiresExceptionRoute && (
            <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4" />
                Attendance Exception Justification Required ({eligibility.subjectsBelowThreshold.join(', ')})
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                One or more subjects are below {policy.minimumAttendancePercentage}%. Provide a formal justification for your Mentor to review under the departmental exception route.
              </p>
              <textarea
                required
                minLength={10}
                rows={3}
                value={exceptionJustification}
                onChange={(e) => setExceptionJustification(e.target.value)}
                placeholder="Explain how missed lectures will be covered and why this event warrants a Mentor exception..."
                className="w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">
              Supporting Document (Invitation / Registration Proof — PDF, PNG, JPG, WEBP; Private &amp; Signed Access)
            </label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setSupportingFile(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-50 dark:file:bg-indigo-950 file:text-indigo-700 dark:file:text-indigo-300 file:font-semibold"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting || !eligibility.canSubmit}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Submitting OD Application...' : 'Submit OD Application'}
            </button>
            <Link
              to="/student/od"
              className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Cancel
            </Link>
          </div>
        </form>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. STUDENT OD DETAIL & MULTI-STAGE APPROVAL TIMELINE
// ---------------------------------------------------------------------------

export function StudentOdDetailPage() {
  const { applicationId } = useParams();
  const queryClient = useQueryClient();
  const [clarification, setClarification] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['od', 'detail', applicationId],
    queryFn: () =>
      apiFetch<{
        application: OdApplicationSummary & {
          registerNumber: string;
          studentName: string;
          departmentCode: string;
          batchName: string;
          sectionName: string;
          semesterNumber: number;
          reason: string;
          exceptionJustification: string | null;
          organizerContact: string | null;
        };
        subjectsSnapshot: EligibilitySubject[];
        steps: Array<{
          id: string;
          stepType: string;
          stepOrder: number;
          assignedRole: string;
          status: string;
          remarks: string | null;
          decisionAt: string | null;
        }>;
        history: Array<{
          id: string;
          action: string;
          previousStatus: string | null;
          newStatus: string;
          remarks: string | null;
          performedByEmail: string;
          performedByRole: string;
          performedAt: string;
        }>;
        attachments: Array<{
          id: string;
          documentCategory: string;
          fileName: string;
          mimeType: string;
          fileSize: number;
          uploadedAt: string;
        }>;
        attendanceLinks: Array<{
          id: string;
          appliedPolicy: string;
          previousStatus: string | null;
          newStatus: string;
          reconciledAt: string;
        }>;
      }>(`/od/applications/${applicationId}`),
    enabled: Boolean(applicationId),
  });

  const respondMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/od/approvals/${applicationId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ response: clarification }),
      }),
    onSuccess: () => {
      setClarification('');
      setMsg({ type: 'ok', text: 'Clarification submitted and application returned to reviewer queue.' });
      queryClient.invalidateQueries({ queryKey: ['od', 'detail', applicationId] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/od/applications/${applicationId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by student.' }),
      }),
    onSuccess: () => {
      setMsg({ type: 'ok', text: 'OD application cancelled.' });
      queryClient.invalidateQueries({ queryKey: ['od', 'detail', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['od', 'student-overview'] });
    },
    onError: (e: Error) => setMsg({ type: 'err', text: e.message }),
  });

  if (isLoading) return <div className="p-6 text-sm text-slate-500">Loading OD application details...</div>;
  if (!data) return <div className="p-6 text-sm text-rose-600">OD application not found.</div>;

  const { application: app, subjectsSnapshot, steps, history, attachments, attendanceLinks } = data;
  const canCancel = ['DRAFT', 'PENDING_MENTOR', 'PENDING_HOD', 'PENDING_FINAL_APPROVAL', 'NEEDS_INFORMATION'].includes(
    app.workflowStatus
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {app.categoryName || 'Online Duty'} · <span className="font-mono">{app.startDate} to {app.endDate}</span>
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {app.odTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs">
            <StatusText status={app.workflowStatus} />
            <span className="text-slate-400">·</span>
            <StatusText status={app.eligibilityStatus} />
            {app.workflowStatus === 'APPROVED' && (
              <>
                <span className="text-slate-400">·</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  Attendance Reconciliation: {app.reconciliationStatus}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canCancel && (
            <button
              type="button"
              disabled={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-xs font-semibold"
            >
              <XCircle className="w-3.5 h-3.5" />
              Cancel Request
            </button>
          )}
          <Link
            to="/student/od"
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            Back to OD Hub
          </Link>
        </div>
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

      {/* Clarification Response Box */}
      {app.workflowStatus === 'NEEDS_INFORMATION' && (
        <section className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Reviewer Requested Additional Information
          </h2>
          <textarea
            rows={3}
            value={clarification}
            onChange={(e) => setClarification(e.target.value)}
            placeholder="Provide your clarification or updated event details..."
            className="w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={respondMutation.isPending || clarification.trim().length < 5}
            onClick={() => respondMutation.mutate()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            Submit Clarification &amp; Resume Review
          </button>
        </section>
      )}

      {/* Multi-Stage Approval Stepper */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
          Approval Workflow Progression
        </h2>
        <div className="grid sm:grid-cols-3 gap-4">
          {steps.map((step) => (
            <div
              key={step.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-semibold text-slate-500">
                  Stage {step.stepOrder} · {step.stepType}
                </span>
                <StatusText status={step.status} />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
                {step.remarks || `Assigned to ${step.assignedRole}`}
              </p>
              {step.decisionAt && (
                <p className="text-[11px] font-mono text-slate-400 mt-2">
                  {new Date(step.decisionAt).toLocaleString()}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Event Details + Attachments */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Event &amp; Application Details</h2>
          <dl className="grid sm:grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-slate-500">Event Name</dt>
              <dd className="font-medium text-slate-900 dark:text-white mt-0.5">{app.eventName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Organizer</dt>
              <dd className="font-medium text-slate-900 dark:text-white mt-0.5">{app.organizer}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Location</dt>
              <dd className="text-slate-800 dark:text-slate-200 mt-0.5">{app.eventLocation}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Dates</dt>
              <dd className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                {app.startDate} to {app.endDate}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-slate-500">Purpose &amp; Reason</dt>
              <dd className="text-slate-800 dark:text-slate-200 mt-0.5 leading-relaxed">{app.reason}</dd>
            </div>
            {app.exceptionJustification && (
              <div className="sm:col-span-2 p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
                <dt className="font-semibold text-amber-800 dark:text-amber-300">Mentor Exception Justification</dt>
                <dd className="text-slate-700 dark:text-slate-300 mt-1">{app.exceptionJustification}</dd>
              </div>
            )}
          </dl>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5" />
              Private Supporting Documents ({attachments.length})
            </h3>
            {attachments.length === 0 ? (
              <p className="text-xs text-slate-500 mt-2">No documents attached.</p>
            ) : (
              <div className="mt-2 space-y-2">
                {attachments.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span className="truncate font-medium">{doc.fileName}</span>
                      <span className="font-mono text-slate-400">({Math.ceil(doc.fileSize / 1024)} KB)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadPrivateOdDocument(doc.id).catch((e) => setMsg({ type: 'err', text: e.message }))}
                      className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-400 font-semibold hover:underline shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Signed Download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Frozen Attendance Eligibility Snapshot & Timeline */}
        <section className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Frozen Attendance Snapshot at Submission
            </h2>
            <div className="space-y-2 text-xs">
              {subjectsSnapshot.map((s) => (
                <div key={s.subjectCode} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <div>
                    <span className="font-mono font-semibold mr-1.5">{s.subjectCode}</span>
                    <span className="text-slate-600 dark:text-slate-400">{s.subjectName}</span>
                  </div>
                  <span className="font-mono tabular-nums font-semibold">
                    {s.attendancePercentage !== null ? `${s.attendancePercentage.toFixed(1)}%` : 'N/A'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Immutable Audit Timeline
            </h2>
            <div className="space-y-3">
              {history.map((h) => (
                <div key={h.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2.5 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {h.action.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(h.performedAt).toLocaleString()}
                    </span>
                  </div>
                  {h.remarks && <p className="text-slate-600 dark:text-slate-300 mt-1">{h.remarks}</p>}
                  <p className="font-mono text-[11px] text-slate-400 mt-0.5">
                    {h.performedByEmail} ({h.performedByRole})
                  </p>
                </div>
              ))}
            </div>
          </div>

          {attendanceLinks.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-2 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-emerald-600" />
                Phase 2 Attendance Reconciliation ({attendanceLinks.length} sessions)
              </h2>
              <div className="space-y-1.5 text-xs font-mono">
                {attendanceLinks.map((lnk) => (
                  <div key={lnk.id} className="flex justify-between">
                    <span>
                      {lnk.previousStatus || 'UNMARKED'} → <strong>{lnk.newStatus}</strong>
                    </span>
                    <span className="text-slate-400">{lnk.appliedPolicy}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
