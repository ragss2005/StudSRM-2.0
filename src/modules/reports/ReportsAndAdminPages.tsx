import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCheck,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Server,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { StatusText } from '../../components/StatusText';
import type { NotificationItem } from '../../types/studsrm';
import { hasAnyRole } from '../../utils/rbac';

// ---------------------------------------------------------------------------
// 1. AUTOMATED REPORTS CENTER (14 Official Report Types, PDF / XLSX / CSV)
// ---------------------------------------------------------------------------

interface ReportCatalogItem {
  key: string;
  label: string;
  description: string;
}

interface GeneratedReportRow {
  id: string;
  reportType: string;
  reportTitle: string;
  format: 'PDF' | 'XLSX' | 'CSV';
  rowCount: number;
  fileName: string;
  fileSize: number;
  status: string;
  createdAt: string;
  expiresAt: string;
}

export function ReportsCenterPage() {
  const queryClient = useQueryClient();
  const [reportType, setReportType] = useState('STUDENT_ACADEMIC');
  const [format, setFormat] = useState<'PDF' | 'XLSX' | 'CSV'>('PDF');
  const [batch, setBatch] = useState('');
  const [section, setSection] = useState('');
  const [semester, setSemester] = useState('');
  const [attendanceThreshold, setAttendanceThreshold] = useState('');
  const [cgpaMin, setCgpaMin] = useState('');
  const [cgpaMax, setCgpaMax] = useState('');
  const [internshipStatus, setInternshipStatus] = useState('');
  const [certificationStatus, setCertificationStatus] = useState('');
  const [subject, setSubject] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const { data: catalogData } = useQuery({
    queryKey: ['reports', 'catalog'],
    queryFn: () => apiFetch<{ reportTypes: ReportCatalogItem[] }>('/reports/catalog'),
  });

  const { data: historyData, isLoading: historyLoading } = useQuery({
    queryKey: ['reports', 'history'],
    queryFn: () => apiFetch<{ items: GeneratedReportRow[] }>('/reports'),
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<{ report: GeneratedReportRow }>('/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          reportType,
          format,
          filters: {
            batch: batch || undefined,
            section: section || undefined,
            semester: semester ? Number(semester) : undefined,
            attendanceThreshold: attendanceThreshold ? Number(attendanceThreshold) : undefined,
            cgpaMin: cgpaMin ? Number(cgpaMin) : undefined,
            cgpaMax: cgpaMax ? Number(cgpaMax) : undefined,
            internshipStatus: internshipStatus || undefined,
            certificationStatus: certificationStatus || undefined,
            subject: subject.trim() || undefined,
          },
        }),
      });
      await downloadAuthenticatedFile(`/reports/${res.report.id}/download`, res.report.fileName);
      return res.report;
    },
    onSuccess: (report) => {
      setErrorMessage(null);
      setStatusMessage(
        `Generated ${report.reportTitle} (${report.format}, ${report.rowCount} rows) — download started.`
      );
      queryClient.invalidateQueries({ queryKey: ['reports', 'history'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err: Error) => {
      setStatusMessage(null);
      setErrorMessage(err.message || 'Failed to generate report.');
    },
  });

  const selectedMeta = catalogData?.reportTypes.find((r) => r.key === reportType);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Role-Scoped Exports · Branded PDF, Formula-Safe Excel (XLSX) &amp; CSV
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Automated Reports Center
        </h1>
      </div>

      {/* Report Builder */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Generate Institutional Report
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Every report enforces server-side row-level authorization and is archived for secure re-download.
        </p>

        {statusMessage && (
          <div className="mt-4 p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div className="mt-4 p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-800 dark:text-rose-200">
            {errorMessage}
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Report Type (14 Official Templates)
            </label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              {(catalogData?.reportTypes ?? []).map((rt) => (
                <option key={rt.key} value={rt.key}>
                  {rt.label}
                </option>
              ))}
            </select>
            {selectedMeta && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                {selectedMeta.description}
              </p>
            )}
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Export Format
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['PDF', 'XLSX', 'CSV'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    format === fmt
                      ? 'bg-indigo-700 border-indigo-700 text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-3 flex items-end">
            <button
              type="button"
              disabled={generateMutation.isPending}
              onClick={() => generateMutation.mutate()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50"
            >
              {format === 'PDF' ? (
                <FileText className="w-4 h-4" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              {generateMutation.isPending ? 'Generating...' : `Generate ${format}`}
            </button>
          </div>
        </div>

        {/* Optional Filters Grid */}
        <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Batch</label>
            <select
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="">All Batches</option>
              <option value="2024-2028">2024-2028</option>
              <option value="2023-2027">2023-2027</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Section</label>
            <select
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="">All Sections</option>
              <option value="A">Section A</option>
              <option value="B">Section B</option>
              <option value="C">Section C</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Semester</label>
            <input
              type="number"
              min="1"
              max="8"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder="Any"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Attendance Below (%)
            </label>
            <input
              type="number"
              min="0"
              max="100"
              value={attendanceThreshold}
              onChange={(e) => setAttendanceThreshold(e.target.value)}
              placeholder="e.g. 75"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Subject Filter
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. 21CSC201J"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Min CGPA</label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="10"
              value={cgpaMin}
              onChange={(e) => setCgpaMin(e.target.value)}
              placeholder="0.0"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Max CGPA</label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="10"
              value={cgpaMax}
              onChange={(e) => setCgpaMax(e.target.value)}
              placeholder="10.0"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Internship Status
            </label>
            <select
              value={internshipStatus}
              onChange={(e) => setInternshipStatus(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="">Any</option>
              <option value="VERIFIED">Has Verified Internship</option>
              <option value="NONE">No Internship</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Certification Status
            </label>
            <select
              value={certificationStatus}
              onChange={(e) => setCertificationStatus(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="">Any</option>
              <option value="VERIFIED">Has Verified Certification</option>
              <option value="NONE">No Verified Certification</option>
            </select>
          </div>
        </div>
      </section>

      {/* Report History */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Generated Report History
          </h2>
          <span className="text-xs font-mono text-slate-500">
            {historyData?.items.length ?? 0} archived report(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">Report</th>
                <th className="px-6 py-3 font-semibold">Format</th>
                <th className="px-6 py-3 font-semibold">Rows</th>
                <th className="px-6 py-3 font-semibold">Size</th>
                <th className="px-6 py-3 font-semibold">Generated</th>
                <th className="px-6 py-3 font-semibold text-right">Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {historyLoading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-6 text-center text-slate-500">
                    Loading report archive...
                  </td>
                </tr>
              ) : (historyData?.items.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-500">
                    No reports generated yet. Select a report type above to export.
                  </td>
                </tr>
              ) : (
                historyData!.items.map((rep) => (
                  <tr key={rep.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3.5">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {rep.reportTitle}
                      </p>
                      <p className="text-xs font-mono text-slate-500 truncate max-w-xs">
                        {rep.fileName}
                      </p>
                    </td>
                    <td className="px-6 py-3.5 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {rep.format}
                    </td>
                    <td className="px-6 py-3.5 font-mono tabular-nums text-xs">
                      {rep.rowCount}
                    </td>
                    <td className="px-6 py-3.5 font-mono tabular-nums text-xs text-slate-500">
                      {(rep.fileSize / 1024).toFixed(1)} KB
                    </td>
                    <td className="px-6 py-3.5 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {new Date(rep.createdAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthenticatedFile(`/reports/${rep.id}/download`, rep.fileName)
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </button>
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
// 2. SMART NOTIFICATIONS & ALERT CENTER
// ---------------------------------------------------------------------------

export function NotificationsCenterPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canScanAlerts = Boolean(user && hasAnyRole(user.roles, ['MENTOR', 'HOD', 'ADMIN']));
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [scanSummary, setScanSummary] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ items: NotificationItem[] }>('/notifications'),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const scanAlertsMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        dispatched: number;
        suppressedDuplicates: number;
        scannedStudents: number;
      }>('/notifications/scan-alerts', { method: 'POST' }),
    onSuccess: (res) => {
      setScanSummary(
        `Scanned ${res.scannedStudents} authorized student(s): ${res.dispatched} new alert(s) dispatched, ${res.suppressedDuplicates} duplicate alert(s) suppressed within 24h.`
      );
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const items = (data?.items ?? []).filter((n) => (!unreadOnly ? true : !n.isRead));
  const unreadCount = (data?.items ?? []).filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Role-Scoped Institutional Alerts · 24-Hour Duplicate Suppression
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Notifications &amp; Smart Alerts
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canScanAlerts && (
            <button
              type="button"
              disabled={scanAlertsMutation.isPending}
              onClick={() => scanAlertsMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Bell className="w-3.5 h-3.5" />
              {scanAlertsMutation.isPending ? 'Scanning...' : 'Scan & Dispatch Alerts'}
            </button>
          )}
          <button
            type="button"
            disabled={unreadCount === 0 || markAllReadMutation.isPending}
            onClick={() => markAllReadMutation.mutate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold disabled:opacity-50"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark All Read
          </button>
        </div>
      </div>

      {scanSummary && (
        <div className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/30 text-xs text-indigo-900 dark:text-indigo-200">
          {scanSummary}
        </div>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Inbox ({items.length}) · {unreadCount} unread
          </p>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
              className="rounded border-slate-300 text-indigo-700"
            />
            Unread only
          </label>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {isLoading ? (
            <div className="p-6 text-sm text-slate-500">Loading notifications...</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No notifications match the current view.
            </div>
          ) : (
            items.map((n) => (
              <div
                key={n.id}
                className={`px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  n.isRead ? 'opacity-75' : 'bg-indigo-50/30 dark:bg-indigo-500/5'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {n.title}
                    </p>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      · {n.category.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {n.message}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400">
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {n.actionUrl && (
                    <Link
                      to={n.actionUrl}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                    >
                      Open
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => markReadMutation.mutate(n.id)}
                      className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline"
                    >
                      Mark read
                    </button>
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
// 3. HOD & ADMIN INSIGHTS + DATA QUALITY + LIVE SYSTEM/OLLAMA HEALTH
// ---------------------------------------------------------------------------

interface AdminInsightsResponse {
  operations: {
    pendingOdApprovals: number;
    pendingServiceRequests: number;
    totalStudentImports: number;
    totalInternalMarksImports: number;
    totalSemesterResultImports: number;
    totalSmartQueriesLogged: number;
    smartQuerySuccessRate: number;
  };
  dataQualityChecks: Array<{
    key: string;
    title: string;
    description: string;
    count: number;
    severity: 'OK' | 'INFO' | 'WARNING';
    actionPath: string;
    actionLabel: string;
  }>;
  generatedAt: string;
}

interface OllamaHealthResponse {
  service: string;
  enabled: boolean;
  status: 'UP' | 'DEGRADED' | 'DOWN' | 'DISABLED';
  configuredModel: string;
  modelAvailable: boolean;
  responseTimeMs: number;
  message: string;
  checkedAt: string;
}

interface DbHealthResponse {
  service: string;
  status: string;
  responseTimeMs: number;
  studentRecordsCount: number;
  checkedAt: string;
}

interface HealthLogRow {
  id: string;
  serviceName: string;
  modelName: string | null;
  status: string;
  responseTimeMs: number | null;
  detail: string | null;
  checkedAt: string;
}

export function AdminInsightsPage() {
  const queryClient = useQueryClient();

  const { data: insights, isLoading } = useQuery({
    queryKey: ['analytics', 'admin-insights'],
    queryFn: () => apiFetch<AdminInsightsResponse>('/analytics/admin-insights'),
  });

  const { data: dbHealth, isFetching: dbFetching } = useQuery({
    queryKey: ['health', 'database'],
    queryFn: () => apiFetch<DbHealthResponse>('/health/database'),
  });

  const { data: ollamaHealth, isFetching: ollamaFetching } = useQuery({
    queryKey: ['health', 'ollama'],
    queryFn: () => apiFetch<OllamaHealthResponse>('/health/ollama'),
  });

  const { data: healthHistory } = useQuery({
    queryKey: ['health', 'history'],
    queryFn: () => apiFetch<{ items: HealthLogRow[] }>('/health/history'),
  });

  const handleRefreshHealth = () => {
    queryClient.invalidateQueries({ queryKey: ['health', 'database'] });
    queryClient.invalidateQueries({ queryKey: ['health', 'ollama'] });
    queryClient.invalidateQueries({ queryKey: ['health', 'history'] });
    queryClient.invalidateQueries({ queryKey: ['analytics', 'admin-insights'] });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            HOD &amp; Administrator Operations · Non-Destructive Data Quality Diagnostics
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Admin Insights, Data Quality &amp; System Health
          </h1>
        </div>

        <button
          type="button"
          onClick={handleRefreshHealth}
          disabled={dbFetching || ollamaFetching}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${dbFetching || ollamaFetching ? 'animate-spin' : ''}`} />
          Run Live Health Check
        </button>
      </div>

      {/* Operational KPI Strip */}
      {isLoading || !insights ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 animate-pulse">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Pending OD Approvals</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
              {insights.operations.pendingOdApprovals}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Pending Service Requests</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
              {insights.operations.pendingServiceRequests}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Total Data Imports</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
              {insights.operations.totalStudentImports +
                insights.operations.totalInternalMarksImports +
                insights.operations.totalSemesterResultImports}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Smart Queries Logged</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
              {insights.operations.totalSmartQueriesLogged}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Smart Query Success Rate</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400 mt-2">
              {insights.operations.smartQuerySuccessRate}%
            </p>
          </div>
        </div>
      )}

      {/* Live Infrastructure Health: PostgreSQL & Ollama */}
      <div className="grid md:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                PostgreSQL Database Health
              </h2>
            </div>
            <StatusText status={dbHealth?.status === 'UP' ? 'ACTIVE' : 'SUSPENDED'} />
          </div>
          <dl className="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Query Latency</dt>
              <dd className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white mt-1">
                {dbHealth ? `${dbHealth.responseTimeMs} ms` : 'Checking...'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Student Master Rows</dt>
              <dd className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white mt-1">
                {dbHealth ? dbHealth.studentRecordsCount : '—'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Ollama Local LLM Runtime
              </h2>
            </div>
            <span
              className={`text-xs font-semibold ${
                ollamaHealth?.status === 'UP'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {ollamaHealth?.status === 'UP' ? 'Online' : 'Fallback Mode'}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Configured Model</dt>
              <dd className="font-mono text-sm font-semibold text-slate-900 dark:text-white mt-1">
                {ollamaHealth?.configuredModel || 'qwen2.5:7b-instruct'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Runtime Status</dt>
              <dd className="font-mono text-xs text-slate-700 dark:text-slate-300 mt-1 truncate">
                {ollamaHealth?.status === 'UP'
                  ? `Online (${ollamaHealth.responseTimeMs} ms)`
                  : `${ollamaHealth?.status || 'Checking...'} · Rule Planner Active`}
              </dd>
            </div>
          </dl>
          {ollamaHealth && ollamaHealth.status !== 'UP' && (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {ollamaHealth.message}
            </p>
          )}
        </section>
      </div>

      {/* 7-Check Actionable Data Quality Dashboard */}
      {insights && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Departmental Data Quality Checks (7 Automated Rules)
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {insights.dataQualityChecks.map((chk) => (
              <div
                key={chk.key}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {chk.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {chk.description}
                  </p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span
                    className={`font-mono tabular-nums text-sm font-semibold ${
                      chk.count === 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : chk.severity === 'WARNING'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-indigo-700 dark:text-indigo-400'
                    }`}
                  >
                    {chk.count} flagged
                  </span>
                  <Link
                    to={chk.actionPath}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
                  >
                    {chk.actionLabel}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* AI Service Health Check Log */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Activity className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recent AI Service Health Telemetry
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-2.5 font-semibold">Service</th>
                <th className="px-6 py-2.5 font-semibold">Model</th>
                <th className="px-6 py-2.5 font-semibold">Status</th>
                <th className="px-6 py-2.5 font-semibold">Latency</th>
                <th className="px-6 py-2.5 font-semibold">Checked At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(healthHistory?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-6 text-center text-slate-500">
                    No health checks recorded yet.
                  </td>
                </tr>
              ) : (
                healthHistory!.items.slice(0, 8).map((h) => (
                  <tr key={h.id}>
                    <td className="px-6 py-2.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {h.serviceName}
                    </td>
                    <td className="px-6 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                      {h.modelName || '—'}
                    </td>
                    <td className="px-6 py-2.5 font-mono">{h.status}</td>
                    <td className="px-6 py-2.5 font-mono tabular-nums text-slate-500">
                      {h.responseTimeMs !== null ? `${h.responseTimeMs} ms` : '—'}
                    </td>
                    <td className="px-6 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(h.checkedAt).toLocaleString()}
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
