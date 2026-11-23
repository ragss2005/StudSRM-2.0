import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Download,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Square,
  Users,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile, getAccessToken } from '../../services/api';
import { StatusText } from '../../components/StatusText';

interface FacultyAssignment {
  id: string;
  batchName: string;
  sectionName: string;
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  academicYear: string;
}

interface SessionSummary {
  id: string;
  subjectCode: string;
  subjectName: string;
  batchName: string;
  sectionName: string;
  sessionDate: string;
  startTime: string;
  status: string;
  counts: {
    totalEnrolled: number;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    odCount: number;
    unmarkedCount: number;
    percentage: number;
  };
}

function FacultyAttSubNav({ active }: { active: 'overview' | 'create' | 'history' }) {
  const tabs = [
    { key: 'overview', label: 'Attendance Console', to: '/faculty/attendance' },
    { key: 'create', label: 'New QR Session', to: '/faculty/attendance/create-session' },
    { key: 'history', label: 'Session History & Reports', to: '/faculty/attendance/history' },
  ] as const;

  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800 pb-3">
      {tabs.map((t) => (
        <Link
          key={t.key}
          to={t.to}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            active === t.key
              ? 'bg-indigo-700 text-white dark:bg-indigo-600'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

export function FacultyAttendanceOverviewPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'faculty', 'overview'],
    queryFn: () =>
      apiFetch<{
        metrics: {
          assignedClassesCount: number;
          todaysSessionsCount: number;
          activeSessionsCount: number;
          completedSessionsCount: number;
          totalAttendanceRecorded: number;
          shortageCount: number;
        };
        activeSessions: SessionSummary[];
        recentSessions: SessionSummary[];
        shortageStudents: Array<{
          studentId: string;
          registerNumber: string;
          fullName: string;
          sectionName: string;
          percentage: number;
          attended: number;
          conducted: number;
        }>;
      }>('/attendance/faculty/overview'),
  });

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading faculty attendance workspace...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Phase 2 · Faculty Dynamic QR Console
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
            Attendance Sessions &amp; Roster Monitoring
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void downloadAuthenticatedFile('/attendance/reports/export?format=xlsx', 'studsrm-attendance-report.xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Export XLSX
          </button>
          <Link
            to="/faculty/attendance/create-session"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create QR Session
          </Link>
        </div>
      </div>

      <FacultyAttSubNav active="overview" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Assigned Subjects</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {data?.metrics.assignedClassesCount ?? 0}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active QR Sessions</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-emerald-700 dark:text-emerald-400 mt-2">
            {data?.metrics.activeSessionsCount ?? 0}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Completed Sessions</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {data?.metrics.completedSessionsCount ?? 0}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Students in Shortage</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-rose-700 dark:text-rose-400 mt-2">
            {data?.metrics.shortageCount ?? 0}
          </p>
        </div>
      </div>

      {/* Recent Sessions */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Class Sessions
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any session to project live rotating QR or audit roster
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-semibold">Date &amp; Time</th>
                <th className="py-3 px-4 font-semibold">Subject</th>
                <th className="py-3 px-4 font-semibold">Class</th>
                <th className="py-3 px-4 font-semibold text-right">Present / Total</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Console</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.recentSessions ?? []).map((sess) => (
                <tr key={sess.id}>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-slate-900 dark:text-white">
                    {sess.sessionDate} · {sess.startTime}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">{sess.subjectCode}</span>{' '}
                    <span className="text-slate-500 dark:text-slate-400">{sess.subjectName}</span>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">
                    {sess.batchName} · Sec {sess.sectionName}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold">
                    {sess.counts.presentCount + sess.counts.lateCount + sess.counts.odCount}/{sess.counts.totalEnrolled} ({sess.counts.percentage}%)
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusText status={sess.status} />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <Link
                      to={`/faculty/attendance/session/${sess.id}`}
                      className="text-indigo-700 dark:text-indigo-400 font-semibold hover:underline"
                    >
                      Open Console
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function FacultyCreateSessionPage() {
  const navigate = useNavigate();
  const { data: assignData } = useQuery({
    queryKey: ['attendance', 'assignments'],
    queryFn: () => apiFetch<{ items: FacultyAssignment[] }>('/attendance/assignments'),
  });

  const assignments = assignData?.items ?? [];
  const [facultyAssignmentId, setFacultyAssignmentId] = useState('');
  const [sessionDate, setSessionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('09:00');
  const [expectedDurationMinutes, setExpectedDurationMinutes] = useState(50);
  const [attendanceWindowMinutes, setAttendanceWindowMinutes] = useState(5);
  const [description, setDescription] = useState('');
  const [startImmediately, setStartImmediately] = useState(true);

  useEffect(() => {
    if (!facultyAssignmentId && assignments.length > 0) {
      setFacultyAssignmentId(assignments[0].id);
    }
  }, [assignments, facultyAssignmentId]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ session: { id: string } }>('/attendance/sessions', {
        method: 'POST',
        body: JSON.stringify({
          facultyAssignmentId,
          sessionDate,
          startTime,
          expectedDurationMinutes,
          attendanceWindowMinutes,
          description: description || undefined,
          startImmediately,
        }),
      }),
    onSuccess: (res) => {
      navigate(`/faculty/attendance/session/${res.session.id}`);
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Create Dynamic QR Attendance Session
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Snapshots currently enrolled section students and starts a server-signed rotating QR stream.
        </p>
      </div>
      <FacultyAttSubNav active="create" />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          createMutation.mutate();
        }}
        className="max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Assigned Subject &amp; Section
          </label>
          <select
            value={facultyAssignmentId}
            onChange={(e) => setFacultyAssignmentId(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm"
          >
            {assignments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.subjectCode} — {a.subjectName} ({a.batchName} · Sec {a.sectionName} · Sem {a.semesterNumber})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Session Date
            </label>
            <input
              type="date"
              value={sessionDate}
              onChange={(e) => setSessionDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Start Time
            </label>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Duration (minutes)
            </label>
            <input
              type="number"
              min={15}
              max={240}
              value={expectedDurationMinutes}
              onChange={(e) => setExpectedDurationMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              On-Time QR Window (minutes)
            </label>
            <input
              type="number"
              min={1}
              max={120}
              value={attendanceWindowMinutes}
              onChange={(e) => setAttendanceWindowMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Topic / Lecture Notes (Optional)
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., Unit 3 — Balanced Trees & Red-Black Rotations"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>

        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={startImmediately}
            onChange={(e) => setStartImmediately(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600"
          />
          Start session immediately and begin rotating dynamic QR code
        </label>

        {createMutation.error && (
          <p className="text-xs text-rose-600">{(createMutation.error as Error).message}</p>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={!facultyAssignmentId || createMutation.isPending}
            className="px-4 py-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {createMutation.isPending ? 'Creating Session...' : 'Create & Launch Session'}
          </button>
          <Link
            to="/faculty/attendance"
            className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

export function FacultyLiveSessionPage() {
  const { id: sessionId } = useParams();
  const queryClient = useQueryClient();

  const [qrState, setQrState] = useState<{
    tokenId: string;
    qrPayload: string;
    qrDataUrl: string;
    expiresAt: string;
    rotationSeconds: number;
    validitySeconds: number;
  } | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [copied, setCopied] = useState(false);
  const [overrideTarget, setOverrideTarget] = useState<{ studentId: string; fullName: string } | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<'PRESENT' | 'ABSENT' | 'LATE' | 'OD' | 'EXCUSED'>('PRESENT');
  const [overrideReason, setOverrideReason] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'session', sessionId],
    queryFn: () =>
      apiFetch<{
        session: {
          id: string;
          subjectCode: string;
          subjectName: string;
          batchName: string;
          sectionName: string;
          sessionDate: string;
          startTime: string;
          status: string;
          facultyName: string;
        };
        policy: { qrRotationSeconds: number; qrTokenValiditySeconds: number };
        counts: {
          totalEnrolled: number;
          presentCount: number;
          lateCount: number;
          absentCount: number;
          odCount: number;
          unmarkedCount: number;
          percentage: number;
        };
        roster: Array<{
          studentId: string;
          registerNumber: string;
          fullName: string;
          status: string;
          attendanceSource: string | null;
          markedAt: string | null;
        }>;
        permissions: { canManage: boolean; canCorrect: boolean };
      }>(`/attendance/sessions/${sessionId}`),
    refetchInterval: 5000,
    enabled: Boolean(sessionId),
  });

  const refreshQr = async () => {
    if (!sessionId) return;
    try {
      const qr = await apiFetch<{
        tokenId: string;
        qrPayload: string;
        qrDataUrl: string;
        expiresAt: string;
        rotationSeconds: number;
        validitySeconds: number;
      }>(`/attendance/sessions/${sessionId}/qr-token`, { method: 'POST' });
      setQrState(qr);
    } catch {
      // session may have closed
    }
  };

  // Auto-rotate QR while session is ACTIVE
  useEffect(() => {
    if (!sessionId || data?.session.status !== 'ACTIVE' || !data.permissions.canManage) return;
    void refreshQr();
    const rotMs = (data.policy.qrRotationSeconds || 20) * 1000;
    const interval = setInterval(() => {
      void refreshQr();
    }, rotMs);
    return () => clearInterval(interval);
  }, [sessionId, data?.session.status, data?.permissions.canManage, data?.policy.qrRotationSeconds]);

  // Live 1s countdown synced to server expiresAt
  useEffect(() => {
    if (!qrState) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((Date.parse(qrState.expiresAt) - Date.now()) / 1000));
      setCountdown(rem);
    };
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [qrState]);

  // Authenticated SSE stream via fetch ReadableStream (never puts JWT in URL)
  useEffect(() => {
    if (!sessionId || data?.session.status !== 'ACTIVE') return;
    const ctrl = new AbortController();
    const token = getAccessToken();

    (async () => {
      try {
        const res = await fetch(`/api/v1/attendance/sessions/${sessionId}/stream`, {
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'X-Requested-With': 'StudSRM',
          },
          credentials: 'include',
          signal: ctrl.signal,
        });
        if (!res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (chunk.includes('ATTENDANCE_MARKED') || chunk.includes('SESSION_CLOSED')) {
            queryClient.invalidateQueries({ queryKey: ['attendance', 'session', sessionId] });
          }
        }
      } catch {
        // fallback polling handles updates
      }
    })();

    return () => ctrl.abort();
  }, [sessionId, data?.session.status, queryClient]);

  const startMutation = useMutation({
    mutationFn: () => apiFetch(`/attendance/sessions/${sessionId}/start`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['attendance', 'session', sessionId] }),
  });

  const closeMutation = useMutation({
    mutationFn: () => apiFetch(`/attendance/sessions/${sessionId}/close`, { method: 'POST' }),
    onSuccess: () => {
      setQrState(null);
      queryClient.invalidateQueries({ queryKey: ['attendance', 'session', sessionId] });
    },
  });

  const manualMutation = useMutation({
    mutationFn: (payload: { studentId: string; status: string; reason: string }) =>
      apiFetch('/attendance/records/manual', {
        method: 'POST',
        body: JSON.stringify({ sessionId, ...payload }),
      }),
    onSuccess: () => {
      setOverrideTarget(null);
      setOverrideReason('');
      queryClient.invalidateQueries({ queryKey: ['attendance', 'session', sessionId] });
    },
  });

  if (isLoading || !data) {
    return <div className="p-8 text-sm text-slate-500">Loading live session console...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-900 dark:text-white">
              {data.session.subjectCode}
            </span>
            <span>·</span>
            <span>{data.session.batchName} / Sec {data.session.sectionName}</span>
            <span>·</span>
            <StatusText status={data.session.status} />
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {data.session.subjectName}
          </h1>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1">
            {data.session.sessionDate} · {data.session.startTime} · Faculty: {data.session.facultyName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data.permissions.canManage && data.session.status === 'SCHEDULED' && (
            <button
              type="button"
              onClick={() => startMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
            >
              <Play className="w-3.5 h-3.5" />
              Start Session &amp; QR
            </button>
          )}
          {data.permissions.canManage && data.session.status === 'ACTIVE' && (
            <button
              type="button"
              onClick={() => closeMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold"
            >
              <Square className="w-3.5 h-3.5" />
              Close Session &amp; Finalize Absentees
            </button>
          )}
          <Link
            to="/faculty/attendance"
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            Back to Sessions
          </Link>
        </div>
      </div>

      {/* Live QR Projection + Counts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col items-center justify-center text-center">
          {data.session.status === 'ACTIVE' && qrState ? (
            <>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <img
                  src={qrState.qrDataUrl}
                  alt="Dynamic rotating attendance QR code"
                  className="w-56 h-56"
                />
              </div>
              <div className="w-full mt-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Token validity</span>
                  <span className="font-mono tabular-nums font-semibold text-indigo-700 dark:text-indigo-400">
                    {countdown}s remaining
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((countdown / (qrState.validitySeconds || 25)) * 100))}%`,
                    }}
                  />
                </div>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  ID: {qrState.tokenId} · Rotates every {qrState.rotationSeconds}s
                </p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => void refreshQr()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Rotate Now
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(qrState.qrPayload);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                  >
                    {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied Token' : 'Copy Token'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-10 space-y-2">
              <QrCode className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Session is {data.session.status}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dynamic QR tokens are only issued while the session is ACTIVE.
              </p>
            </div>
          )}
        </section>

        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Enrolled</p>
              <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-white mt-1">
                {data.counts.totalEnrolled}
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Present + Late</p>
              <p className="font-mono tabular-nums text-xl font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                {data.counts.presentCount + data.counts.lateCount}
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Absent / Unmarked</p>
              <p className="font-mono tabular-nums text-xl font-semibold text-rose-700 dark:text-rose-400 mt-1">
                {data.counts.absentCount + data.counts.unmarkedCount}
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Session %</p>
              <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-white mt-1">
                {data.counts.percentage}%
              </p>
            </div>
          </div>

          {/* Roster */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600" />
                Enrolled Student Roster
              </h2>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Register No.</th>
                    <th className="py-2.5 px-3 font-semibold">Student Name</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Source</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Override</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.roster.map((row) => (
                    <tr key={row.studentId}>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {row.registerNumber}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{row.fullName}</td>
                      <td className="py-2.5 px-3"><StatusText status={row.status} /></td>
                      <td className="py-2.5 px-3"><StatusText status={row.attendanceSource || 'UNMARKED'} /></td>
                      <td className="py-2.5 px-3 text-right">
                        {data.permissions.canCorrect && (
                          <button
                            type="button"
                            onClick={() =>
                              setOverrideTarget({ studentId: row.studentId, fullName: row.fullName })
                            }
                            className="text-indigo-700 dark:text-indigo-400 font-semibold hover:underline"
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {overrideTarget && (
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-3">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Audited Manual Override — {overrideTarget.fullName}
              </p>
              <div className="flex flex-wrap gap-3">
                <select
                  value={overrideStatus}
                  onChange={(e) => setOverrideStatus(e.target.value as typeof overrideStatus)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                >
                  <option value="PRESENT">PRESENT</option>
                  <option value="LATE">LATE</option>
                  <option value="ABSENT">ABSENT</option>
                  <option value="OD">OD</option>
                  <option value="EXCUSED">EXCUSED</option>
                </select>
                <input
                  type="text"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Mandatory audit reason (min 5 chars)..."
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={overrideReason.trim().length < 5 || manualMutation.isPending}
                  onClick={() =>
                    manualMutation.mutate({
                      studentId: overrideTarget.studentId,
                      status: overrideStatus,
                      reason: overrideReason.trim(),
                    })
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  Save Audit Override
                </button>
                <button
                  type="button"
                  onClick={() => setOverrideTarget(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
