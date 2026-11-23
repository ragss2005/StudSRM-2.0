import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Briefcase,
  Download,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { StatusText } from '../../components/StatusText';
import { hasAnyRole } from '../../utils/rbac';

interface PlacementCriteriaItem {
  id: string;
  companyName: string;
  roleTitle: string | null;
  minimumCgpa: number;
  maximumActiveBacklogs: number;
  minimumAttendance: number;
  requiredCertifications: string[];
  requiredInternship: boolean;
  requiredGlobalisation: boolean;
  eligibleBatches: string[];
  notes: string | null;
}

interface PlacementEvaluationRow {
  studentId: string;
  registerNumber: string;
  fullName: string;
  batchName: string;
  sectionName: string;
  status: 'ELIGIBLE' | 'CONDITIONAL' | 'NOT_ELIGIBLE';
  reasons: string[];
  missingData: string[];
}

interface PlacementAnalyticsResponse {
  criteriaList: PlacementCriteriaItem[];
  selectedCriteria: PlacementCriteriaItem | null;
  summary: {
    totalEvaluated: number;
    eligibleCount: number;
    conditionalCount: number;
    notEligibleCount: number;
    eligibilityRate: number;
  };
  gaps: {
    cgpaGap: number;
    backlogGap: number;
    attendanceGap: number;
    internshipGap: number;
    certificationGap: number;
  };
  sectionBreakdown: Array<{
    section: string;
    eligible: number;
    conditional: number;
    notEligible: number;
  }>;
  evaluations: PlacementEvaluationRow[];
}

