import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { StatusText } from '../../components/StatusText';
import type { CustomFieldItem } from '../../types/studsrm';

export function CustomFieldsPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    fieldName: '',
    internalKey: '',
    fieldType: 'TEXT' as CustomFieldItem['fieldType'],
    description: '',
    isRequired: false,
    defaultValue: '',
    dropdownOptionsText: '',
    visibility: 'ALL_AUTHORIZED',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['custom-fields'],
    queryFn: () => apiFetch<{ items: CustomFieldItem[] }>('/custom-fields'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/custom-fields', {
        method: 'POST',
        body: JSON.stringify({
          fieldName: form.fieldName,
          internalKey: form.internalKey || undefined,
          fieldType: form.fieldType,
          description: form.description || undefined,
          isRequired: form.isRequired,
          defaultValue: form.defaultValue || undefined,
          visibility: form.visibility,
          dropdownOptions:
            form.fieldType === 'DROPDOWN'
              ? form.dropdownOptionsText
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : undefined,
        }),
      }),
    onSuccess: () => {
      setError(null);
      setModalOpen(false);
      setForm({
        fieldName: '',
        internalKey: '',
        fieldType: 'TEXT',
        description: '',
        isRequired: false,
        defaultValue: '',
        dropdownOptionsText: '',
        visibility: 'ALL_AUTHORIZED',
      });
      queryClient.invalidateQueries({ queryKey: ['custom-fields'] });
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Unable to create custom field.');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/custom-fields/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['custom-fields'] });
    },
  });

  const fields = data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Dynamic Student Custom Fields
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Extend student records without altering database tables. Active fields are automatically
            included in downloadable Excel/CSV templates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          New Custom Field
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-5 py-3 font-semibold">Field Name &amp; Key</th>
                <th className="px-5 py-3 font-semibold">Type</th>
                <th className="px-5 py-3 font-semibold">Visibility</th>
                <th className="px-5 py-3 font-semibold">Student Records</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    Loading custom field schema...
                  </td>
                </tr>
              ) : (
                fields.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {f.fieldName}{' '}
                        {f.isRequired && (
                          <span className="text-xs text-rose-600 dark:text-rose-400">· Required</span>
                        )}
                      </p>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">{f.internalKey}</p>
                      {f.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {f.description}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs">{f.fieldType}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-400">
                      {f.visibility.replace(/_/g, ' ')}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs tabular-nums">
                      {f.usageCount} linked
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusText status={f.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={toggleMutation.isPending}
                        onClick={() => toggleMutation.mutate({ id: f.id, isActive: !f.isActive })}
                        className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
                      >
                        {f.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Custom Field Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-cf-title"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <h2 id="create-cf-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Create Dynamic Student Field
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="mt-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
                {error}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label htmlFor="cf-name" className="block text-xs font-semibold mb-1">
                  Field Name *
                </label>
                <input
                  id="cf-name"
                  required
                  value={form.fieldName}
                  onChange={(e) => setForm({ ...form, fieldName: e.target.value })}
                  placeholder="e.g. T-Shirt Size"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cf-type" className="block text-xs font-semibold mb-1">
                    Field Type *
                  </label>
                  <select
                    id="cf-type"
                    value={form.fieldType}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        fieldType: e.target.value as CustomFieldItem['fieldType'],
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="TEXT">TEXT</option>
                    <option value="NUMBER">NUMBER</option>
                    <option value="DATE">DATE</option>
                    <option value="BOOLEAN">BOOLEAN</option>
                    <option value="DROPDOWN">DROPDOWN</option>
                    <option value="EMAIL">EMAIL</option>
                    <option value="PHONE">PHONE</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="cf-vis" className="block text-xs font-semibold mb-1">
                    Visibility
                  </label>
                  <select
                    id="cf-vis"
                    value={form.visibility}
                    onChange={(e) => setForm({ ...form, visibility: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="ALL_AUTHORIZED">All Authorized</option>
                    <option value="STUDENT_READABLE">Student Readable</option>
                    <option value="MENTOR_AND_ABOVE">Mentor &amp; Above</option>
                    <option value="ADMIN_ONLY">Admin Only</option>
                  </select>
                </div>
              </div>

              {form.fieldType === 'DROPDOWN' && (
                <div>
                  <label htmlFor="cf-opts" className="block text-xs font-semibold mb-1">
                    Dropdown Options (comma separated) *
                  </label>
                  <input
                    id="cf-opts"
                    required
                    value={form.dropdownOptionsText}
                    onChange={(e) => setForm({ ...form, dropdownOptionsText: e.target.value })}
                    placeholder="S, M, L, XL, XXL"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}

              <div>
                <label htmlFor="cf-desc" className="block text-xs font-semibold mb-1">
                  Description
                </label>
                <input
                  id="cf-desc"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Purpose of this departmental field"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={form.isRequired}
                  onChange={(e) => setForm({ ...form, isRequired: e.target.checked })}
                />
                Require value during student creation and Excel imports
              </label>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                >
                  {createMutation.isPending ? 'Saving...' : 'Create Field'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
