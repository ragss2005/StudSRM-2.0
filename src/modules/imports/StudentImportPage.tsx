import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { StatusText } from '../../components/StatusText';
import { hasAnyRole } from '../../utils/rbac';
import {
  STANDARD_FIELD_LABELS,
  type ConflictPolicy,
  type CustomFieldDefinitionLite,
  type ImportPreviewResult,
  type StandardImportField,
} from '../../utils/importEngine';
import type { SectionItem } from '../../types/studsrm';

interface UploadResponse {
  jobId: string;
  status: string;
  fileName: string;
  fileType: string;
  conflictPolicy: ConflictPolicy;
  detectedHeaders: string[];
  columnMapping: Record<string, string>;
  unmatchedHeaders: string[];
  customFields: CustomFieldDefinitionLite[];
  preview: ImportPreviewResult;
}

interface ImportHistoryItem {
  id: string;
  fileName: string;
  fileType: string;
  uploaderEmail: string;
  status: string;
  conflictPolicy: string;
  totalRows: number;
  newCount: number;
  updatedCount: number;
  skippedCount: number;
  invalidCount: number;
  createdAt: string;
}

export function StudentImportPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const canUpload = user ? hasAnyRole(user.roles, ['ADMIN', 'MENTOR']) : false;
  const canRollback = user ? hasAnyRole(user.roles, ['ADMIN', 'HOD']) : false;

  const [activeTab, setActiveTab] = useState<'import' | 'history'>(
    searchParams.get('tab') === 'history' || !canUpload ? 'history' : 'import'
  );

  // Step 1 state
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>('SKIP');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Step 2/3 state
  const [activeJob, setActiveJob] = useState<UploadResponse | null>(null);
  const [mappingDraft, setMappingDraft] = useState<Record<string, string>>({});
  const [commitResult, setCommitResult] = useState<{
    jobId: string;
    summary: { totalRows: number; created: number; updated: number; skipped: number; rejected: number };
    devVerificationTokens?: Array<{ registerNumber: string; email: string; token: string }>;
  } | null>(null);

  // History error inspection state
  const [inspectErrorJobId, setInspectErrorJobId] = useState<string | null>(null);
  const [historyMessage, setHistoryMessage] = useState<string | null>(null);

  const { data: sectionsData } = useQuery({
    queryKey: ['sections'],
    queryFn: () => apiFetch<{ items: SectionItem[] }>('/sections'),
  });

  const { data: historyData, isLoading: loadingHistory } = useQuery({
    queryKey: ['import-history'],
    queryFn: () => apiFetch<{ items: ImportHistoryItem[] }>('/imports/history'),
  });

  const { data: errorReportData } = useQuery({
    queryKey: ['import-errors', inspectErrorJobId],
    queryFn: () =>
      apiFetch<{
        fileName: string;
        errors: Array<{
          id: string;
          rowNumber: number;
          fieldName: string | null;
          errorCode: string;
          errorMessage: string;
        }>;
      }>(`/imports/${inspectErrorJobId}/errors`),
    enabled: Boolean(inspectErrorJobId),
  });

  const authorizedSections = useMemo(() => {
    const all = sectionsData?.items ?? [];
    if (!user || hasAnyRole(user.roles, ['ADMIN', 'HOD'])) return all;
    const allowed = user.mentorAssignedSections ?? [];
    return all.filter((s) => allowed.some((a) => a.batchId === s.batchId && a.sectionId === s.id));
  }, [sectionsData, user]);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error('Select a .xlsx or .csv file first.');
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('conflictPolicy', conflictPolicy);
      const sec = authorizedSections.find((s) => s.id === selectedSectionId);
      if (sec) {
        fd.append('targetBatchId', sec.batchId);
        fd.append('targetSectionId', sec.id);
      }
      return apiFetch<UploadResponse>('/imports/students/upload', {
        method: 'POST',
        body: fd,
      });
    },
    onSuccess: (res) => {
      setUploadError(null);
      setCommitResult(null);
      setActiveJob(res);
      setMappingDraft(res.columnMapping);
      queryClient.invalidateQueries({ queryKey: ['import-history'] });
    },
    onError: (err) => {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    },
  });

  const remapMutation = useMutation({
    mutationFn: async (nextPolicy?: ConflictPolicy) => {
      if (!activeJob) throw new Error('No active job.');
      const sec = authorizedSections.find((s) => s.id === selectedSectionId);
      return apiFetch<UploadResponse>(`/imports/students/${activeJob.jobId}/mapping`, {
        method: 'POST',
        body: JSON.stringify({
          columnMapping: mappingDraft,
          conflictPolicy: nextPolicy || conflictPolicy,
          targetBatchId: sec?.batchId || null,
          targetSectionId: sec?.id || null,
        }),
      });
    },
    onSuccess: (res) => {
      setUploadError(null);
      setActiveJob(res);
      setMappingDraft(res.columnMapping);
      queryClient.invalidateQueries({ queryKey: ['import-history'] });
    },
    onError: (err) => {
      setUploadError(err instanceof Error ? err.message : 'Re-validation failed.');
    },
  });

  const confirmMutation = useMutation({
    mutationFn: async () => {
      if (!activeJob) throw new Error('No active job.');
      return apiFetch<{
        jobId: string;
        summary: { totalRows: number; created: number; updated: number; skipped: number; rejected: number };
        devVerificationTokens?: Array<{ registerNumber: string; email: string; token: string }>;
      }>(`/imports/students/${activeJob.jobId}/confirm`, {
        method: 'POST',
      });
    },
    onSuccess: (res) => {
      setUploadError(null);
      setCommitResult(res);
      setActiveJob(null);
      setSelectedFile(null);
      queryClient.invalidateQueries({ queryKey: ['import-history'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      setUploadError(err instanceof Error ? err.message : 'Commit failed.');
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: (jobId: string) =>
      apiFetch<{ message: string }>(`/imports/students/${jobId}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Administrative rollback from Import History' }),
      }),
    onSuccess: (res) => {
      setHistoryMessage(res.message);
      queryClient.invalidateQueries({ queryKey: ['import-history'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
    },
    onError: (err) => {
      setHistoryMessage(err instanceof Error ? err.message : 'Rollback blocked.');
    },
  });

  const targetFieldOptions = useMemo(() => {
    const std = (Object.entries(STANDARD_FIELD_LABELS) as Array<[StandardImportField, string]>).map(
      ([value, label]) => ({ value, label })
    );
    const custom = (activeJob?.customFields ?? []).map((cf) => ({
      value: `custom:${cf.internalKey}`,
      label: `Custom: ${cf.fieldName}`,
    }));
    return [...std, ...custom];
  }, [activeJob]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Excel &amp; CSV Student Import Engine
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Smart column mapping, row-level validation, duplicate detection, and transactional
            student provisioning.
          </p>
        </div>

        {/* Segmented Tab Switcher */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 self-start">
          {canUpload && (
            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'import'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Import Wizard
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Import History
          </button>
        </div>
      </div>

      {activeTab === 'import' && canUpload && (
        <div className="space-y-6">
          {/* Commit Success Summary */}
          {commitResult && (
            <section className="p-6 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <h2 className="font-display text-base font-bold">
                    Import Committed Transactionally
                  </h2>
                </div>
                <Link
                  to="/students"
                  className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 underline"
                >
                  Open Student Directory
                </Link>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60">
                  <p className="text-slate-500">Total Rows</p>
                  <p className="text-lg font-semibold mt-1">{commitResult.summary.totalRows}</p>
                </div>
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60">
                  <p className="text-emerald-700 dark:text-emerald-400">Created</p>
                  <p className="text-lg font-semibold mt-1">{commitResult.summary.created}</p>
                </div>
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60">
                  <p className="text-amber-700 dark:text-amber-400">Updated</p>
                  <p className="text-lg font-semibold mt-1">{commitResult.summary.updated}</p>
                </div>
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60">
                  <p className="text-slate-500">Skipped</p>
                  <p className="text-lg font-semibold mt-1">{commitResult.summary.skipped}</p>
                </div>
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60">
                  <p className="text-rose-700 dark:text-rose-400">Rejected</p>
                  <p className="text-lg font-semibold mt-1">{commitResult.summary.rejected}</p>
                </div>
              </div>

              {commitResult.devVerificationTokens && commitResult.devVerificationTokens.length > 0 && (
                <div className="pt-2 border-t border-emerald-200 dark:border-emerald-900/70">
                  <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                    Newly Provisioned Student Accounts (Pending Verification):
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {commitResult.devVerificationTokens.slice(0, 5).map((item) => (
                      <div
                        key={item.registerNumber}
                        className="text-xs font-mono flex flex-wrap items-center justify-between gap-2 bg-white/80 dark:bg-slate-900/80 px-3 py-2 rounded-lg"
                      >
                        <span>
                          {item.registerNumber} · {item.email}
                        </span>
                        <Link
                          to={`/verify-email?token=${encodeURIComponent(item.token)}`}
                          className="text-indigo-700 dark:text-indigo-400 font-semibold underline"
                        >
                          Verify &amp; Activate
                        </Link>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {uploadError && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Step 1: Class Selection, Official Template & Upload */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  1. Prepare &amp; Upload Spreadsheet
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Templates automatically include all currently active dynamic custom fields.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthenticatedFile(
                      '/imports/templates/students?format=xlsx',
                      'studsrm-student-import-template.xlsx'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  XLSX Template
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthenticatedFile(
                      '/imports/templates/students?format=csv',
                      'studsrm-student-import-template.csv'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV Template
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="import-target-class"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Default Target Class (Batch &amp; Section)
                </label>
                <select
                  id="import-target-class"
                  value={selectedSectionId}
                  onChange={(e) => setSelectedSectionId(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Detect Batch/Section from spreadsheet rows</option>
                  {authorizedSections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      Batch {sec.batchName} · Sem {sec.semesterNumber} · Section {sec.sectionName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="import-conflict-policy"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Existing Register Number Policy
                </label>
                <select
                  id="import-conflict-policy"
                  value={conflictPolicy}
                  onChange={(e) => {
                    const next = e.target.value as ConflictPolicy;
                    setConflictPolicy(next);
                    if (activeJob) remapMutation.mutate(next);
                  }}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="SKIP">SKIP — Preserve existing students safely (Default)</option>
                  <option value="UPDATE">UPDATE — Update permitted contact &amp; custom fields</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-2">
              <label className="flex-1 flex items-center gap-3 px-4 py-3.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 cursor-pointer hover:border-indigo-500 transition-colors">
                <FileSpreadsheet className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {selectedFile ? selectedFile.name : 'Choose Excel (.xlsx) or CSV (.csv) file'}
                  </p>
                  <p className="text-xs text-slate-500">Max 5 MB · Up to 2,000 rows per import</p>
                </div>
                <input
                  type="file"
                  aria-label="Upload student Excel or CSV file"
                  accept=".xlsx,.xls,.csv"
                  className="sr-only"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </label>

              <button
                type="button"
                disabled={!selectedFile || uploadMutation.isPending}
                onClick={() => uploadMutation.mutate()}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                {uploadMutation.isPending ? 'Parsing & Validating...' : 'Upload & Preview'}
              </button>
            </div>
          </section>

          {/* Step 2 & 3: Smart Column Mapping + Validation Preview */}
          {activeJob && (
            <>
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      2. Smart Column Mapping
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      File: <span className="font-mono">{activeJob.fileName}</span> ·{' '}
                      {activeJob.detectedHeaders.length} column(s) detected ·{' '}
                      {activeJob.unmatchedHeaders.length} unmatched
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={remapMutation.isPending}
                    onClick={() => remapMutation.mutate(conflictPolicy)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {remapMutation.isPending ? 'Re-validating...' : 'Apply Mapping & Re-validate'}
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                  {activeJob.detectedHeaders.map((header) => (
                    <div
                      key={header}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60"
                    >
                      <label className="block text-xs font-mono font-semibold text-slate-700 dark:text-slate-300 mb-1.5 truncate">
                        {header}
                      </label>
                      <select
                        aria-label={`Map column ${header}`}
                        value={mappingDraft[header] || '__ignore__'}
                        onChange={(e) =>
                          setMappingDraft((prev) => ({ ...prev, [header]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="__ignore__">— Ignore column —</option>
                        {targetFieldOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      3. Validation Preview &amp; Confirmation
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Review all rows before committing. Invalid rows are automatically rejected;
                      valid records commit atomically.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      confirmMutation.isPending ||
                      activeJob.preview.newCount + activeJob.preview.updatedCount === 0
                    }
                    onClick={() => confirmMutation.mutate()}
                    className="px-5 py-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                  >
                    {confirmMutation.isPending
                      ? 'Committing Transaction...'
                      : `Confirm Import (${activeJob.preview.newCount} New, ${activeJob.preview.updatedCount} Update)`}
                  </button>
                </div>

                {/* Preview KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500">New Records</p>
                    <p className="text-xl font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                      {activeJob.preview.newCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500">Existing Found</p>
                    <p className="text-xl font-semibold text-slate-900 dark:text-white mt-1">
                      {activeJob.preview.existingCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500">Will Update</p>
                    <p className="text-xl font-semibold text-amber-700 dark:text-amber-400 mt-1">
                      {activeJob.preview.updatedCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500">Will Skip</p>
                    <p className="text-xl font-semibold text-slate-600 dark:text-slate-400 mt-1">
                      {activeJob.preview.skippedCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500">Invalid Rows</p>
                    <p className="text-xl font-semibold text-rose-700 dark:text-rose-400 mt-1">
                      {activeJob.preview.invalidCount}
                    </p>
                  </div>
                </div>

                {/* Row-Level Errors */}
                {activeJob.preview.errors.length > 0 && (
                  <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900">
                    <p className="text-xs font-semibold text-rose-800 dark:text-rose-200 mb-2">
                      Row-Level Validation Errors ({activeJob.preview.errors.length})
                    </p>
                    <ul className="space-y-1 max-h-48 overflow-y-auto text-xs text-rose-900 dark:text-rose-200">
                      {activeJob.preview.errors.map((err, idx) => (
                        <li key={`${err.rowNumber}-${idx}`} className="font-mono">
                          Row {err.rowNumber} · {err.fieldName}: {err.errorMessage}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Preview Table */}
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Row</th>
                        <th className="px-4 py-2.5 font-semibold">Action</th>
                        <th className="px-4 py-2.5 font-semibold">Register Number</th>
                        <th className="px-4 py-2.5 font-semibold">Student Name</th>
                        <th className="px-4 py-2.5 font-semibold">Provisioned Email</th>
                        <th className="px-4 py-2.5 font-semibold">Class</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {activeJob.preview.rows.slice(0, 50).map((row) => (
                        <tr key={row.rowNumber}>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                            {row.rowNumber}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusText status={row.action} />
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold">
                            {row.registerNumber || '—'}
                          </td>
                          <td className="px-4 py-2.5">{row.fullName || '—'}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                            {row.institutionalEmail || '—'}
                          </td>
                          <td className="px-4 py-2.5 font-mono">
                            {row.batchName || '—'} / Sec {row.sectionName || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* Import History Tab */}
      {activeTab === 'history' && (
        <section className="space-y-4">
          {historyMessage && (
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200 flex justify-between items-center">
              <span>{historyMessage}</span>
              <button type="button" onClick={() => setHistoryMessage(null)} className="underline">
                Dismiss
              </button>
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-semibold">File</th>
                    <th className="px-5 py-3 font-semibold">Uploaded By</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 font-semibold">Counts (New / Upd / Skip / Err)</th>
                    <th className="px-5 py-3 font-semibold">Date</th>
                    <th className="px-5 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loadingHistory ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                        Loading import history...
                      </td>
                    </tr>
                  ) : (historyData?.items ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                        No import jobs recorded yet.
                      </td>
                    </tr>
                  ) : (
                    (historyData?.items ?? []).map((job) => (
                      <tr key={job.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{job.fileName}</p>
                          <p className="text-xs font-mono text-slate-500">
                            {job.fileType} · Policy: {job.conflictPolicy}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                          {job.uploaderEmail}
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusText status={job.status} />
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs tabular-nums">
                          {job.newCount} / {job.updatedCount} / {job.skippedCount} / {job.invalidCount}
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-slate-500">
                          {new Date(job.createdAt).toLocaleString()}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-3 whitespace-nowrap">
                          {job.invalidCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setInspectErrorJobId(job.id)}
                              className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline"
                            >
                              Errors ({job.invalidCount})
                            </button>
                          )}
                          {canRollback && job.status === 'COMPLETED' && job.newCount > 0 && (
                            <button
                              type="button"
                              disabled={rollbackMutation.isPending}
                              onClick={() => rollbackMutation.mutate(job.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-400"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Rollback
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {inspectErrorJobId && errorReportData && (
            <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-rose-800 dark:text-rose-200">
                  Validation Error Report · {errorReportData.fileName}
                </h3>
                <button
                  type="button"
                  onClick={() => setInspectErrorJobId(null)}
                  className="text-xs font-semibold underline"
                >
                  Close
                </button>
              </div>
              <ul className="space-y-1.5 text-xs font-mono text-slate-700 dark:text-slate-300">
                {errorReportData.errors.map((err) => (
                  <li key={err.id}>
                    Row {err.rowNumber} ({err.fieldName || err.errorCode}): {err.errorMessage}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
