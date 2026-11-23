import crypto from 'crypto';

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'OD' | 'EXCUSED';
export type AttendanceSource = 'QR_SCAN' | 'MANUAL' | 'AUTHORIZED_IMPORT' | 'ADMIN_CORRECTION';
export type SessionStatus = 'SCHEDULED' | 'ACTIVE' | 'CLOSED' | 'CANCELLED' | 'EXPIRED';
export type OdAttendancePolicy = 'COUNT_AS_PRESENT' | 'EXCLUDE_FROM_DENOMINATOR' | 'COUNT_AS_ABSENT';
export type ExcusedAttendancePolicy = 'EXCLUDE_FROM_DENOMINATOR' | 'COUNT_AS_PRESENT';
export type ShortageCategory = 'SAFE' | 'WARNING' | 'SHORTAGE';

export interface QrTokenPayload {
  v: 2;
  sid: string; // sessionId
  tid: string; // tokenId
  n: string; // random nonce
  iat: number; // unix ms
  exp: number; // unix ms
}

export interface AttendancePolicyConfig {
  minimumAttendancePercentage: number;
  warningThresholdPercentage: number;
  qrRotationSeconds: number;
  qrTokenValiditySeconds: number;
  defaultAttendanceWindowMinutes: number;
  lateAttendanceEnabled: boolean;
  lateThresholdMinutes: number;
  odAttendancePolicy: OdAttendancePolicy;
  excusedAttendancePolicy: ExcusedAttendancePolicy;
}

export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicyConfig = {
  minimumAttendancePercentage: 75,
  warningThresholdPercentage: 80,
  qrRotationSeconds: Math.max(10, Number(process.env.QR_ROTATION_INTERVAL_SECONDS || 20)),
  qrTokenValiditySeconds: Math.max(15, Number(process.env.QR_TOKEN_VALIDITY_SECONDS || 25)),
  defaultAttendanceWindowMinutes: Math.max(
    1,
    Number(process.env.ATTENDANCE_DEFAULT_WINDOW_MINUTES || 5)
  ),
  lateAttendanceEnabled: true,
  lateThresholdMinutes: 10,
  odAttendancePolicy: 'COUNT_AS_PRESENT',
  excusedAttendancePolicy: 'EXCLUDE_FROM_DENOMINATOR',
};

const QR_PREFIX = 'STUDSRM_QR_V2';

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

/**
 * Creates a compact, cryptographically signed QR payload containing ONLY
 * sessionId, tokenId, nonce, issued-at, and expiration timestamps.
 * Never embeds PII, student IDs, emails, or signing keys.
 */
export function createSignedQrPayload(
  params: {
    sessionId: string;
    tokenId: string;
    nonce?: string;
    issuedAtMs: number;
    validitySeconds: number;
  },
  secret: string
): { qrPayload: string; payload: QrTokenPayload; tokenHash: string } {
  const payload: QrTokenPayload = {
    v: 2,
    sid: params.sessionId,
    tid: params.tokenId,
    n: params.nonce || crypto.randomBytes(8).toString('hex'),
    iat: params.issuedAtMs,
    exp: params.issuedAtMs + params.validitySeconds * 1000,
  };

  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${QR_PREFIX}.${encoded}`).digest()
  );
  const qrPayload = `${QR_PREFIX}.${encoded}.${sig}`;
  const tokenHash = crypto.createHash('sha256').update(qrPayload).digest('hex');

  return { qrPayload, payload, tokenHash };
}

export type QrVerifyResult =
  | { ok: true; payload: QrTokenPayload; tokenHash: string }
  | {
      ok: false;
      code: 'INVALID_FORMAT' | 'FOREIGN_QR' | 'INVALID_SIGNATURE' | 'TOKEN_EXPIRED';
      message: string;
    };

/**
 * Verifies cryptographic authenticity, format, and server-time expiry of a scanned QR payload.
 */
export function verifySignedQrPayload(
  qrPayload: string,
  secret: string,
  nowMs: number = Date.now()
): QrVerifyResult {
  const trimmed = String(qrPayload || '').trim();
  if (!trimmed) {
    return { ok: false, code: 'INVALID_FORMAT', message: 'QR payload is empty.' };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== QR_PREFIX) {
    return {
      ok: false,
      code: 'FOREIGN_QR',
      message: 'Unrecognized QR code. Please scan an active StudSRM attendance QR code.',
    };
  }

  const [, encoded, providedSig] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${QR_PREFIX}.${encoded}`).digest()
  );

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      ok: false,
      code: 'INVALID_SIGNATURE',
      message: 'QR code integrity verification failed. Do not alter or reuse external tokens.',
    };
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as QrTokenPayload;
    if (
      parsed.v !== 2 ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.tid !== 'string' ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return { ok: false, code: 'INVALID_FORMAT', message: 'Malformed StudSRM QR payload.' };
    }

    if (nowMs > parsed.exp) {
      return {
        ok: false,
        code: 'TOKEN_EXPIRED',
        message: 'This QR code has expired. Please scan the newly refreshed QR displayed in class.',
      };
    }

    const tokenHash = crypto.createHash('sha256').update(trimmed).digest('hex');
    return { ok: true, payload: parsed, tokenHash };
  } catch {
    return { ok: false, code: 'INVALID_FORMAT', message: 'Corrupted QR code payload.' };
  }
}

