import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, Save } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { StatusText } from '../../components/StatusText';
import type { AuditLogItem, StudentRecord } from '../../types/studsrm';

interface StudentProfilePayload {
  student: StudentRecord;
  customFields: Array<{
    fieldId: string;
    fieldName: string;
    internalKey: string;
    fieldType: string;
    isRequired: boolean;
    dropdownOptions: string[];
    value: string;
  }>;
  history: AuditLogItem[];
  permissions: {
    canEditProfile: boolean;
    canEditAcademicFields: boolean;
    canEditProtectedIdentity: boolean;
    canChangeStatus: boolean;
    canSubmitChangeRequest: boolean;
  };
  futureModules: Array<{
    key: string;
    title: string;
    phase: string;
    description: string;
  }>;
}

export function StudentProfilePage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ['student', id],
    queryFn: () => apiFetch<StudentProfilePayload>(`/students/${id}`),
    enabled: Boolean(id),
  });

  const [editing, setEditing] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showChangeReq, setShowChangeReq] = useState(false);
  const [changeReqField, setChangeReqField] = useState('universityStudentId');
  const [changeReqValue, setChangeReqValue] = useState('');
  const [changeReqReason, setChangeReqReason] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    personalEmail: '',
    phoneNumber: '',
    alternatePhone: '',
    dateOfBirth: '',
    gender: '',
    universityStudentId: '',
  });
  const [customDraft, setCustomDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    if (data?.student) {
      setForm({
        fullName: data.student.fullName,
        personalEmail: data.student.personalEmail || '',
        phoneNumber: data.student.phoneNumber || '',
        alternatePhone: data.student.alternatePhone || '',
        dateOfBirth: data.student.dateOfBirth || '',
        gender: data.student.gender || '',
        universityStudentId: data.student.universityStudentId || '',
      });
      const cfMap: Record<string, string> = {};
      data.customFields.forEach((f) => {
        cfMap[f.fieldId] = f.value;
      });
      setCustomDraft(cfMap);
    }
  }, [data]);

  const updateMutation = useMutation({
    mutationFn: () => {
      if (data && !data.permissions.canEditAcademicFields) {
        return apiFetch(`/students/${id}`, {
          method: 'PUT',
          body: JSON.stringify({
            personalEmail: form.personalEmail,
            phoneNumber: form.phoneNumber,
            alternatePhone: form.alternatePhone,
          }),
        });
      }
      return apiFetch(`/students/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: form.fullName,
          universityStudentId: form.universityStudentId,
          dateOfBirth: form.dateOfBirth,
          gender: form.gender,
          personalEmail: form.personalEmail,
          phoneNumber: form.phoneNumber,
          alternatePhone: form.alternatePhone,
          customFields: customDraft,
        }),
      });
    },
    onSuccess: () => {
      setSaveError(null);
      setSaveMessage('Student profile saved and recorded in the audit trail.');
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ['student', id] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'student'] });
    },
    onError: (err) => {
      setSaveError(err instanceof Error ? err.message : 'Unable to save profile.');
    },
  });

  const changeReqMutation = useMutation({
    mutationFn: () =>
      apiFetch('/change-requests', {
        method: 'POST',
        body: JSON.stringify({
          requestType: 'IDENTITY_CORRECTION',
          entityType: 'STUDENT',
          entityId: id,
          payload: {
            field: changeReqField,
            proposedValue: changeReqValue.trim(),
            registerNumber: data?.student.registerNumber,
          },
          reason: changeReqReason.trim(),
        }),
      }),
    onSuccess: () => {
      setSaveError(null);
      setSaveMessage('Privileged change request submitted to HOD for review.');
      setShowChangeReq(false);
      setChangeReqValue('');
      setChangeReqReason('');
    },
    onError: (err) => {
      setSaveError(err instanceof Error ? err.message : 'Unable to submit change request.');
    },
  });

  const statusMutation = useMutation({
    mutationFn: (accountStatus: string) =>
      apiFetch(`/students/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus, reason: 'Updated from student profile console' }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['student', id] });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-56 bg-slate-200 dark:bg-slate-800 rounded" />
        <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200">
        {error instanceof Error ? error.message : 'Unable to load student profile.'}
      </div>
    );
  }

  const { student: s, customFields, history, permissions, futureModules } = data;

  return (
    <div className="space-y-8">
      <div>
        <Link
          to="/students"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-400"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to directory
        </Link>

        <div className="mt-3 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-display text-lg font-bold flex items-center justify-center shrink-0">
              {s.fullName
                .split(' ')
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase()}
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {s.fullName}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-1">
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-200">
                  {s.registerNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span>{s.departmentCode}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Batch {s.batchName} / Sem {s.currentSemester} / Sec {s.sectionName}
                </span>
                <span aria-hidden="true">·</span>
                <StatusText status={s.accountStatus} />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {permissions.canSubmitChangeRequest && (
              <button
                type="button"
                onClick={() => {
                  setShowChangeReq((prev) => !prev);
                  setSaveError(null);
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {showChangeReq ? 'Close Request Form' : 'Request Identity Change'}
              </button>
            )}
            {permissions.canEditProfile && (
              <button
                type="button"
                onClick={() => {
                  setEditing((prev) => !prev);
                  setSaveMessage(null);
                  setSaveError(null);
                }}
                className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                {editing ? 'Cancel Editing' : 'Edit Permitted Fields'}
              </button>
            )}
          </div>
        </div>
      </div>

      {saveMessage && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200">
          {saveMessage}
        </div>
      )}
      {saveError && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
          {saveError}
        </div>
      )}

      {showChangeReq && permissions.canSubmitChangeRequest && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Submit Privileged Identity Change Request (HOD Approval)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Protected identifiers require HOD or Administrator review before modification.
          </p>
          <div className="grid sm:grid-cols-3 gap-4 mt-4">
            <div>
              <label htmlFor="cr-field" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Target Field
              </label>
              <select
                id="cr-field"
                value={changeReqField}
                onChange={(e) => setChangeReqField(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="universityStudentId">University Student ID</option>
                <option value="registerNumber">Register Number Correction</option>
                <option value="sectionTransfer">Section Transfer</option>
              </select>
            </div>
            <div>
              <label htmlFor="cr-val" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Proposed Value
              </label>
              <input
                id="cr-val"
                value={changeReqValue}
                onChange={(e) => setChangeReqValue(e.target.value)}
                placeholder="Enter corrected value"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="cr-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Justification
              </label>
              <input
                id="cr-reason"
                value={changeReqReason}
                onChange={(e) => setChangeReqReason(e.target.value)}
                placeholder="Verified against admission slip"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="flex justify-end mt-4">
            <button
              type="button"
              disabled={changeReqMutation.isPending || !changeReqValue.trim() || changeReqReason.trim().length < 5}
              onClick={() => changeReqMutation.mutate()}
              className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {changeReqMutation.isPending ? 'Submitting...' : 'Submit to HOD'}
            </button>
          </div>
        </section>
      )}

      {/* Structured Profile Sections */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Personal & Academic Identity */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              1. Personal &amp; Academic Identity
            </h2>
            {editing && permissions.canEditAcademicFields ? (
              <div className="grid sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
                <div>
                  <label htmlFor="edit-fullname" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input
                    id="edit-fullname"
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="edit-usid" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    University Student ID
                  </label>
                  <input
                    id="edit-usid"
                    value={form.universityStudentId}
                    onChange={(e) => setForm({ ...form, universityStudentId: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="edit-dob" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Date of Birth
                  </label>
                  <input
                    id="edit-dob"
                    type="date"
                    value={form.dateOfBirth}
                    onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="edit-gender" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Gender
                  </label>
                  <select
                    id="edit-gender"
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Not specified</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Non-binary">Non-binary</option>
                    <option value="Prefer not to say">Prefer not to say</option>
                  </select>
                </div>
              </div>
            ) : (
              <dl className="grid sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Permanent Register Number</dt>
                  <dd className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {s.registerNumber}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">University Student ID</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                    {s.universityStudentId || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Date of Birth</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                    {s.dateOfBirth || 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Gender</dt>
                  <dd className="text-slate-800 dark:text-slate-200 mt-0.5">
                    {s.gender || 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Department</dt>
                  <dd className="text-slate-800 dark:text-slate-200 mt-0.5">{s.departmentName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Programme</dt>
                  <dd className="text-slate-800 dark:text-slate-200 mt-0.5">{s.programmeName}</dd>
                </div>
              </dl>
            )}
          </section>

          {/* 2. Contact Information (Editable when permitted) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              2. Contact Information
            </h2>
            {editing ? (
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="edit-pemail" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Personal Email
                    </label>
                    <input
                      id="edit-pemail"
                      type="email"
                      value={form.personalEmail}
                      onChange={(e) => setForm({ ...form, personalEmail: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Primary Phone Number
                    </label>
                    <input
                      id="edit-phone"
                      value={form.phoneNumber}
                      onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-altphone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Alternate / Guardian Phone
                    </label>
                    <input
                      id="edit-altphone"
                      value={form.alternatePhone}
                      onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
                {!permissions.canEditAcademicFields && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={updateMutation.isPending}
                      onClick={() => updateMutation.mutate()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {updateMutation.isPending ? 'Saving...' : 'Save Contact Details'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <dl className="grid sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Institutional Login Email</dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 break-all">
                    {s.institutionalEmail}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Personal Email</dt>
                  <dd className="text-slate-800 dark:text-slate-200 mt-0.5 break-all">
                    {s.personalEmail || 'Not provided'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Phone Number</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                    {s.phoneNumber || 'Not provided'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Alternate Phone</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                    {s.alternatePhone || 'Not provided'}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          {/* 3. Dynamic Custom Fields */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              3. Dynamic Custom Fields
            </h2>
            {customFields.length === 0 ? (
              <p className="text-xs text-slate-500 mt-3">No custom attributes configured.</p>
            ) : editing && permissions.canEditAcademicFields ? (
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid sm:grid-cols-2 gap-4">
                {customFields.map((cf) => (
                  <div key={cf.fieldId}>
                    <label
                      htmlFor={`cf-${cf.fieldId}`}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {cf.fieldName}
                    </label>
                    {cf.fieldType === 'DROPDOWN' ? (
                      <select
                        id={`cf-${cf.fieldId}`}
                        value={customDraft[cf.fieldId] || ''}
                        onChange={(e) => setCustomDraft({ ...customDraft, [cf.fieldId]: e.target.value })}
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
                        id={`cf-${cf.fieldId}`}
                        value={customDraft[cf.fieldId] || ''}
                        onChange={(e) => setCustomDraft({ ...customDraft, [cf.fieldId]: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Not set</option>
                        <option value="true">Yes</option>
                        <option value="false">No</option>
                      </select>
                    ) : (
                      <input
                        id={`cf-${cf.fieldId}`}
                        type={cf.fieldType === 'DATE' ? 'date' : cf.fieldType === 'NUMBER' ? 'number' : 'text'}
                        value={customDraft[cf.fieldId] || ''}
                        onChange={(e) => setCustomDraft({ ...customDraft, [cf.fieldId]: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <dl className="grid sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
                {customFields.map((cf) => (
                  <div key={cf.fieldId}>
                    <dt className="text-xs text-slate-500">{cf.fieldName}</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {cf.value || 'Not set'}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {editing && permissions.canEditAcademicFields && (
              <div className="flex justify-end mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={updateMutation.isPending}
                  onClick={() => updateMutation.mutate()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                >
                  <Save className="w-3.5 h-3.5" />
                  {updateMutation.isPending ? 'Saving...' : 'Save Student Record'}
                </button>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Class, Account & Record History */}
        <div className="lg:col-span-4 space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              4. Class &amp; Account Status
            </h2>
            <dl className="space-y-3 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
              <div className="flex justify-between">
                <dt className="text-xs text-slate-500">Batch</dt>
                <dd className="font-mono tabular-nums font-medium">{s.batchName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-xs text-slate-500">Current Semester</dt>
                <dd className="font-mono tabular-nums font-medium">Semester {s.currentSemester}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-xs text-slate-500">Section</dt>
                <dd className="font-mono font-medium">Section {s.sectionName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-xs text-slate-500">Email Verified</dt>
                <dd className="text-xs font-semibold">
                  {s.emailVerified ? 'Verified' : 'Awaiting Verification'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-xs text-slate-500">Account Status</dt>
                <dd>
                  <StatusText status={s.accountStatus} />
                </dd>
              </div>
            </dl>

            {permissions.canChangeStatus && (
              <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                <label
                  htmlFor="admin-status-select"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Administrative Status Control
                </label>
                <select
                  id="admin-status-select"
                  value={s.accountStatus || 'PENDING_VERIFICATION'}
                  onChange={(e) => statusMutation.mutate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="PENDING_VERIFICATION">Pending Verification</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="DEACTIVATED">Deactivated</option>
                </select>
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              5. Record Audit History
            </h2>
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {history.length === 0 ? (
                <p className="text-xs text-slate-500">No changes recorded yet.</p>
              ) : (
                history.map((h) => (
                  <div key={h.id} className="py-2.5 text-xs">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      {h.action.replace(/_/g, ' ')}
                    </p>
                    <p className="text-slate-500 font-mono mt-0.5">
                      {h.actorEmail} · {new Date(h.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Extensible Phase 2-5 Modules */}
      <section>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
          Future Academic Modules (Coming in Later Phases)
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {futureModules.map((m) => (
            <div
              key={m.key}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
            >
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{m.phase}</span>
                <Clock className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-1.5">
                {m.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                {m.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
