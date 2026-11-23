import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Save, ShieldAlert } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, downloadAuthenticatedFile } from '../../services/api';
import { StatusText } from '../../components/StatusText';

export function MentorAttendancePage() {
  const [filterMode, setFilterMode] = useState<'ALL' | 'SHORTAGE'>('ALL');
  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'mentor', 'overview'],
    queryFn: () =>
      apiFetch<{
        policy: { minimumAttendancePercentage: number; warningThresholdPercentage: number };
        metrics: {
          assignedStudentsCount: number;
          averageAttendancePercentage: number;
          shortageCount: number;
          warningCount: number;
        };
        students: Array<{
          id: string;
          registerNumber: string;
          fullName: string;
          batchName: string;
          sectionName: string;
          overall: {
            applicableTotal: number;
            attendedEffective: number;
            percentage: number;
            category: string;
            classesNeededForTarget: number | null;
          };
        }>;
      }>('/attendance/mentor/overview'),
  });

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading mentee attendance analytics...</div>;

  const list =
    filterMode === 'SHORTAGE'
      ? (data?.students ?? []).filter((s) => s.overall.category !== 'SAFE')
      : data?.students ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Phase 2 · Mentor Attendance Oversight
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
            Mentored Class Attendance &amp; Shortage Tracker
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'ALL' ? 'SHORTAGE' : 'ALL')}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            {filterMode === 'ALL' ? 'Show Shortage Only' : 'Show All Mentees'}
          </button>
          <button
            type="button"
            onClick={() => void downloadAuthenticatedFile('/attendance/reports/export?format=csv', 'mentor-attendance.csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Assigned Mentees</p>
          <p className="font-mono tabular-nums text-3xl font-semibold mt-2">{data?.metrics.assignedStudentsCount ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Average Attendance</p>
          <p className="font-mono tabular-nums text-3xl font-semibold mt-2">{data?.metrics.averageAttendancePercentage ?? 0}%</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Below {data?.policy.minimumAttendancePercentage ?? 75}%</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-rose-700 dark:text-rose-400 mt-2">{data?.metrics.shortageCount ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Warning Zone</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-amber-700 dark:text-amber-400 mt-2">{data?.metrics.warningCount ?? 0}</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold">Register No.</th>
                <th className="py-3 px-4 font-semibold">Student</th>
                <th className="py-3 px-4 font-semibold">Section</th>
                <th className="py-3 px-4 font-semibold text-right">Attended</th>
                <th className="py-3 px-4 font-semibold text-right">Attendance %</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Classes Needed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((st) => (
                <tr key={st.id}>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-white">{st.registerNumber}</td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{st.fullName}</td>
                  <td className="py-3 px-4 text-slate-500">{st.batchName} · Sec {st.sectionName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{st.overall.attendedEffective}/{st.overall.applicableTotal}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">{st.overall.percentage.toFixed(1)}%</td>
                  <td className="py-3 px-4"><StatusText status={st.overall.category} /></td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{st.overall.classesNeededForTarget ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function HodAttendancePage() {
  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'hod', 'overview'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          departmentAveragePercentage: number;
          totalSessions: number;
          activeSessions: number;
          evaluatedStudents: number;
          shortageStudentsCount: number;
        };
        sectionBreakdown: Array<{ label: string; averagePercentage: number; studentCount: number; shortageCount: number }>;
        facultyStats: Array<{ facultyName: string; totalSessions: number; closedSessions: number; activeSessions: number }>;
        shortageStudents: Array<{
          studentId: string;
          registerNumber: string;
          fullName: string;
          batchName: string;
          sectionName: string;
          percentage: number;
        }>;
      }>('/attendance/hod/overview'),
  });

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading department attendance analytics...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Phase 2 · HOD Department Analytics
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
            CSE Department Attendance Governance
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void downloadAuthenticatedFile('/attendance/reports/export?format=xlsx', 'cse-department-attendance.xlsx')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold"
        >
          <Download className="w-3.5 h-3.5" />
          Export Department Report
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Department Average</p>
          <p className="font-mono tabular-nums text-3xl font-semibold mt-2">{data?.metrics.departmentAveragePercentage ?? 0}%</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Total Sessions</p>
          <p className="font-mono tabular-nums text-3xl font-semibold mt-2">{data?.metrics.totalSessions ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Active Sessions</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-emerald-700 dark:text-emerald-400 mt-2">{data?.metrics.activeSessions ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Shortage Students</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-rose-700 dark:text-rose-400 mt-2">{data?.metrics.shortageStudentsCount ?? 0}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Section-Wise Average %</h2>
          <div className="h-60 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.sectionBreakdown ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="averagePercentage" name="Average %" fill="#4338ca" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Faculty Session Activity</h2>
          <table className="w-full text-left text-xs mt-4">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 font-semibold">Faculty</th>
                <th className="py-2 text-right font-semibold">Total</th>
                <th className="py-2 text-right font-semibold">Closed</th>
                <th className="py-2 text-right font-semibold">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.facultyStats ?? []).map((f) => (
                <tr key={f.facultyName}>
                  <td className="py-2.5 font-medium text-slate-900 dark:text-white">{f.facultyName}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{f.totalSessions}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{f.closedSessions}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{f.activeSessions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

export function AdminAttendanceGovernancePage() {
  const queryClient = useQueryClient();
  const { data: overview } = useQuery({
    queryKey: ['attendance', 'admin', 'overview'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          totalSessions: number;
          activeSessions: number;
          totalRecords: number;
          successfulScans: number;
          failedScans: number;
        };
        recentAudits: Array<{
          id: string;
          action: string;
          previousStatus: string | null;
          newStatus: string;
          reason: string;
          performedByEmail: string;
          performedAt: string;
        }>;
      }>('/attendance/admin/overview'),
  });

  const { data: policiesData } = useQuery({
    queryKey: ['attendance', 'admin', 'policies'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          departmentId: string;
          departmentCode: string;
          minimumAttendancePercentage: number;
          warningThresholdPercentage: number;
          qrRotationSeconds: number;
          qrTokenValiditySeconds: number;
          defaultAttendanceWindowMinutes: number;
          lateAttendanceEnabled: boolean;
          lateThresholdMinutes: number;
          odAttendancePolicy: string;
        }>;
      }>('/attendance/admin/policies'),
  });

  const pol = policiesData?.items?.[0];
  const [minPct, setMinPct] = useState<number | null>(null);
  const [rotSec, setRotSec] = useState<number | null>(null);
  const [valSec, setValSec] = useState<number | null>(null);
  const [savedMsg, setSavedMsg] = useState('');

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/attendance/admin/policies', {
        method: 'PUT',
        body: JSON.stringify({
          departmentId: pol!.departmentId,
          minimumAttendancePercentage: minPct ?? pol!.minimumAttendancePercentage,
          warningThresholdPercentage: pol!.warningThresholdPercentage,
          qrRotationSeconds: rotSec ?? pol!.qrRotationSeconds,
          qrTokenValiditySeconds: valSec ?? pol!.qrTokenValiditySeconds,
          defaultAttendanceWindowMinutes: pol!.defaultAttendanceWindowMinutes,
          lateAttendanceEnabled: pol!.lateAttendanceEnabled,
          lateThresholdMinutes: pol!.lateThresholdMinutes,
          odAttendancePolicy: pol!.odAttendancePolicy,
        }),
      }),
    onSuccess: () => {
      setSavedMsg('Attendance policy updated and audited.');
      queryClient.invalidateQueries({ queryKey: ['attendance', 'admin', 'policies'] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Phase 2 · Admin Attendance Governance
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
          QR Policies, Security &amp; Attendance Audit Trail
        </h1>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Total Sessions</p>
          <p className="font-mono tabular-nums text-3xl font-semibold mt-2">{overview?.metrics.totalSessions ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Attendance Records</p>
          <p className="font-mono tabular-nums text-3xl font-semibold mt-2">{overview?.metrics.totalRecords ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Valid QR Scans</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-emerald-700 dark:text-emerald-400 mt-2">{overview?.metrics.successfulScans ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Rejected Scans</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-rose-700 dark:text-rose-400 mt-2">{overview?.metrics.failedScans ?? 0}</p>
        </div>
      </div>

      {pol && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Department Attendance Policy ({pol.departmentCode})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Min Attendance %</label>
              <input
                type="number"
                value={minPct ?? pol.minimumAttendancePercentage}
                onChange={(e) => setMinPct(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">QR Rotation Interval (sec)</label>
              <input
                type="number"
                value={rotSec ?? pol.qrRotationSeconds}
                onChange={(e) => setRotSec(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">QR Token Validity (sec)</label>
              <input
                type="number"
                value={valSec ?? pol.qrTokenValiditySeconds}
                onChange={(e) => setValSec(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => saveMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
            >
              <Save className="w-3.5 h-3.5" />
              Save Policy
            </button>
            {savedMsg && <span className="text-xs text-emerald-700 dark:text-emerald-400">{savedMsg}</span>}
          </div>
        </section>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <ShieldAlert className="w-4 h-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Immutable Attendance Audit Trail (Manual Overrides &amp; OD Reconciliations)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-semibold">Action</th>
                <th className="py-2 px-3 font-semibold">Transition</th>
                <th className="py-2 px-3 font-semibold">Reason</th>
                <th className="py-2 pl-3 font-semibold">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(overview?.recentAudits ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900 dark:text-white">{a.action}</td>
                  <td className="py-2.5 px-3 font-mono">
                    {a.previousStatus || 'NONE'} → {a.newStatus}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 max-w-md">{a.reason}</td>
                  <td className="py-2.5 pl-3 font-mono text-slate-500">{a.performedByEmail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