export interface SessionRecordSample {
  sessionId: string;
  sessionStatus: SessionStatus;
  status: AttendanceStatus;
}

export interface CalculatedAttendanceStats {
  totalConducted: number;
  applicableTotal: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  odCount: number;
  excusedCount: number;
  attendedEffective: number;
  percentage: number;
  category: ShortageCategory;
  classesNeededForTarget: number | null;
}

/**
 * Pure attendance calculation engine honoring department OD, Excused, and Cancelled session policies.
 * Deduplicates by sessionId so double-counting is structurally impossible.
 */
export function calculateAttendanceSummary(
  records: SessionRecordSample[],
  policy: Pick<
    AttendancePolicyConfig,
    | 'minimumAttendancePercentage'
    | 'warningThresholdPercentage'
    | 'odAttendancePolicy'
    | 'excusedAttendancePolicy'
  > = DEFAULT_ATTENDANCE_POLICY
): CalculatedAttendanceStats {
  const deduped = new Map<string, SessionRecordSample>();
  for (const r of records) {
    if (r.sessionStatus === 'CANCELLED') continue;
    deduped.set(r.sessionId, r);
  }

  let totalConducted = 0;
  let applicableTotal = 0;
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let odCount = 0;
  let excusedCount = 0;
  let attendedEffective = 0;

  for (const rec of deduped.values()) {
    totalConducted += 1;
    switch (rec.status) {
      case 'PRESENT':
        presentCount += 1;
        applicableTotal += 1;
        attendedEffective += 1;
        break;
      case 'LATE':
        lateCount += 1;
        applicableTotal += 1;
        attendedEffective += 1;
        break;
      case 'ABSENT':
        absentCount += 1;
        applicableTotal += 1;
        break;
      case 'OD':
        odCount += 1;
        if (policy.odAttendancePolicy === 'COUNT_AS_PRESENT') {
          applicableTotal += 1;
          attendedEffective += 1;
        } else if (policy.odAttendancePolicy === 'COUNT_AS_ABSENT') {
          applicableTotal += 1;
        }
        // EXCLUDE_FROM_DENOMINATOR adds neither to applicableTotal nor attendedEffective
        break;
      case 'EXCUSED':
        excusedCount += 1;
        if (policy.excusedAttendancePolicy === 'COUNT_AS_PRESENT') {
          applicableTotal += 1;
          attendedEffective += 1;
        }
        // EXCLUDE_FROM_DENOMINATOR adds neither
        break;
    }
  }

  const percentage =
    applicableTotal === 0
      ? 100
      : Math.round((attendedEffective / applicableTotal) * 1000) / 10;

  const category = classifyAttendanceStatus(
    percentage,
    policy.minimumAttendancePercentage,
    policy.warningThresholdPercentage
  );

  const classesNeededForTarget = calculateClassesNeededForTarget(
    attendedEffective,
    applicableTotal,
    policy.minimumAttendancePercentage
  );

  return {
    totalConducted,
    applicableTotal,
    presentCount,
    lateCount,
    absentCount,
    odCount,
    excusedCount,
    attendedEffective,
    percentage,
    category,
    classesNeededForTarget,
  };
}

export function classifyAttendanceStatus(
  percentage: number,
  minimumThreshold: number = 75,
  warningThreshold: number = 80
): ShortageCategory {
  if (percentage < minimumThreshold) return 'SHORTAGE';
  if (percentage < Math.max(minimumThreshold, warningThreshold)) return 'WARNING';
  return 'SAFE';
}

/**
 * Calculates the minimum number of consecutive future classes a student must attend
 * to reach the configured attendance percentage threshold.
 * Formula: (attended + x) / (total + x) >= t  =>  x >= (t*total - attended) / (1 - t)
 */
export function calculateClassesNeededForTarget(
  attended: number,
  total: number,
  targetPercentage: number = 75
): number | null {
  if (targetPercentage <= 0) return 0;
  if (targetPercentage >= 100) return attended === total ? 0 : null;
  if (total === 0) return 0;

  const currentPct = (attended / total) * 100;
  if (currentPct >= targetPercentage) return 0;

  const t = targetPercentage / 100;
  const needed = Math.ceil((t * total - attended) / (1 - t));
  return Math.max(1, needed);
}

/**
 * Validates allowed session lifecycle transitions.
 */
export function canTransitionSessionStatus(
  from: SessionStatus,
  to: SessionStatus
): boolean {
  const allowed: Record<SessionStatus, SessionStatus[]> = {
    SCHEDULED: ['ACTIVE', 'CANCELLED'],
    ACTIVE: ['CLOSED', 'CANCELLED', 'EXPIRED'],
    CLOSED: [],
    CANCELLED: [],
    EXPIRED: ['CLOSED'],
  };
  return allowed[from]?.includes(to) ?? false;
}

/**
 * Haversine distance in meters between two WGS84 coordinates (used only when geofencing is explicitly enabled).
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}
