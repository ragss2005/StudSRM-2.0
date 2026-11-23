import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  Download,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { StatusText } from '../../components/StatusText';
import { hasAnyRole } from '../../utils/rbac';
import { proposeInstitutionalEmail } from '../../utils/importEngine';
import type {
  BatchItem,
  CustomFieldItem,
  DepartmentItem,
  ProgrammeItem,
  SectionItem,
  StudentRecord,
} from '../../types/studsrm';

export function StudentDirectoryPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [batchId, setBatchId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [semester, setSemester] = useState('');
  const [accountStatus, setAccountStatus] = useState('');
  const [sortBy, setSortBy] = useState('registerNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [addOpen, setAddOpen] = useState(searchParams.get('action') === 'add');
  const [formError, setFormError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    registerNumber: string;
    email: string;
    devToken?: string;
  } | null>(null);

  const canAddStudent = user ? hasAnyRole(user.roles, ['ADMIN', 'MENTOR']) : false;

  const { data: studentsData, isLoading, error } = useQuery({
    queryKey: [
      'students',
      { search, batchId, sectionId, semester, accountStatus, sortBy, sortDir, page },
    ],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (batchId) qs.set('batchId', batchId);
      if (sectionId) qs.set('sectionId', sectionId);
      if (semester) qs.set('semester', semester);
      if (accountStatus) qs.set('accountStatus', accountStatus);
      qs.set('sortBy', sortBy);
      qs.set('sortDir', sortDir);
      qs.set('page', String(page));
      qs.set('pageSize', '15');
      return apiFetch<{
        items: StudentRecord[];
        pagination: { page: number; pageSize: number; total: number; totalPages: number };
      }>(`/students?${qs.toString()}`);
    },
  });

  const { data: depts } = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiFetch<{ items: DepartmentItem[] }>('/departments'),
  });
  const { data: progs } = useQuery({
    queryKey: ['programmes'],
    queryFn: () => apiFetch<{ items: ProgrammeItem[] }>('/programmes'),
  });
  const { data: batches } = useQuery({
    queryKey: ['batches'],
    queryFn: () => apiFetch<{ items: BatchItem[] }>('/batches'),
  });
  const { data: sections } = useQuery({
    queryKey: ['sections'],
    queryFn: () => apiFetch<{ items: SectionItem[] }>('/sections'),
  });
  const { data: customFieldsData } = useQuery({
    queryKey: ['custom-fields', 'active'],
    queryFn: () => apiFetch<{ items: CustomFieldItem[] }>('/custom-fields?activeOnly=true'),
  });

  // Individual Student Form State
  const [form, setForm] = useState({
    registerNumber: '',
    fullName: '',
    universityStudentId: '',
    institutionalEmail: '',
    personalEmail: '',
    phoneNumber: '',
    dateOfBirth: '',
    gender: '',
    departmentId: '',
    programmeId: '',
    batchId: '',
    sectionId: '',
    currentSemester: '3',
    admissionYear: '2024',
  });
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  // Filter sections for mentor scope in Add Student modal
  const assignableSections = useMemo(() => {
    const all = sections?.items ?? [];
    if (!user || hasAnyRole(user.roles, ['ADMIN'])) return all;
    const allowed = user.mentorAssignedSections ?? [];
    return all.filter((sec) =>
      allowed.some((a) => a.batchId === sec.batchId && a.sectionId === sec.id)
    );
  }, [sections, user]);

  const createMutation = useMutation({
    mutationFn: () => {
      const selectedSection = assignableSections.find((s) => s.id === form.sectionId) ?? assignableSections[0];
      const selectedBatch = (batches?.items ?? []).find((b) => b.id === (form.batchId || selectedSection?.batchId));
      const selectedProg = (progs?.items ?? []).find((p) => p.id === (form.programmeId || selectedBatch?.programmeId));
      const selectedDept = (depts?.items ?? []).find((d) => d.id === (form.departmentId || selectedSection?.departmentId));

      return apiFetch<{
        student: StudentRecord;
        devVerificationToken?: string;
      }>('/students', {
        method: 'POST',
        body: JSON.stringify({
          registerNumber: form.registerNumber,
          fullName: form.fullName,
          universityStudentId: form.universityStudentId || undefined,
          institutionalEmail: form.institutionalEmail || undefined,
          personalEmail: form.personalEmail || undefined,
          phoneNumber: form.phoneNumber || undefined,
          dateOfBirth: form.dateOfBirth || undefined,
          gender: form.gender || undefined,
          departmentId: selectedDept?.id,
          programmeId: selectedProg?.id,
          batchId: selectedBatch?.id,
          sectionId: selectedSection?.id,
          currentSemester: Number(form.currentSemester || selectedSection?.semesterNumber || 3),
          admissionYear: Number(form.admissionYear || selectedBatch?.admissionYear || 2024),
          customFields: customValues,
        }),
      });
    },
    onSuccess: (res) => {
      setFormError(null);
      setAddOpen(false);
      setSearchParams({});
      setCreatedBanner({
        registerNumber: res.student.registerNumber,
        email: res.student.institutionalEmail,
        devToken: res.devVerificationToken,
      });
      setForm({
        registerNumber: '',
        fullName: '',
        universityStudentId: '',
        institutionalEmail: '',
        personalEmail: '',
        phoneNumber: '',
        dateOfBirth: '',
        gender: '',
        departmentId: '',
        programmeId: '',
        batchId: '',
        sectionId: '',
        currentSemester: '3',
        admissionYear: '2024',
      });
      setCustomValues({});
      queryClient.invalidateQueries({ queryKey: ['students'] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Failed to create student.');
    },
  });

  const toggleSort = (col: string) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const studentsList = studentsData?.items ?? [];
  const pagination = studentsData?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Student Directory
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {pagination ? `${pagination.total} authorized student record(s)` : 'Loading authorized student records...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadAuthenticatedFile('/students/export', 'studsrm-students-export.csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {canAddStudent && (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Student
            </button>
          )}
        </div>
      </div>

      {createdBanner && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-emerald-900 dark:text-emerald-200">
          <div>
            <p className="font-semibold">
              Student {createdBanner.registerNumber} provisioned in Pending Verification status.
            </p>
            <p className="text-xs font-mono mt-0.5">
              Login Email: {createdBanner.email}
              {createdBanner.devToken ? ` · Dev Verification Token: ${createdBanner.devToken}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreatedBanner(null)}
            className="text-xs font-semibold underline self-start sm:self-center"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="Search students by register number or name"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search register number, name, or email..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
        </div>

        <select
          aria-label="Filter by batch"
          value={batchId}
          onChange={(e) => {
            setBatchId(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="">All Batches</option>
          {(batches?.items ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              Batch {b.batchName}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by section"
          value={sectionId}
          onChange={(e) => {
            setSectionId(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="">All Sections</option>
          {(sections?.items ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.batchName} · Sec {s.sectionName}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by semester"
          value={semester}
          onChange={(e) => {
            setSemester(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="">All Semesters</option>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
            <option key={sem} value={String(sem)}>
              Semester {sem}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by account status"
          value={accountStatus}
          onChange={(e) => {
            setAccountStatus(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="">All Account Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="PENDING_VERIFICATION">Pending Verification</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="DEACTIVATED">Deactivated</option>
        </select>
      </div>

      {/* Data Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {error ? (
          <div className="p-6 text-sm text-rose-700 dark:text-rose-400">
            Unable to load student records.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-5 py-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort('registerNumber')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Register No
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-5 py-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort('fullName')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Student Name
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-5 py-3 font-semibold">Class</th>
                  <th className="px-5 py-3 font-semibold">Institutional Email</th>
                  <th className="px-5 py-3 font-semibold">Account Status</th>
                  <th className="px-5 py-3 font-semibold text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {isLoading ? (
                  [1, 2, 3, 4, 5].map((i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={6} className="px-5 py-4">
                        <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-full" />
                      </td>
                    </tr>
                  ))
                ) : studentsList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-500 dark:text-slate-400">
                      No student records match the current filters.
                    </td>
                  </tr>
                ) : (
                  studentsList.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {st.registerNumber}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center shrink-0">
                            {st.fullName
                              .split(' ')
                              .slice(0, 2)
                              .map((p) => p[0])
                              .join('')
                              .toUpperCase()}
                          </div>
                          <div>
                            <p className="font-medium text-slate-900 dark:text-slate-100">
                              {st.fullName}
                            </p>
                            <p className="text-xs text-slate-500">{st.departmentCode}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {st.batchName} · Sem {st.currentSemester} · Sec {st.sectionName}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                        {st.institutionalEmail}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusText status={st.accountStatus} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          to={`/students/${st.id}`}
                          className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
                        >
                          View profile
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add Individual Student Modal */}
      {addOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-student-title"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 id="add-student-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Add Individual Student
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Account will enter Pending Verification status until institutional email is verified.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
                {formError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="mt-5 space-y-4"
            >
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="st-reg" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Register Number *
                  </label>
                  <input
                    id="st-reg"
                    required
                    value={form.registerNumber}
                    onChange={(e) => setForm({ ...form, registerNumber: e.target.value })}
                    placeholder="RA2411003050299"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  {form.registerNumber.trim().length >= 8 && (
                    <p className="text-[11px] font-mono text-slate-500 mt-1">
                      Proposed login: {proposeInstitutionalEmail(form.registerNumber).toLowerCase()}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="st-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Full Name *
                  </label>
                  <input
                    id="st-name"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    placeholder="Student full name"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label htmlFor="st-section" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Class (Batch &amp; Section) *
                  </label>
                  <select
                    id="st-section"
                    required
                    value={form.sectionId}
                    onChange={(e) => {
                      const sec = assignableSections.find((s) => s.id === e.target.value);
                      setForm({
                        ...form,
                        sectionId: e.target.value,
                        batchId: sec?.batchId || '',
                        departmentId: sec?.departmentId || '',
                        currentSemester: String(sec?.semesterNumber || 3),
                      });
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select authorized class...</option>
                    {assignableSections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        Batch {sec.batchName} · Sem {sec.semesterNumber} · Sec {sec.sectionName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="st-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Institutional Email (optional override)
                  </label>
                  <input
                    id="st-email"
                    type="email"
                    value={form.institutionalEmail}
                    onChange={(e) => setForm({ ...form, institutionalEmail: e.target.value })}
                    placeholder="Auto-generated if blank"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label htmlFor="st-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Phone Number
                  </label>
                  <input
                    id="st-phone"
                    value={form.phoneNumber}
                    onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                    placeholder="+91 98402 00000"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label htmlFor="st-pemail" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Personal Email
                  </label>
                  <input
                    id="st-pemail"
                    type="email"
                    value={form.personalEmail}
                    onChange={(e) => setForm({ ...form, personalEmail: e.target.value })}
                    placeholder="student@gmail.com"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {(customFieldsData?.items ?? []).length > 0 && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
                    Dynamic Custom Fields
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {(customFieldsData?.items ?? []).map((cf) => (
                      <div key={cf.id}>
                        <label
                          htmlFor={`cf-${cf.id}`}
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {cf.fieldName} {cf.isRequired ? '*' : ''}
                        </label>
                        {cf.fieldType === 'DROPDOWN' ? (
                          <select
                            id={`cf-${cf.id}`}
                            value={customValues[cf.id] || ''}
                            onChange={(e) =>
                              setCustomValues({ ...customValues, [cf.id]: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="">Select...</option>
                            {cf.dropdownOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : cf.fieldType === 'BOOLEAN' ? (
                          <select
                            id={`cf-${cf.id}`}
                            value={customValues[cf.id] || ''}
                            onChange={(e) =>
                              setCustomValues({ ...customValues, [cf.id]: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="">Select...</option>
                            <option value="Yes">Yes</option>
                            <option value="No">No</option>
                          </select>
                        ) : (
                          <input
                            id={`cf-${cf.id}`}
                            type={cf.fieldType === 'DATE' ? 'date' : cf.fieldType === 'NUMBER' ? 'number' : 'text'}
                            value={customValues[cf.id] || ''}
                            onChange={(e) =>
                              setCustomValues({ ...customValues, [cf.id]: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {createMutation.isPending ? 'Creating...' : 'Create Student Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
