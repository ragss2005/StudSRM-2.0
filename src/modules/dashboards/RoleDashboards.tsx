import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  SlidersHorizontal,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { StatusText } from '../../components/StatusText';
import type { AuditLogItem, NotificationItem } from '../../types/studsrm';

function MetricTile({
  label,
  value,
  subtext,
}: {
  label: string;
  value: number | string;
  subtext?: string;
}) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-white mt-2">
        {value}
      </p>
      {subtext && (
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{subtext}</p>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-8 w-64 bg-slate-200 dark:bg-slate-800 rounded-lg" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        ))}
      </div>
      <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. STUDENT DASHBOARD
// ---------------------------------------------------------------------------

export function StudentDashboard() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', 'student'],
    queryFn: () =>
      apiFetch<{
        student: {
          id: string;
          registerNumber: string;
          universityStudentId: string | null;
          fullName: string;
          institutionalEmail: string;
          personalEmail: string | null;
          phoneNumber: string | null;
          currentSemester: number;
          admissionYear: number;
          departmentCode: string;
          departmentName: string;
          institutionName: string;
          programmeCode: string;
          programmeName: string;
          batchName: string;
          sectionName: string;
          accountStatus: string;
          emailVerified: boolean;
        } | null;
        customFields: Array<{ fieldName: string; value: string; fieldType: string }>;
        notifications: NotificationItem[];
        upcomingModules: Array<{ key: string; title: string; phase: string; status: string; path?: string }>;
      }>('/dashboard/student'),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200">
        Unable to load student portal data.
      </div>
    );
  }

  const s = data.student;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {s?.institutionName || 'Computer Science and Engineering'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Welcome back, {s?.fullName || 'Student'}
          </h1>
          {s && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-2">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-200">
                {s.registerNumber}
              </span>
              <span aria-hidden="true">·</span>
              <span>{s.programmeName}</span>
              <span aria-hidden="true">·</span>
              <span>
                Batch {s.batchName} / Sem {s.currentSemester} / Sec {s.sectionName}
              </span>
              <span aria-hidden="true">·</span>
              <StatusText status={s.accountStatus} />
            </div>
          )}
        </div>
        {s && (
          <Link
            to={`/students/${s.id}`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            View &amp; Edit Contact Profile
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      {/* Academic Identity Summary */}
      {s && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Verified Academic Identity
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-y-5 gap-x-6 mt-5 pt-5 border-t border-slate-100 dark:border-slate-800">
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Register Number</dt>
              <dd className="font-mono text-sm font-semibold text-slate-900 dark:text-white mt-1">
                {s.registerNumber}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Institutional Email</dt>
              <dd className="font-mono text-sm text-slate-900 dark:text-slate-200 mt-1 break-all">
                {s.institutionalEmail}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Department &amp; Programme</dt>
              <dd className="text-sm text-slate-900 dark:text-slate-200 mt-1">
                {s.departmentCode} · {s.programmeCode}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Batch, Semester &amp; Section</dt>
              <dd className="text-sm font-mono tabular-nums text-slate-900 dark:text-slate-200 mt-1">
                {s.batchName} · Sem {s.currentSemester} · Sec {s.sectionName}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Phone Number</dt>
              <dd className="text-sm font-mono text-slate-900 dark:text-slate-200 mt-1">
                {s.phoneNumber || 'Not provided'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Personal Email</dt>
              <dd className="text-sm text-slate-900 dark:text-slate-200 mt-1 break-all">
                {s.personalEmail || 'Not provided'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Admission Year</dt>
              <dd className="text-sm font-mono tabular-nums text-slate-900 dark:text-slate-200 mt-1">
                {s.admissionYear}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Account Verification</dt>
              <dd className="mt-1">
                <StatusText status={s.accountStatus} />
              </dd>
            </div>
          </dl>

          {data.customFields.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Department Custom Attributes
              </h3>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-3">
                {data.customFields.map((cf) => (
                  <div key={cf.fieldName}>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">{cf.fieldName}</dt>
                    <dd className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {cf.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </section>
      )}

      {/* Active StudSRM Modules (Phases 2–5 Live) */}
      <section>
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            StudSRM Active Modules
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Live academic, attendance, OD, portfolio &amp; AI workflows
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.upcomingModules.map((mod) => (
            <Link
              key={mod.key}
              to={mod.path || '/student'}
              className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-xl p-5 flex flex-col justify-between transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-indigo-700 dark:text-indigo-400 font-medium">
                  <span>{mod.phase}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-2">
                  {mod.title}
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2.5 leading-relaxed">
                {mod.status}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* Notifications */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Recent Notifications
        </h2>
        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {data.notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-3">No notifications yet.</p>
          ) : (
            data.notifications.map((n) => (
              <div key={n.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{n.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{n.message}</p>
                </div>
                <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
                  {new Date(n.createdAt).toLocaleDateString()}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. FACULTY DASHBOARD
// ---------------------------------------------------------------------------

export function FacultyDashboard() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', 'faculty'],
    queryFn: () =>
      apiFetch<{
        faculty: {
          employeeId: string;
          fullName: string;
          institutionalEmail: string;
          phoneNumber: string | null;
          designation: string;
          departmentCode: string;
          departmentName: string;
        } | null;
        assignments: Array<{
          id: string;
          batchName: string;
          sectionName: string;
          semesterNumber: number;
          academicYear: string;
          subjectCode: string | null;
          subjectName: string | null;
        }>;
        authorizedStudentCount: number;
        recentStudents: Array<{
          id: string;
          registerNumber: string;
          fullName: string;
          batchName: string;
          sectionName: string;
          accountStatus: string | null;
        }>;
      }>('/dashboard/faculty'),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
        Failed to load faculty overview.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {data.faculty?.departmentName || 'Computer Science and Engineering'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {data.faculty?.fullName || 'Faculty Workspace'}
          </h1>
          {data.faculty && (
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">
              <span className="font-mono">{data.faculty.employeeId}</span> · {data.faculty.designation} ·{' '}
              <span className="font-mono">{data.faculty.institutionalEmail}</span>
            </p>
          )}
        </div>
        <Link
          to="/students"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
        >
          Authorized Student Directory
          <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile label="Assigned Academic Groups" value={data.assignments.length} subtext="Active semester allocations" />
        <MetricTile label="Authorized Students" value={data.authorizedStudentCount} subtext="Scoped to assigned sections" />
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Faculty Operations</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <Link
              to="/faculty/attendance"
              className="px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
            >
              QR Attendance
            </Link>
            <Link
              to="/faculty/academics"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Internal Marks
            </Link>
            <Link
              to="/smart-query"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Smart Query
            </Link>
          </div>
        </div>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Assigned Subjects &amp; Sections
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-semibold">Subject</th>
                <th className="px-6 py-3 font-semibold">Batch</th>
                <th className="px-6 py-3 font-semibold">Semester</th>
                <th className="px-6 py-3 font-semibold">Section</th>
                <th className="px-6 py-3 font-semibold">Academic Year</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.assignments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-slate-500">
                    No active subject or section assignments yet.
                  </td>
                </tr>
              ) : (
                data.assignments.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3.5">
                      <span className="font-mono text-xs text-slate-500 mr-2">{a.subjectCode || '—'}</span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {a.subjectName || 'Academic Group'}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 font-mono tabular-nums">{a.batchName}</td>
                    <td className="px-6 py-3.5 font-mono tabular-nums">Sem {a.semesterNumber}</td>
                    <td className="px-6 py-3.5 font-mono">Section {a.sectionName}</td>
                    <td className="px-6 py-3.5 font-mono tabular-nums text-slate-500">{a.academicYear}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Authorized Students Preview
          </h2>
          <Link to="/students" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
            View all
          </Link>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.recentStudents.map((st) => (
            <Link
              key={st.id}
              to={`/students/${st.id}`}
              className="px-6 py-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{st.fullName}</p>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {st.registerNumber} · {st.batchName} / Sec {st.sectionName}
                </p>
              </div>
              <StatusText status={st.accountStatus} />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. MENTOR DASHBOARD
// ---------------------------------------------------------------------------

export function MentorDashboard() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', 'mentor'],
    queryFn: () =>
      apiFetch<{
        assignedClasses: Array<{
          id: string;
          batchId: string;
          batchName: string;
          sectionId: string;
          sectionName: string;
          semesterNumber: number;
          academicYear: string;
        }>;
        metrics: {
          totalStudents: number;
          activeAccounts: number;
          pendingVerifications: number;
          recentImportsCount: number;
          importErrorsCount: number;
        };
        recentImports: Array<{
          id: string;
          fileName: string;
          status: string;
          totalRows: number;
          newCount: number;
          invalidCount: number;
          createdAt: string;
        }>;
        recentlyUpdatedStudents: Array<{
          id: string;
          registerNumber: string;
          fullName: string;
          batchName: string;
          sectionName: string;
          accountStatus: string | null;
          updatedAt: string;
        }>;
      }>('/dashboard/mentor'),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
        Failed to load mentor dashboard.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Class Mentorship Workspace · Scoped Access Enforced
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Assigned Class Overview
          </h1>
          <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-600 dark:text-slate-400">
            {data.assignedClasses.map((c) => (
              <span key={c.id} className="font-mono">
                Batch {c.batchName} · Sem {c.semesterNumber} · Sec {c.sectionName} ({c.academicYear})
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/imports"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Upload Student Excel
          </Link>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile(
                '/imports/templates/students?format=xlsx',
                'studsrm-student-import-template.xlsx'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Template
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricTile label="Assigned Students" value={data.metrics.totalStudents} />
        <MetricTile label="Active Accounts" value={data.metrics.activeAccounts} />
        <MetricTile label="Pending Verifications" value={data.metrics.pendingVerifications} />
        <MetricTile label="Recent Imports" value={data.metrics.recentImportsCount} />
        <MetricTile label="Import Row Errors" value={data.metrics.importErrorsCount} />
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Link
          to="/students?action=add"
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors flex items-center gap-3"
        >
          <UserPlus className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Add Student</p>
            <p className="text-xs text-slate-500">Provision individual record</p>
          </div>
        </Link>
        <Link
          to="/students"
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors flex items-center gap-3"
        >
          <Users className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Student Directory</p>
            <p className="text-xs text-slate-500">Search &amp; edit assigned classes</p>
          </div>
        </Link>
        <Link
          to="/custom-fields"
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors flex items-center gap-3"
        >
          <SlidersHorizontal className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Custom Fields</p>
            <p className="text-xs text-slate-500">Manage dynamic student attributes</p>
          </div>
        </Link>
        <Link
          to="/imports?tab=history"
          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors flex items-center gap-3"
        >
          <FileSpreadsheet className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Import History</p>
            <p className="text-xs text-slate-500">Audit uploads &amp; error reports</p>
          </div>
        </Link>
      </div>

      {/* Two-Column Recent Activity */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recently Updated Student Profiles
            </h2>
            <Link to="/students" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
              Open directory
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentlyUpdatedStudents.map((st) => (
              <Link
                key={st.id}
                to={`/students/${st.id}`}
                className="px-6 py-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {st.fullName}
                  </p>
                  <p className="text-xs font-mono text-slate-500 mt-0.5">
                    {st.registerNumber} · {st.batchName} / Sec {st.sectionName}
                  </p>
                </div>
                <StatusText status={st.accountStatus} />
              </Link>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Excel &amp; CSV Imports
            </h2>
            <Link to="/imports" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
              New import
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentImports.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                No spreadsheets imported yet. Download the official template and upload your class
                roster to begin.
              </div>
            ) : (
              data.recentImports.map((imp) => (
                <div key={imp.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {imp.fileName}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                      {imp.totalRows} rows · {imp.newCount} new · {imp.invalidCount} errors
                    </p>
                  </div>
                  <StatusText status={imp.status} />
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. HOD DASHBOARD
// ---------------------------------------------------------------------------

export function HodDashboard() {
  const queryClient = useQueryClient();
  const [decisionNote, setDecisionNote] = useState<string>('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', 'hod'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          totalStudents: number;
          totalFaculty: number;
          mentorAssignmentsCount: number;
          activeAccounts: number;
          pendingVerifications: number;
          pendingApprovals: number;
        };
        batchDistribution: Array<{ batchName: string; count: number }>;
        sectionDistribution: Array<{ label: string; count: number }>;
        mentorAssignments: Array<{
          id: string;
          mentorName: string;
          batchName: string;
          sectionName: string;
          semesterNumber: number;
          academicYear: string;
        }>;
        dataQualityWarnings: Array<{
          severity: 'warning' | 'info';
          title: string;
          detail: string;
          count: number;
        }>;
        pendingApprovals: Array<{
          id: string;
          requestType: string;
          entityType: string;
          entityId: string;
          reason: string;
          requesterEmail: string;
          payloadJson: Record<string, unknown>;
          createdAt: string;
        }>;
        recentImports: Array<{
          id: string;
          fileName: string;
          status: string;
          newCount: number;
          invalidCount: number;
          uploaderEmail: string;
          createdAt: string;
        }>;
      }>('/dashboard/hod'),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'REJECTED' }) =>
      apiFetch(`/change-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewNotes: decisionNote }),
      }),
    onSuccess: () => {
      setDecisionNote('');
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'hod'] });
    },
  });

  if (isLoading) return <DashboardSkeleton />;
  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
        Failed to load HOD department overview.
      </div>
    );
  }

  const maxSecCount = Math.max(1, ...data.sectionDistribution.map((s) => s.count));

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Head of Department · Computer Science and Engineering
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Department Governance &amp; Data Quality
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/analytics"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Analytics Hub
          </Link>
          <Link
            to="/smart-query"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            AI Smart Query
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <MetricTile label="Total CSE Students" value={data.metrics.totalStudents} />
        <MetricTile label="Active Accounts" value={data.metrics.activeAccounts} />
        <MetricTile label="Pending Verification" value={data.metrics.pendingVerifications} />
        <MetricTile label="Faculty Members" value={data.metrics.totalFaculty} />
        <MetricTile label="Mentor Allocations" value={data.metrics.mentorAssignmentsCount} />
        <MetricTile label="Pending Approvals" value={data.metrics.pendingApprovals} />
      </div>

      {/* Distribution + Data Quality Warnings */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Section-Wise Student Distribution
          </h2>
          <div className="mt-5 space-y-4">
            {data.sectionDistribution.map((row) => (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{row.label}</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                    {row.count} students
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500"
                    style={{ width: `${Math.round((row.count / maxSecCount) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Data Quality Warnings
            </h2>
          </div>
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {data.dataQualityWarnings.length === 0 ? (
              <p className="text-sm text-emerald-700 dark:text-emerald-400 py-3">
                All student records pass departmental data completeness checks.
              </p>
            ) : (
              data.dataQualityWarnings.map((w) => (
                <div key={w.title} className="py-3.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{w.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{w.detail}</p>
                  </div>
                  <span className="font-mono tabular-nums text-sm font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                    {w.count}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Privileged Change Requests Approval Queue */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Privileged Administrative Approvals
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Protected identity changes submitted by Mentors require HOD or Admin review.
        </p>

        {data.pendingApprovals.length === 0 ? (
          <p className="text-sm text-slate-500 mt-4">No pending change requests.</p>
        ) : (
          <div className="mt-4 space-y-4">
            {data.pendingApprovals.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {req.requestType.replace(/_/g, ' ')} · Requested by{' '}
                    <span className="font-mono text-xs">{req.requesterEmail}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{req.reason}</p>
                  <p className="text-xs font-mono text-slate-500">
                    Payload: {JSON.stringify(req.payloadJson)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate({ id: req.id, status: 'APPROVED' })}
                    className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate({ id: req.id, status: 'REJECTED' })}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-rose-700 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. ADMIN DASHBOARD
// ---------------------------------------------------------------------------

export function AdminDashboard() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', 'admin'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          totalStudents: number;
          totalFaculty: number;
          totalMentors: number;
          totalActiveAccounts: number;
          pendingVerificationAccounts: number;
          totalBatches: number;
          totalSections: number;
          totalDepartments: number;
          activeCustomFields: number;
        };
        recentImports: Array<{
          id: string;
          fileName: string;
          status: string;
          totalRows: number;
          newCount: number;
          invalidCount: number;
          uploaderEmail: string;
          createdAt: string;
        }>;
        recentActivity: AuditLogItem[];
      }>('/dashboard/admin'),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
        Failed to load platform administration dashboard.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Platform Administration · Full Departmental Governance
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            StudSRM Control Center
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/insights"
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Data Quality &amp; Health
          </Link>
          <Link
            to="/administration"
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Academic Structure
          </Link>
          <Link
            to="/smart-query"
            className="px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap"
          >
            AI Smart Query
          </Link>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricTile
          label="Total Students"
          value={data.metrics.totalStudents}
          subtext={`${data.metrics.totalBatches} batches · ${data.metrics.totalSections} sections`}
        />
        <MetricTile
          label="Faculty & Mentors"
          value={`${data.metrics.totalFaculty} / ${data.metrics.totalMentors}`}
          subtext="Total faculty / active mentors"
        />
        <MetricTile
          label="Active Accounts"
          value={data.metrics.totalActiveAccounts}
          subtext={`${data.metrics.pendingVerificationAccounts} awaiting verification`}
        />
        <MetricTile
          label="Active Custom Fields"
          value={data.metrics.activeCustomFields}
          subtext={`${data.metrics.totalDepartments} department(s)`}
        />
      </div>

      {/* Recent Activity & Imports */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Administrative Activity
            </h2>
            <Link to="/audit-logs" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
              Full audit log
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentActivity.map((log) => (
              <div key={log.id} className="px-6 py-3.5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {log.action.replace(/_/g, ' ')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    <span className="font-mono">{log.actorEmail}</span> ({log.actorRole}) ·{' '}
                    {log.entityType}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Data Imports
            </h2>
            <Link to="/imports?tab=history" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
              History
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentImports.length === 0 ? (
              <p className="p-6 text-sm text-slate-500 dark:text-slate-400">
                No import jobs executed yet.
              </p>
            ) : (
              data.recentImports.map((imp) => (
                <div key={imp.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {imp.fileName}
                    </p>
                    <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                      {imp.uploaderEmail} · {imp.newCount} created
                    </p>
                  </div>
                  <StatusText status={imp.status} />
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
