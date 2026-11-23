import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardList,
  QrCode,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Html5Qrcode } from 'html5-qrcode';
import { apiFetch } from '../../services/api';
import { StatusText } from '../../components/StatusText';

interface SubjectAtt {
  subjectCode: string;
  subjectName: string;
  facultyName: string;
  applicableTotal: number;
  attendedEffective: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  odCount: number;
  excusedCount: number;
  percentage: number;
  category: 'SAFE' | 'WARNING' | 'SHORTAGE';
  classesNeededForTarget: number | null;
}

interface HistoryRow {
  sessionId: string;
  recordId: string | null;
  sessionDate: string;
  startTime: string;
  subjectCode: string;
  subjectName: string;
  facultyName: string;
  status: string;
  attendanceSource: string;
  markedAt: string | null;
}

interface StudentAttSummaryResponse {
  student: { id: string; registerNumber: string; fullName: string };
  policy: {
    minimumAttendancePercentage: number;
    warningThresholdPercentage: number;
    studentCorrectionRequestEnabled: boolean;
  };
  overall: {
    applicableTotal: number;
    attendedEffective: number;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    odCount: number;
    percentage: number;
    category: 'SAFE' | 'WARNING' | 'SHORTAGE';
    classesNeededForTarget: number | null;
  };
  subjects: SubjectAtt[];
  monthlyTrend: Array<{ month: string; conducted: number; attended: number; percentage: number }>;
  recentActivity: HistoryRow[];
}

