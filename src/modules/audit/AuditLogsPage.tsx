import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../services/api';
import type { AuditLogItem } from '../../types/studsrm';

export function AuditLogsPage() {
  const [entityType, setEntityType] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', entityType],
    queryFn: () => {
      const qs = entityType ? `?entityType=${encodeURIComponent(entityType)}` : '';
      return apiFetch<{ items: AuditLogItem[] }>(`/audit-logs${qs}`);
    },
  });

  const logs = data?.items ?? [];
  const selected = logs.find((l) => l.id === selectedId) || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Immutable Audit Trail
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Actor, action, entity diffs, and timestamps for all identity, academic, and import
            operations.
          </p>
        </div>

        <select
          aria-label="Filter audit logs by entity type"
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="">All Entity Types</option>
          <option value="STUDENT">Student</option>
          <option value="IMPORT_JOB">Import Job</option>
          <option value="USER">User &amp; Auth</option>
          <option value="CUSTOM_FIELD">Custom Field</option>
          <option value="MENTOR_ASSIGNMENT">Mentor Assignment</option>
          <option value="CHANGE_REQUEST">Change Request</option>
          <option value="DEPARTMENT">Department / Structure</option>
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-5 py-3 font-semibold">Timestamp</th>
                <th className="px-5 py-3 font-semibold">Actor</th>
                <th className="px-5 py-3 font-semibold">Action</th>
                <th className="px-5 py-3 font-semibold">Entity</th>
                <th className="px-5 py-3 font-semibold text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    Loading audit log...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    No audit entries found for this filter.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-5 py-3">
                      <p className="font-mono text-xs text-slate-900 dark:text-slate-100">
                        {log.actorEmail}
                      </p>
                      <p className="text-[11px] text-slate-500">{log.actorRole}</p>
                    </td>
                    <td className="px-5 py-3 font-medium text-xs text-slate-900 dark:text-slate-100">
                      {log.action.replace(/_/g, ' ')}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {log.entityType}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedId(selectedId === log.id ? null : log.id)}
                        className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                      >
                        {selectedId === log.id ? 'Hide' : 'Inspect'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Audit Entry Snapshot · {selected.action}
            </h2>
            <span className="text-xs font-mono text-slate-500">ID: {selected.id}</span>
          </div>
          {selected.reason && (
            <p className="text-xs text-slate-600 dark:text-slate-400">Reason: {selected.reason}</p>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">Previous Values</p>
              <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs font-mono overflow-x-auto">
                {JSON.stringify(selected.oldValuesJson ?? {}, null, 2)}
              </pre>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">New Values</p>
              <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs font-mono overflow-x-auto">
                {JSON.stringify(selected.newValuesJson ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