export function PlacementReadinessPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManageCriteria = Boolean(user && hasAnyRole(user.roles, ['HOD', 'ADMIN']));

  const [selectedCriteriaId, setSelectedCriteriaId] = useState<string>('');
  const [batchFilter, setBatchFilter] = useState<string>('');
  const [sectionFilter, setSectionFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  // Create form state
  const [companyName, setCompanyName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [minimumCgpa, setMinimumCgpa] = useState('7.5');
  const [maximumActiveBacklogs, setMaximumActiveBacklogs] = useState('0');
  const [minimumAttendance, setMinimumAttendance] = useState('75');
  const [requiredCertsText, setRequiredCertsText] = useState('');
  const [eligibleBatchesText, setEligibleBatchesText] = useState('2024-2028, 2023-2027');
  const [requiredInternship, setRequiredInternship] = useState(false);
  const [requiredGlobalisation, setRequiredGlobalisation] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (selectedCriteriaId) params.set('criteriaId', selectedCriteriaId);
    if (batchFilter) params.set('batch', batchFilter);
    if (sectionFilter) params.set('section', sectionFilter);
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }, [selectedCriteriaId, batchFilter, sectionFilter]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['analytics', 'placement', queryString],
    queryFn: () => apiFetch<PlacementAnalyticsResponse>(`/analytics/placement${queryString}`),
  });

  const createCriteriaMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ criteria: PlacementCriteriaItem }>('/analytics/placement/criteria', {
        method: 'POST',
        body: JSON.stringify({
          companyName: companyName.trim(),
          roleTitle: roleTitle.trim() || null,
          minimumCgpa: Number(minimumCgpa),
          maximumActiveBacklogs: Number(maximumActiveBacklogs),
          minimumAttendance: Number(minimumAttendance),
          requiredCertifications: requiredCertsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          eligibleBatches: eligibleBatchesText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          requiredInternship,
          requiredGlobalisation,
          notes: notes.trim() || null,
        }),
      }),
    onSuccess: (res) => {
      setFormError(null);
      setShowCreateForm(false);
      setCompanyName('');
      setRoleTitle('');
      setNotes('');
      setRequiredCertsText('');
      setSelectedCriteriaId(res.criteria.id);
      queryClient.invalidateQueries({ queryKey: ['analytics', 'placement'] });
    },
    onError: (err: Error) => {
      setFormError(err.message || 'Failed to save eligibility rule.');
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/analytics/placement/criteria/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDeactivateId(null);
      setSelectedCriteriaId('');
      queryClient.invalidateQueries({ queryKey: ['analytics', 'placement'] });
    },
  });

  const exportReportMutation = useMutation({
    mutationFn: async (format: 'PDF' | 'XLSX') => {
      const res = await apiFetch<{
        report: { id: string; fileName: string };
      }>('/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          reportType: 'PLACEMENT_ELIGIBILITY',
          format,
          filters: {
            criteriaId: data?.selectedCriteria?.id || undefined,
            batch: batchFilter || undefined,
            section: sectionFilter || undefined,
          },
        }),
      });
      await downloadAuthenticatedFile(`/reports/${res.report.id}/download`, res.report.fileName);
      return res.report.fileName;
    },
    onSuccess: (fileName) => {
      setExportMessage(`Downloaded ${fileName}`);
      setTimeout(() => setExportMessage(null), 5000);
    },
  });

  const filteredEvaluations = useMemo(() => {
    const list = data?.evaluations ?? [];
    const q = searchTerm.trim().toLowerCase();
    return list.filter((row) => {
      if (statusFilter && row.status !== statusFilter) return false;
      if (
        q &&
        !row.fullName.toLowerCase().includes(q) &&
        !row.registerNumber.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data?.evaluations, statusFilter, searchTerm]);

  const activeRule = data?.selectedCriteria;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Configurable Department Criteria · Real Academic, Attendance &amp; Credential Records
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Placement Readiness &amp; Eligibility Engine
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!activeRule || exportReportMutation.isPending}
            onClick={() => exportReportMutation.mutate('PDF')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            disabled={!activeRule || exportReportMutation.isPending}
            onClick={() => exportReportMutation.mutate('XLSX')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          {canManageCriteria && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              {showCreateForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showCreateForm ? 'Close Form' : 'New Criteria Profile'}
            </button>
          )}
        </div>
      </div>

      {exportMessage && (
        <div className="px-4 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
          {exportMessage}
        </div>
      )}

      {/* Admin / HOD Create Placement Criteria Panel */}
      {showCreateForm && canManageCriteria && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Configure Department Placement Eligibility Criteria
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            All evaluations run strictly against verified PostgreSQL CGPA, backlog, attendance, internship, and certification records.
          </p>

          {formError && (
            <div className="mt-4 p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200">
              {formError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createCriteriaMutation.mutate();
            }}
            className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Company / Tier Name *
              </label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Product Engineering Dream Tier"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Role Title
              </label>
              <input
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="e.g. Graduate Software Engineer"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Eligible Batches (comma-separated)
              </label>
              <input
                type="text"
                value={eligibleBatchesText}
                onChange={(e) => setEligibleBatchesText(e.target.value)}
                placeholder="2024-2028, 2023-2027"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Minimum CGPA (0–10)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="10"
                required
                value={minimumCgpa}
                onChange={(e) => setMinimumCgpa(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Maximum Active Backlogs
              </label>
              <input
                type="number"
                min="0"
                max="10"
                required
                value={maximumActiveBacklogs}
                onChange={(e) => setMaximumActiveBacklogs(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Minimum Attendance (%)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                max="100"
                required
                value={minimumAttendance}
                onChange={(e) => setMinimumAttendance(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Required Certification Keywords / Categories (optional, comma-separated)
              </label>
              <input
                type="text"
                value={requiredCertsText}
                onChange={(e) => setRequiredCertsText(e.target.value)}
                placeholder="e.g. CLOUD, AWS, AI_ML"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-col justify-center gap-2 pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={requiredInternship}
                  onChange={(e) => setRequiredInternship(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-700"
                />
                Require verified internship
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={requiredGlobalisation}
                  onChange={(e) => setRequiredGlobalisation(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-700"
                />
                Require verified Globalisation credential
              </label>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Notes / Governance Policy Reference
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional departmental note on this eligibility profile"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createCriteriaMutation.isPending}
                className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {createCriteriaMutation.isPending ? 'Saving...' : 'Save Criteria Profile'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Criteria Selector & Filter Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
            Active Placement Eligibility Profile
          </label>
          <select
            value={selectedCriteriaId || activeRule?.id || ''}
            onChange={(e) => setSelectedCriteriaId(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            {(data?.criteriaList ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.companyName}
                {c.roleTitle ? ` — ${c.roleTitle}` : ''} (CGPA ≥ {c.minimumCgpa}, Att ≥ {c.minimumAttendance}%)
              </option>
            ))}
          </select>
        </div>

        <div className="w-40">
          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
            Batch
          </label>
          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            <option value="">All Batches</option>
            <option value="2024-2028">2024-2028</option>
            <option value="2023-2027">2023-2027</option>
          </select>
        </div>

        <div className="w-36">
          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
            Section
          </label>
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            <option value="">All Sections</option>
            <option value="A">Section A</option>
            <option value="B">Section B</option>
            <option value="C">Section C</option>
          </select>
        </div>

        {canManageCriteria && activeRule && (
          <div className="shrink-0">
            {confirmDeactivateId === activeRule.id ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => deactivateMutation.mutate(activeRule.id)}
                  disabled={deactivateMutation.isPending}
                  className="px-3 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold"
                >
                  Confirm Deactivate
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeactivateId(null)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeactivateId(activeRule.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Deactivate
              </button>
            )}
          </div>
        )}
      </section>

      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 animate-pulse">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      ) : error || !data ? (
        <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200">
          Failed to load placement readiness analytics.
        </div>
      ) : !activeRule ? (
        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center">
          <Briefcase className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No Active Placement Eligibility Profiles
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Configure a company or departmental eligibility profile to evaluate student readiness.
          </p>
        </div>
      ) : (
        <>
          {/* Active Rule Parameters Summary */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {activeRule.companyName}
                  {activeRule.roleTitle ? ` · ${activeRule.roleTitle}` : ''}
                </h2>
                {activeRule.notes && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeRule.notes}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-4 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <span>Min CGPA: {activeRule.minimumCgpa.toFixed(1)}</span>
                <span>Max Backlogs: {activeRule.maximumActiveBacklogs}</span>
                <span>Min Attendance: {activeRule.minimumAttendance}%</span>
                <span>Internship: {activeRule.requiredInternship ? 'Required' : 'Optional'}</span>
              </div>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Evaluated Students</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
                {data.summary.totalEvaluated}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Eligible</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400 mt-2">
                {data.summary.eligibleCount}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Conditional (Pending Data)</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-amber-700 dark:text-amber-400 mt-2">
                {data.summary.conditionalCount}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Not Eligible</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-rose-700 dark:text-rose-400 mt-2">
                {data.summary.notEligibleCount}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Eligibility Rate</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-indigo-700 dark:text-indigo-400 mt-2">
                {data.summary.eligibilityRate}%
              </p>
            </div>
          </div>

          {/* Section Breakdown Chart + Gap Analysis */}
          <div className="grid lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Section-Wise Eligibility Distribution
              </h3>
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.sectionBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                    <XAxis dataKey="section" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="eligible" name="Eligible" stackId="a" fill="#059669" />
                    <Bar dataKey="conditional" name="Conditional" stackId="a" fill="#d97706" />
                    <Bar dataKey="notEligible" name="Not Eligible" stackId="a" fill="#e11d48" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Eligibility Gap Breakdown
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Count of students failing each configured criterion in this profile.
              </p>
              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {[
                  { label: 'Below Minimum CGPA', value: data.gaps.cgpaGap },
                  { label: 'Active Backlogs Exceed Limit', value: data.gaps.backlogGap },
                  { label: 'Below Minimum Attendance', value: data.gaps.attendanceGap },
                  { label: 'Missing Verified Internship', value: data.gaps.internshipGap },
                  { label: 'Missing Required Certification', value: data.gaps.certificationGap },
                ].map((g) => (
                  <div key={g.label} className="py-3 flex items-center justify-between text-sm">
                    <span className="text-slate-700 dark:text-slate-300">{g.label}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {g.value}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Student Evaluation Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Student-Level Eligibility Evaluation ({filteredEvaluations.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search student..."
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  <option value="">All Statuses</option>
                  <option value="ELIGIBLE">Eligible</option>
                  <option value="CONDITIONAL">Conditional</option>
                  <option value="NOT_ELIGIBLE">Not Eligible</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3 font-semibold">Student</th>
                    <th className="px-6 py-3 font-semibold">Batch / Sec</th>
                    <th className="px-6 py-3 font-semibold">Status</th>
                    <th className="px-6 py-3 font-semibold">Evaluation Details / Missing Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredEvaluations.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-8 text-center text-slate-500">
                        No students match the selected placement filter.
                      </td>
                    </tr>
                  ) : (
                    filteredEvaluations.map((ev) => (
                      <tr key={ev.studentId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-6 py-3.5">
                          <Link
                            to={`/students/${ev.studentId}`}
                            className="font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
                          >
                            {ev.fullName}
                          </Link>
                          <p className="font-mono text-xs text-slate-500">{ev.registerNumber}</p>
                        </td>
                        <td className="px-6 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {ev.batchName} · Sec {ev.sectionName}
                        </td>
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          <StatusText status={ev.status} />
                        </td>
                        <td className="px-6 py-3.5 text-xs text-slate-600 dark:text-slate-400">
                          {ev.reasons.length > 0 ? (
                            <ul className="list-disc list-inside space-y-0.5 text-rose-700 dark:text-rose-400">
                              {ev.reasons.map((r) => (
                                <li key={r}>{r}</li>
                              ))}
                            </ul>
                          ) : ev.missingData.length > 0 ? (
                            <ul className="list-disc list-inside space-y-0.5 text-amber-700 dark:text-amber-400">
                              {ev.missingData.map((m) => (
                                <li key={m}>{m}</li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              Meets all configured criteria.
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
