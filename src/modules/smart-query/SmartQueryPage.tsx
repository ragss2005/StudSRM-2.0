import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Download,
  History,
  Info,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, getAccessToken } from '../../services/api';
import { StatusText } from '../../components/StatusText';
import { useAuth } from '../../context/AuthContext';
import { hasAnyRole } from '../../utils/rbac';

interface SmartQueryResultPayload {
  historyId?: string;
  question: string;
  intent: string;
  interpretation: string;
  explanation: string;
  executionStatus: string;
  aiProvider: string;
  ollamaAvailable: boolean;
  notice: string | null;
  scopeDescription: string;
  filtersApplied: Array<{
    field: string;
    label: string;
    operator: string;
    value: unknown;
  }>;
  structuredQueryPlan: Record<string, unknown>;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, unknown>>;
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  executionDurationMs: number;
  dataFreshness: string;
  canExport: boolean;
}

interface HistoryItem {
  id: string;
  originalQuestion: string;
  intent: string;
  aiProvider: string;
  executionStatus: string;
  resultCount: number;
  executionDurationMs: number;
  createdAt: string;
}

export function SmartQueryPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isStaff = Boolean(user && hasAnyRole(user.roles, ['ADMIN', 'HOD', 'MENTOR', 'FACULTY']));

  const [question, setQuestion] = useState('');
  const [activeResult, setActiveResult] = useState<SmartQueryResultPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPlan, setShowPlan] = useState(false);
  const [tableFilter, setTableFilter] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'ASC' | 'DESC'>('ASC');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState<'CSV' | 'XLSX' | null>(null);

  const { data: healthData } = useQuery({
    queryKey: ['smart-query', 'health'],
    queryFn: () =>
      apiFetch<{
        status: string;
        configuredModel: string;
        modelAvailable: boolean;
        message: string;
      }>('/smart-query/health'),
    staleTime: 60_000,
  });

  const { data: suggestionsData } = useQuery({
    queryKey: ['smart-query', 'suggestions'],
    queryFn: () =>
      apiFetch<{
        categories: Array<{ category: string; prompts: string[] }>;
      }>('/smart-query/suggestions'),
    staleTime: 120_000,
  });

  const { data: historyData } = useQuery({
    queryKey: ['smart-query', 'history'],
    queryFn: () => apiFetch<{ items: HistoryItem[] }>('/smart-query/history'),
  });

  const executeMutation = useMutation({
    mutationFn: (payload: { question: string; page?: number }) =>
      apiFetch<SmartQueryResultPayload>('/smart-query/execute', {
        method: 'POST',
        body: JSON.stringify({
          question: payload.question,
          page: payload.page ?? 1,
          pageSize: 25,
        }),
      }),
    onSuccess: (data) => {
      setErrorMsg(null);
      setActiveResult(data);
      setTableFilter('');
      setSortCol(null);
      setPage(data.page);
      queryClient.invalidateQueries({ queryKey: ['smart-query', 'history'] });
    },
    onError: (err: Error) => {
      setErrorMsg(err.message || 'Unable to execute query.');
    },
  });

  const deleteHistoryItem = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/smart-query/history/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['smart-query', 'history'] });
    },
  });

  const clearHistory = useMutation({
    mutationFn: () => apiFetch('/smart-query/history', { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['smart-query', 'history'] });
    },
  });

  const runQuery = (q: string, targetPage = 1) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    executeMutation.mutate({ question: trimmed, page: targetPage });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runQuery(question, 1);
  };

  const handleExport = async (format: 'CSV' | 'XLSX') => {
    if (!activeResult) return;
    setExporting(format);
    try {
      const token = getAccessToken();
      const resp = await fetch('/api/v1/smart-query/export', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ question: activeResult.question, format }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || 'Export failed.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studsrm-smart-query.${format.toLowerCase()}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const displayedRows = useMemo(() => {
    if (!activeResult) return [];
    let rows = activeResult.rows;
    const needle = tableFilter.trim().toLowerCase();
    if (needle) {
      rows = rows.filter((r) =>
        Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(needle))
      );
    }
    if (sortCol) {
      const dir = sortDir === 'ASC' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const av = String(a[sortCol] ?? '');
        const bv = String(b[sortCol] ?? '');
        const an = parseFloat(av);
        const bn = parseFloat(bv);
        if (!Number.isNaN(an) && !Number.isNaN(bn)) return (an - bn) * dir;
        return av.localeCompare(bv) * dir;
      });
    }
    return rows;
  }, [activeResult, tableFilter, sortCol, sortDir]);

  const toggleSort = (colKey: string) => {
    if (sortCol === colKey) {
      setSortDir((d) => (d === 'ASC' ? 'DESC' : 'ASC'));
    } else {
      setSortCol(colKey);
      setSortDir('ASC');
    }
  };

  const history = historyData?.items ?? [];
  const categories = suggestionsData?.categories ?? [];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-indigo-700 dark:text-indigo-400">
            <Sparkles className="w-4 h-4" />
            <span>Phase 5 · Natural Language Departmental Search</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            StudSRM Intelligence
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Ask questions. Discover insights. Make better decisions.
          </p>
        </div>
        {healthData && (
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span>AI Engine:</span>
            <span
              className={`font-semibold ${
                healthData.status === 'UP'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {healthData.status === 'UP' ? 'Online' : 'Rule Engine'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {healthData.status === 'UP'
                ? `Ollama (${healthData.configuredModel})`
                : 'Structured Query Planner (Ollama Offline)'}
            </span>
          </div>
        )}
      </div>

      {/* Main Prompt Input Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-3">
          <label
            htmlFor="smart-query-input"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Ask in plain English (read-only, role-scoped against live PostgreSQL records)
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="smart-query-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask anything about your department's student data..."
                maxLength={500}
                className="w-full pl-10 pr-10 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {question && (
                <button
                  type="button"
                  onClick={() => {
                    setQuestion('');
                    setActiveResult(null);
                    setErrorMsg(null);
                  }}
                  aria-label="Clear query"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={executeMutation.isPending || !question.trim()}
              className="px-5 py-3 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {executeMutation.isPending ? 'Analyzing...' : 'Run Smart Query'}
            </button>
          </div>
        </form>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Main Split: Results + History */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Loading State */}
          {executeMutation.isPending && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 animate-pulse">
              <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-6 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-40 w-full bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
            </div>
          )}

          {/* Active Result */}
          {!executeMutation.isPending && activeResult && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-6 border-b border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-400">
                        {activeResult.intent.replace(/_/g, ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {activeResult.totalCount} matching record{activeResult.totalCount === 1 ? '' : 's'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{activeResult.executionDurationMs}ms</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Fresh as of {new Date(activeResult.dataFreshness).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="text-base font-semibold text-slate-900 dark:text-white leading-snug">
                      {activeResult.explanation}
                    </p>
                  </div>

                  {activeResult.canExport && activeResult.rows.length > 0 && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={exporting !== null}
                        onClick={() => handleExport('CSV')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {exporting === 'CSV' ? 'Exporting...' : 'CSV'}
                      </button>
                      <button
                        type="button"
                        disabled={exporting !== null}
                        onClick={() => handleExport('XLSX')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {exporting === 'XLSX' ? 'Exporting...' : 'Excel'}
                      </button>
                    </div>
                  )}
                </div>

                {activeResult.notice && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2">
                    <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                    <span>{activeResult.notice}</span>
                  </div>
                )}

                {/* Applied Filters & Query Plan Inspector */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div className="text-slate-600 dark:text-slate-400">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Interpretation:{' '}
                    </span>
                    {activeResult.interpretation}
                    {activeResult.filtersApplied.length > 0 && (
                      <span className="ml-2 font-mono text-slate-500">
                        ({activeResult.filtersApplied.length} validated filter
                        {activeResult.filtersApplied.length === 1 ? '' : 's'})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPlan((s) => !s)}
                    className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-400 font-medium hover:underline whitespace-nowrap"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    {showPlan ? 'Hide Query Plan' : 'Inspect Query Plan'}
                    {showPlan ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {showPlan && (
                  <pre className="p-4 rounded-lg bg-slate-950 text-slate-200 text-xs font-mono overflow-x-auto">
                    {JSON.stringify(activeResult.structuredQueryPlan, null, 2)}
                  </pre>
                )}
              </div>

              {/* Result Table */}
              {activeResult.columns.length > 0 && (
                <div>
                  <div className="px-6 py-3 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <input
                      type="text"
                      value={tableFilter}
                      onChange={(e) => setTableFilter(e.target.value)}
                      placeholder="Filter displayed rows..."
                      aria-label="Filter result rows"
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white w-full sm:w-64"
                    />
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      Page {page} of {activeResult.totalPages} · {activeResult.scopeDescription}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          {activeResult.columns.map((col) => (
                            <th key={col.key} className="px-4 py-3 font-semibold whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => toggleSort(col.key)}
                                className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                              >
                                <span>{col.label}</span>
                                <ArrowUpDown className="w-3 h-3 opacity-60" />
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {displayedRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={activeResult.columns.length}
                              className="px-6 py-10 text-center text-sm text-slate-500"
                            >
                              No records matched this query within your authorized scope.
                            </td>
                          </tr>
                        ) : (
                          displayedRows.map((row, idx) => (
                            <tr
                              key={String(row.studentId ?? row.section ?? idx)}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            >
                              {activeResult.columns.map((col) => {
                                const val = row[col.key];
                                if (col.key === 'fullName' && row.studentId && isStaff) {
                                  return (
                                    <td key={col.key} className="px-4 py-3 font-medium">
                                      <Link
                                        to={`/students/${String(row.studentId)}`}
                                        className="text-indigo-700 dark:text-indigo-400 hover:underline"
                                      >
                                        {String(val ?? '—')}
                                      </Link>
                                    </td>
                                  );
                                }
                                if (col.key === 'riskLevel' || col.key === 'placementStatus') {
                                  return (
                                    <td key={col.key} className="px-4 py-3 whitespace-nowrap">
                                      <StatusText status={String(val ?? '')} />
                                    </td>
                                  );
                                }
                                const isMono = [
                                  'registerNumber',
                                  'cgpa',
                                  'attendance',
                                  'avgCgpa',
                                  'avgAttendance',
                                  'internships',
                                  'certifications',
                                  'pendingOd',
                                ].includes(col.key);
                                return (
                                  <td
                                    key={col.key}
                                    className={`px-4 py-3 whitespace-nowrap ${
                                      isMono ? 'font-mono tabular-nums text-xs' : 'text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    {String(val ?? '—')}
                                  </td>
                                );
                              })}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {activeResult.totalPages > 1 && (
                    <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => runQuery(activeResult.question, page - 1)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={page >= activeResult.totalPages}
                        onClick={() => runQuery(activeResult.question, page + 1)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Suggested Prompt Cards */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Suggested Queries
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {categories.map((cat) => (
                <div
                  key={cat.category}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                >
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {cat.category}
                  </h3>
                  <div className="space-y-2">
                    {cat.prompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => runQuery(prompt, 1)}
                        className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/70 hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-300 transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Query History Sidebar */}
        <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recent Query History
              </h2>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => clearHistory.mutate()}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
              >
                Clear all
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
            {history.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Your recent natural-language queries will appear here for quick re-execution.
              </p>
            ) : (
              history.map((item) => (
                <div
                  key={item.id}
                  className="p-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors flex items-start justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => runQuery(item.originalQuestion, 1)}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-xs font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                      {item.originalQuestion}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      <span>{item.resultCount} rows</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.executionDurationMs}ms</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="w-3 h-3" />
                        {new Date(item.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteHistoryItem.mutate(item.id)}
                    aria-label={`Delete query "${item.originalQuestion}"`}
                    className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