function SubNav({ active }: { active: 'overview' | 'scan' | 'subjects' | 'history' | 'shortage' }) {
  const tabs = [
    { key: 'overview', label: 'Overview', to: '/student/attendance' },
    { key: 'scan', label: 'Scan QR', to: '/student/attendance/scan' },
    { key: 'subjects', label: 'Subjects', to: '/student/attendance/subjects' },
    { key: 'history', label: 'History', to: '/student/attendance/history' },
    { key: 'shortage', label: 'Shortage Alerts', to: '/student/attendance/shortage' },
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

export function StudentAttendanceDashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['attendance', 'student', 'summary'],
    queryFn: () => apiFetch<StudentAttSummaryResponse>('/attendance/my-summary'),
  });

  if (isLoading) {
    return <div className="p-8 text-sm text-slate-500">Loading attendance analytics...</div>;
  }
  if (error || !data) {
    return (
      <div className="p-6 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-800 dark:text-rose-200">
        Unable to load your attendance summary.
      </div>
    );
  }

  const shortageSubjects = data.subjects.filter((s) => s.category === 'SHORTAGE');
  const warningSubjects = data.subjects.filter((s) => s.category === 'WARNING');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Phase 2 · Dynamic QR Attendance
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
            My Attendance Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Minimum institutional threshold: {data.policy.minimumAttendancePercentage}% · Warning threshold:{' '}
            {data.policy.warningThresholdPercentage}%
          </p>
        </div>
        <Link
          to="/student/attendance/scan"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
        >
          <QrCode className="w-4 h-4" />
          Scan Classroom QR
        </Link>
      </div>

      <SubNav active="overview" />

      {/* Metric Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Overall Attendance</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {data.overall.percentage.toFixed(1)}%
          </p>
          <div className="mt-1">
            <StatusText status={data.overall.category} />
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Attended / Conducted</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {data.overall.attendedEffective}/{data.overall.applicableTotal}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Present {data.overall.presentCount} · Late {data.overall.lateCount} · OD {data.overall.odCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Subjects Below {data.policy.minimumAttendancePercentage}%</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-rose-700 dark:text-rose-400 mt-2">
            {shortageSubjects.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {warningSubjects.length} subject(s) in warning zone
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Recovery Target</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white mt-2">
            {data.overall.classesNeededForTarget ?? 0}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {data.overall.classesNeededForTarget
              ? `Consecutive classes needed for ${data.policy.minimumAttendancePercentage}%`
              : 'Meeting overall attendance requirement'}
          </p>
        </div>
      </div>

      {/* Subject-wise Chart + Table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Subject-Wise Attendance Percentage
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Direct Phase 2 session records across enrolled subjects
          </p>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.subjects} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="subjectCode" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="percentage" name="Attendance %" fill="#4338ca" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Subject Breakdown
          </h2>
          <div className="overflow-x-auto mt-4">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Subject</th>
                  <th className="py-2 px-3 font-semibold text-right">Attended</th>
                  <th className="py-2 px-3 font-semibold text-right">%</th>
                  <th className="py-2 pl-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.subjects.map((sub) => (
                  <tr key={sub.subjectCode}>
                    <td className="py-3 pr-3">
                      <p className="font-mono font-semibold text-slate-900 dark:text-white">
                        {sub.subjectCode}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                        {sub.subjectName}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {sub.attendedEffective}/{sub.applicableTotal}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {sub.percentage.toFixed(1)}%
                    </td>
                    <td className="py-3 pl-3">
                      <StatusText status={sub.category} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

export function StudentQrScanPage() {
  const queryClient = useQueryClient();
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualPayload, setManualPayload] = useState('');
  const [scanResult, setScanResult] = useState<{
    ok: boolean;
    title: string;
    detail: string;
    status?: string;
  } | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const scanMutation = useMutation({
    mutationFn: (qrPayload: string) =>
      apiFetch<{
        message: string;
        status: string;
        session: { subjectCode: string; subjectName: string; sessionDate: string };
      }>('/attendance/scan', {
        method: 'POST',
        body: JSON.stringify({ qrPayload }),
      }),
    onSuccess: (res) => {
      setScanResult({
        ok: true,
        title: `Attendance Recorded (${res.status})`,
        detail: `${res.session.subjectCode} — ${res.session.subjectName} (${res.session.sessionDate})`,
        status: res.status,
      });
      setManualPayload('');
      queryClient.invalidateQueries({ queryKey: ['attendance', 'student'] });
    },
    onError: (err: Error) => {
      setScanResult({
        ok: false,
        title: 'Scan Rejected',
        detail: err.message,
      });
    },
  });

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // ignore stop errors on unmount
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    setScanResult(null);
    try {
      const qr = new Html5Qrcode('studsrm-qr-reader');
      scannerRef.current = qr;
      setCameraActive(true);
      await qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          void stopCamera();
          scanMutation.mutate(decodedText);
        },
        () => {
          // frame without QR
        }
      );
    } catch (e) {
      setCameraActive(false);
      setCameraError(
        e instanceof Error
          ? e.message
          : 'Camera permission unavailable. Use the signed QR payload input below.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Server-Validated HMAC Dynamic QR
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
          Scan Attendance QR Code
        </h1>
      </div>

      <SubNav active="scan" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Camera QR Scanner
            </h2>
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
              >
                <Camera className="w-4 h-4" />
                Start Camera
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Stop Camera
              </button>
            )}
          </div>

          <div
            id="studsrm-qr-reader"
            className="w-full min-h-[260px] rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center overflow-hidden"
          >
            {!cameraActive && (
              <div className="text-center p-6">
                <QrCode className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                  Point your device camera at the classroom screen’s rotating QR code.
                </p>
              </div>
            )}
          </div>

          {cameraError && (
            <p className="text-xs text-amber-700 dark:text-amber-400">{cameraError}</p>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Direct Signed Token Entry
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            For desktop testing or accessibility when no camera is attached, paste the active signed QR token string displayed on the faculty live session screen.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualPayload.trim()) scanMutation.mutate(manualPayload.trim());
            }}
            className="space-y-3"
          >
            <textarea
              rows={3}
              value={manualPayload}
              onChange={(e) => setManualPayload(e.target.value)}
              placeholder="Paste active rotating QR token payload..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!manualPayload.trim() || scanMutation.isPending}
              className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {scanMutation.isPending ? 'Verifying Signature...' : 'Submit Attendance Scan'}
            </button>
          </form>

          {scanResult && (
            <div
              className={`p-4 rounded-lg border text-xs ${
                scanResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {scanResult.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                {scanResult.title}
              </div>
              <p className="mt-1">{scanResult.detail}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function StudentSubjectsAttendancePage() {
  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'student', 'subjects'],
    queryFn: () =>
      apiFetch<{ policy: { minimumAttendancePercentage: number }; subjects: SubjectAtt[] }>(
        '/attendance/my-subjects'
      ),
  });

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading subject attendance...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Subject-Wise Attendance Breakdown
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Each subject is tracked independently against the {data?.policy.minimumAttendancePercentage ?? 75}% minimum requirement.
        </p>
      </div>
      <SubNav active="subjects" />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-semibold">Subject</th>
                <th className="py-3 px-4 font-semibold">Faculty</th>
                <th className="py-3 px-4 font-semibold text-right">Present</th>
                <th className="py-3 px-4 font-semibold text-right">Absent</th>
                <th className="py-3 px-4 font-semibold text-right">OD</th>
                <th className="py-3 px-4 font-semibold text-right">Percentage</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Classes Needed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.subjects ?? []).map((s) => (
                <tr key={s.subjectCode}>
                  <td className="py-3.5 px-4">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">{s.subjectCode}</span>
                    <p className="text-slate-500 dark:text-slate-400">{s.subjectName}</p>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">{s.facultyName}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">{s.presentCount + s.lateCount}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">{s.absentCount}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">{s.odCount}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {s.percentage.toFixed(1)}%
                  </td>
                  <td className="py-3.5 px-4"><StatusText status={s.category} /></td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {s.classesNeededForTarget ? `+${s.classesNeededForTarget}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function StudentAttendanceHistoryPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [corrSessionId, setCorrSessionId] = useState<string | null>(null);
  const [corrReason, setCorrReason] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'student', 'records', statusFilter],
    queryFn: () =>
      apiFetch<{ items: HistoryRow[] }>(
        `/attendance/my-records${statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ''}`
      ),
  });

  const reqMutation = useMutation({
    mutationFn: (payload: { sessionId: string; requestedStatus: string; reason: string }) =>
      apiFetch('/attendance/correction-requests', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setCorrSessionId(null);
      setCorrReason('');
      queryClient.invalidateQueries({ queryKey: ['attendance', 'student'] });
    },
  });

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Loading attendance log...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Session Attendance History
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Auditable record of QR scans, OD reconciliations, and faculty markings.
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="PRESENT">Present</option>
          <option value="ABSENT">Absent</option>
          <option value="LATE">Late</option>
          <option value="OD">On Duty (OD)</option>
        </select>
      </div>

      <SubNav active="history" />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-semibold">Date &amp; Time</th>
                <th className="py-3 px-4 font-semibold">Subject</th>
                <th className="py-3 px-4 font-semibold">Faculty</th>
                <th className="py-3 px-4 font-semibold">Source</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.items ?? []).map((row) => (
                <tr key={row.sessionId}>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-900 dark:text-white">
                    {row.sessionDate} · {row.startTime}
                  </td>
                  <td className="py-3 px-4">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">{row.subjectCode}</span>{' '}
                    <span className="text-slate-500 dark:text-slate-400">{row.subjectName}</span>
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{row.facultyName}</td>
                  <td className="py-3 px-4"><StatusText status={row.attendanceSource} /></td>
                  <td className="py-3 px-4"><StatusText status={row.status} /></td>
                  <td className="py-3 px-4 text-right">
                    {row.status === 'ABSENT' && (
                      <button
                        type="button"
                        onClick={() => setCorrSessionId(row.sessionId)}
                        className="text-indigo-700 dark:text-indigo-400 font-semibold hover:underline"
                      >
                        Request Correction
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {corrSessionId && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <ClipboardList className="w-4 h-4 text-indigo-600" />
            Submit Attendance Correction Request
          </div>
          <textarea
            rows={2}
            value={corrReason}
            onChange={(e) => setCorrReason(e.target.value)}
            placeholder="Explain why this ABSENT mark should be reviewed (min 8 characters)..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          />
          {reqMutation.error && (
            <p className="text-xs text-rose-600">{(reqMutation.error as Error).message}</p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={corrReason.trim().length < 8 || reqMutation.isPending}
              onClick={() =>
                reqMutation.mutate({
                  sessionId: corrSessionId,
                  requestedStatus: 'PRESENT',
                  reason: corrReason.trim(),
                })
              }
              className="px-3.5 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              Submit Request
            </button>
            <button
              type="button"
              onClick={() => setCorrSessionId(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function StudentShortageAlertsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['attendance', 'student', 'summary'],
    queryFn: () => apiFetch<StudentAttSummaryResponse>('/attendance/my-summary'),
  });

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Checking shortage status...</div>;

  const flagged = (data?.subjects ?? []).filter((s) => s.category !== 'SAFE');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Attendance Shortage &amp; OD Eligibility Alerts
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Subjects below {data?.policy.minimumAttendancePercentage ?? 75}% require recovery classes and trigger the OD Mentor Exception Route.
        </p>
      </div>
      <SubNav active="shortage" />

      {flagged.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mt-3">
            No Attendance Shortages Detected
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            All evaluated subjects meet or exceed the institutional attendance threshold.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {flagged.map((s) => (
            <div
              key={s.subjectCode}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                    {s.subjectCode}
                  </span>
                </div>
                <StatusText status={s.category} />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{s.subjectName}</p>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400">
                  {s.percentage.toFixed(1)}% ({s.attendedEffective}/{s.applicableTotal})
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Attend next {s.classesNeededForTarget ?? 1} class(es) to recover
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
