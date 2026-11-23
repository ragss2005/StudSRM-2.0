import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { StatusText } from '../../components/StatusText';
import type {
  BatchItem,
  DepartmentItem,
  FacultyItem,
  ProgrammeItem,
  SectionItem,
  SemesterItem,
} from '../../types/studsrm';

type AdminTab = 'structure' | 'faculty' | 'assignments' | 'users' | 'settings' | 'api';

export function AcademicStructurePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = Boolean(user?.roles.includes('ADMIN'));

  const [tab, setTab] = useState<AdminTab>('structure');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
  const { data: semesters } = useQuery({
    queryKey: ['semesters'],
    queryFn: () => apiFetch<{ items: SemesterItem[] }>('/semesters'),
  });
  const { data: sections } = useQuery({
    queryKey: ['sections'],
    queryFn: () => apiFetch<{ items: SectionItem[] }>('/sections'),
  });
  const { data: facultyData } = useQuery({
    queryKey: ['faculty'],
    queryFn: () => apiFetch<{ items: FacultyItem[] }>('/faculty'),
  });
  const { data: mentorAssignments } = useQuery({
    queryKey: ['mentor-assignments'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          mentorName: string;
          mentorEmployeeId: string;
          batchName: string;
          sectionName: string;
          semesterNumber: number;
          academicYear: string;
        }>;
      }>('/mentors/assignments'),
  });
  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          email: string;
          accountStatus: string;
          emailVerified: boolean;
          roles: string[];
          lastLoginAt: string | null;
        }>;
      }>('/users'),
    enabled: isAdmin && tab === 'users',
  });
  const { data: settingsData } = useQuery({
    queryKey: ['system-settings'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          settingKey: string;
          settingValue: string;
          category: string;
          description: string | null;
        }>;
      }>('/settings'),
    enabled: tab === 'settings',
  });
  const { data: openapiData } = useQuery({
    queryKey: ['openapi'],
    queryFn: () =>
      apiFetch<{
        info: { title: string; version: string; description: string };
        paths: Record<string, Record<string, { summary: string; tags?: string[] }>>;
      }>('/openapi.json'),
    enabled: tab === 'api',
  });

  // Inline creation states
  const [newBatch, setNewBatch] = useState({
    batchName: '',
    admissionYear: '2025',
    graduationYear: '2029',
    programmeId: '',
  });
  const [newSection, setNewSection] = useState({
    sectionName: '',
    batchId: '',
    semesterId: '',
    departmentId: '',
  });
  const [newMentorAssign, setNewMentorAssign] = useState({
    mentorId: '',
    batchId: '',
    sectionId: '',
    semesterId: '',
    academicYear: '2025-2026',
  });

  const batchMutation = useMutation({
    mutationFn: () =>
      apiFetch('/batches', {
        method: 'POST',
        body: JSON.stringify({
          ...newBatch,
          programmeId: newBatch.programmeId || progs?.items[0]?.id,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback(`Batch ${newBatch.batchName} created.`);
      setNewBatch({ batchName: '', admissionYear: '2025', graduationYear: '2029', programmeId: '' });
      queryClient.invalidateQueries({ queryKey: ['batches'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to create batch.'),
  });

  const sectionMutation = useMutation({
    mutationFn: () => {
      const sem = semesters?.items.find((s) => s.id === newSection.semesterId) ?? semesters?.items[0];
      return apiFetch('/sections', {
        method: 'POST',
        body: JSON.stringify({
          sectionName: newSection.sectionName,
          batchId: newSection.batchId || sem?.batchId || batches?.items[0]?.id,
          semesterId: sem?.id,
          departmentId: depts?.items[0]?.id,
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback(`Section ${newSection.sectionName.toUpperCase()} created.`);
      setNewSection({ sectionName: '', batchId: '', semesterId: '', departmentId: '' });
      queryClient.invalidateQueries({ queryKey: ['sections'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to create section.'),
  });

  const mentorAssignMutation = useMutation({
    mutationFn: () => {
      const sec = sections?.items.find((s) => s.id === newMentorAssign.sectionId);
      return apiFetch('/mentors/assignments', {
        method: 'POST',
        body: JSON.stringify({
          mentorId: newMentorAssign.mentorId,
          batchId: sec?.batchId || newMentorAssign.batchId,
          sectionId: newMentorAssign.sectionId,
          semesterId: sec?.semesterId || newMentorAssign.semesterId,
          academicYear: newMentorAssign.academicYear,
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback('Mentor assignment saved and logged.');
      queryClient.invalidateQueries({ queryKey: ['mentor-assignments'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to assign mentor.'),
  });

  const removeMentorMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/mentors/assignments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mentor-assignments'] });
    },
  });

  const userStatusMutation = useMutation({
    mutationFn: ({ id, accountStatus }: { id: string; accountStatus: string }) =>
      apiFetch(`/users/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const tabs: Array<{ key: AdminTab; label: string; adminOnly?: boolean }> = [
    { key: 'structure', label: 'Academic Structure' },
    { key: 'faculty', label: 'Faculty Directory' },
    { key: 'assignments', label: 'Mentor Allocations' },
    { key: 'users', label: 'User Accounts', adminOnly: true },
    { key: 'settings', label: 'Settings' },
    { key: 'api', label: 'REST API Spec' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Academic Structure &amp; Department Governance
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Configure departments, programmes, batches, semesters, sections, mentor assignments, and
          account governance.
        </p>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 w-fit">
        {tabs
          .filter((t) => !t.adminOnly || isAdmin)
          .map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setFeedback(null);
                setErrorMsg(null);
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === t.key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* TAB 1: ACADEMIC STRUCTURE */}
      {tab === 'structure' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Batches */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Academic Batches ({batches?.items.length ?? 0})
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(batches?.items ?? []).map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-mono font-semibold text-slate-900 dark:text-white">
                        {b.batchName}
                      </p>
                      <p className="text-xs text-slate-500">{b.programmeName}</p>
                    </div>
                    <StatusText status={b.status} />
                  </div>
                ))}
              </div>

              {isAdmin && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    batchMutation.mutate();
                  }}
                  className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2"
                >
                  <input
                    required
                    placeholder="2025-2029"
                    aria-label="New batch name"
                    value={newBatch.batchName}
                    onChange={(e) => setNewBatch({ ...newBatch, batchName: e.target.value })}
                    className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    required
                    type="number"
                    aria-label="Admission year"
                    value={newBatch.admissionYear}
                    onChange={(e) =>
                      setNewBatch({
                        ...newBatch,
                        admissionYear: e.target.value,
                        graduationYear: String(Number(e.target.value) + 4),
                      })
                    }
                    className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={batchMutation.isPending}
                    className="px-3 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                  >
                    Add Batch
                  </button>
                </form>
              )}
            </section>

            {/* Sections */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Class Sections ({sections?.items.length ?? 0})
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {(sections?.items ?? []).map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between text-sm">
                    <span className="font-mono text-xs">
                      Batch {s.batchName} · Sem {s.semesterNumber} ·{' '}
                      <strong className="text-slate-900 dark:text-white">Section {s.sectionName}</strong>
                    </span>
                    <StatusText status={s.status} />
                  </div>
                ))}
              </div>

              {isAdmin && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sectionMutation.mutate();
                  }}
                  className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2"
                >
                  <select
                    aria-label="Semester for new section"
                    value={newSection.semesterId}
                    onChange={(e) => {
                      const sem = semesters?.items.find((s) => s.id === e.target.value);
                      setNewSection({
                        ...newSection,
                        semesterId: e.target.value,
                        batchId: sem?.batchId || '',
                      });
                    }}
                    className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(semesters?.items ?? []).map((sem) => (
                      <option key={sem.id} value={sem.id}>
                        {sem.batchName} · Sem {sem.semesterNumber}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Section (e.g. D)"
                    aria-label="New section name"
                    value={newSection.sectionName}
                    onChange={(e) => setNewSection({ ...newSection, sectionName: e.target.value })}
                    className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={sectionMutation.isPending}
                    className="px-3 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                  >
                    Add Section
                  </button>
                </form>
              )}
            </section>
          </div>

          {/* Departments & Programmes */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
              Departments &amp; Programmes
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {(progs?.items ?? []).map((p) => (
                <div
                  key={p.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60"
                >
                  <p className="text-xs font-mono text-slate-500">
                    {p.departmentCode} · {p.programmeCode} · {p.durationSemesters} semesters
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white mt-1">
                    {p.programmeName}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: FACULTY DIRECTORY */}
      {tab === 'faculty' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-5 py-3 font-semibold">Employee ID</th>
                  <th className="px-5 py-3 font-semibold">Faculty Name</th>
                  <th className="px-5 py-3 font-semibold">Designation</th>
                  <th className="px-5 py-3 font-semibold">Email</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(facultyData?.items ?? []).map((f) => (
                  <tr key={f.id}>
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold">{f.employeeId}</td>
                    <td className="px-5 py-3.5 font-medium">{f.fullName}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-400">
                      {f.designation}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs">{f.institutionalEmail}</td>
                    <td className="px-5 py-3.5">
                      <StatusText status={f.employmentStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: MENTOR ASSIGNMENTS */}
      {tab === 'assignments' && (
        <div className="space-y-6">
          {isAdmin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                mentorAssignMutation.mutate();
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-semibold mb-1">Faculty Member</label>
                <select
                  required
                  value={newMentorAssign.mentorId}
                  onChange={(e) =>
                    setNewMentorAssign({ ...newMentorAssign, mentorId: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Select faculty...</option>
                  {(facultyData?.items ?? []).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fullName} ({f.employeeId})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Target Class Section</label>
                <select
                  required
                  value={newMentorAssign.sectionId}
                  onChange={(e) =>
                    setNewMentorAssign({ ...newMentorAssign, sectionId: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Select section...</option>
                  {(sections?.items ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.batchName} · Sem {s.semesterNumber} · Sec {s.sectionName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Academic Year</label>
                <input
                  required
                  value={newMentorAssign.academicYear}
                  onChange={(e) =>
                    setNewMentorAssign({ ...newMentorAssign, academicYear: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                disabled={mentorAssignMutation.isPending}
                className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
              >
                Assign Mentor
              </button>
            </form>
          )}

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-5 py-3 font-semibold">Mentor</th>
                  <th className="px-5 py-3 font-semibold">Assigned Class</th>
                  <th className="px-5 py-3 font-semibold">Academic Year</th>
                  {isAdmin && <th className="px-5 py-3 font-semibold text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(mentorAssignments?.items ?? []).map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3.5">
                      <p className="font-medium">{m.mentorName}</p>
                      <p className="text-xs font-mono text-slate-500">{m.mentorEmployeeId}</p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs">
                      Batch {m.batchName} · Sem {m.semesterNumber} · Section {m.sectionName}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-500">{m.academicYear}</td>
                    {isAdmin && (
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => removeMentorMutation.mutate(m.id)}
                          aria-label={`Remove mentor assignment for ${m.mentorName}`}
                          className="p-1.5 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* TAB 4: USERS (ADMIN ONLY) */}
      {tab === 'users' && isAdmin && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-5 py-3 font-semibold">Account Email</th>
                  <th className="px-5 py-3 font-semibold">Roles</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold text-right">Governance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(usersData?.items ?? []).map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 font-mono text-xs">{u.email}</td>
                    <td className="px-5 py-3 text-xs font-medium text-slate-600 dark:text-slate-300">
                      {u.roles.join(' · ')}
                    </td>
                    <td className="px-5 py-3">
                      <StatusText status={u.accountStatus} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <select
                        aria-label={`Account status for ${u.email}`}
                        value={u.accountStatus}
                        onChange={(e) =>
                          userStatusMutation.mutate({ id: u.id, accountStatus: e.target.value })
                        }
                        className="px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="PENDING_VERIFICATION">Pending Verification</option>
                        <option value="SUSPENDED">Suspended</option>
                        <option value="DEACTIVATED">Deactivated</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 5: SETTINGS */}
      {tab === 'settings' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {(settingsData?.items ?? []).map((st) => (
            <div key={st.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {st.settingKey} <span className="text-xs font-normal text-slate-500">· {st.category}</span>
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{st.description}</p>
              </div>
              <span className="font-mono text-xs px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                {st.settingValue}
              </span>
            </div>
          ))}
        </section>
      )}

      {/* TAB 6: LIVE OPENAPI SPEC */}
      {tab === 'api' && openapiData && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {openapiData.info.title} · v{openapiData.info.version}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{openapiData.info.description}</p>
            </div>
            <a
              href="/api/v1/openapi.json"
              target="_blank"
              rel="noreferrer"
              className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
            >
              Raw OpenAPI JSON
            </a>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {Object.entries(openapiData.paths).flatMap(([routePath, methods]) =>
              Object.entries(methods).map(([method, spec]) => (
                <div
                  key={`${method}-${routePath}`}
                  className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-3 font-mono">
                    <span className="font-bold uppercase text-indigo-700 dark:text-indigo-400 w-14">
                      {method}
                    </span>
                    <span className="text-slate-900 dark:text-slate-100">/api/v1{routePath}</span>
                  </div>
                  <span className="text-slate-500 dark:text-slate-400">{spec.summary}</span>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
