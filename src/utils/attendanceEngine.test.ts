import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAttendanceSummary,
  calculateClassesNeededForTarget,
  calculateHaversineDistanceMeters,
  canTransitionSessionStatus,
  classifyAttendanceStatus,
  createSignedQrPayload,
  verifySignedQrPayload,
} from './attendanceEngine';

const TEST_SECRET = 'unit-test-qr-hmac-secret-key-32bytes';

test('dynamic QR token generation creates minimal signed payload with zero PII and validates before expiry', () => {
  const now = 1_700_000_000_000;
  const { qrPayload, payload, tokenHash } = createSignedQrPayload(
    {
      sessionId: 'sess-101',
      tokenId: 'tok-abc123',
      issuedAtMs: now,
      validitySeconds: 25,
    },
    TEST_SECRET
  );

  assert.equal(payload.sid, 'sess-101');
  assert.equal(payload.tid, 'tok-abc123');
  assert.equal(payload.exp, now + 25_000);
  assert.equal(tokenHash.length, 64);

  // Valid at +10s (multiple students can scan the same active token)
  const v1 = verifySignedQrPayload(qrPayload, TEST_SECRET, now + 10_000);
  assert.equal(v1.ok, true);
  if (v1.ok) {
    assert.equal(v1.payload.sid, 'sess-101');
    assert.equal(v1.tokenHash, tokenHash);
  }

  // Expired at +26s
  const vExpired = verifySignedQrPayload(qrPayload, TEST_SECRET, now + 26_000);
  assert.equal(vExpired.ok, false);
  if (!vExpired.ok) {
    assert.equal(vExpired.code, 'TOKEN_EXPIRED');
  }
});

test('QR token verifier rejects tampered signatures, wrong secrets, and foreign QR codes', () => {
  const now = 1_700_000_000_000;
  const { qrPayload } = createSignedQrPayload(
    { sessionId: 'sess-101', tokenId: 'tok-1', issuedAtMs: now, validitySeconds: 25 },
    TEST_SECRET
  );

  // Foreign QR (e.g., URL or UPI string)
  const foreign = verifySignedQrPayload('https://example.com/attendance', TEST_SECRET, now);
  assert.equal(foreign.ok, false);
  if (!foreign.ok) assert.equal(foreign.code, 'FOREIGN_QR');

  // Tampered payload
  const parts = qrPayload.split('.');
  const tampered = `${parts[0]}.${parts[1].slice(0, -2)}AA.${parts[2]}`;
  const resTampered = verifySignedQrPayload(tampered, TEST_SECRET, now + 1000);
  assert.equal(resTampered.ok, false);
  if (!resTampered.ok) assert.equal(resTampered.code, 'INVALID_SIGNATURE');

  // Wrong signing secret
  const wrongSecret = verifySignedQrPayload(qrPayload, 'different-secret', now + 1000);
  assert.equal(wrongSecret.ok, false);
  if (!wrongSecret.ok) assert.equal(wrongSecret.code, 'INVALID_SIGNATURE');
});

test('attendance calculation engine honors cancelled exclusion, OD policy, and deduplicates session IDs', () => {
  const records = [
    { sessionId: 's1', sessionStatus: 'CLOSED' as const, status: 'PRESENT' as const },
    { sessionId: 's1', sessionStatus: 'CLOSED' as const, status: 'PRESENT' as const }, // duplicate
    { sessionId: 's2', sessionStatus: 'CLOSED' as const, status: 'ABSENT' as const },
    { sessionId: 's3', sessionStatus: 'CLOSED' as const, status: 'OD' as const },
    { sessionId: 's4', sessionStatus: 'CLOSED' as const, status: 'EXCUSED' as const },
    { sessionId: 's5', sessionStatus: 'CANCELLED' as const, status: 'ABSENT' as const },
  ];

  // Policy A: OD counts as present, Excused excluded from denominator => 2/3 = 66.7%
  const statsA = calculateAttendanceSummary(records, {
    minimumAttendancePercentage: 75,
    warningThresholdPercentage: 80,
    odAttendancePolicy: 'COUNT_AS_PRESENT',
    excusedAttendancePolicy: 'EXCLUDE_FROM_DENOMINATOR',
  });
  assert.equal(statsA.totalConducted, 4); // s5 cancelled excluded, s1 deduplicated
  assert.equal(statsA.applicableTotal, 3); // s4 excused excluded
  assert.equal(statsA.attendedEffective, 2); // s1 + s3
  assert.equal(statsA.percentage, 66.7);
  assert.equal(statsA.category, 'SHORTAGE');
  assert.equal(statsA.classesNeededForTarget, 1); // (2+1)/(3+1) = 75%

  // Policy B: OD excluded from denominator => 1/2 = 50%
  const statsB = calculateAttendanceSummary(records, {
    minimumAttendancePercentage: 75,
    warningThresholdPercentage: 80,
    odAttendancePolicy: 'EXCLUDE_FROM_DENOMINATOR',
    excusedAttendancePolicy: 'EXCLUDE_FROM_DENOMINATOR',
  });
  assert.equal(statsB.applicableTotal, 2);
  assert.equal(statsB.attendedEffective, 1);
  assert.equal(statsB.percentage, 50);
  assert.equal(statsB.classesNeededForTarget, 2); // (1+2)/(2+2) = 75%
});

test('shortage classification and classes-needed recovery math', () => {
  assert.equal(classifyAttendanceStatus(90, 75, 80), 'SAFE');
  assert.equal(classifyAttendanceStatus(78, 75, 80), 'WARNING');
  assert.equal(classifyAttendanceStatus(74.9, 75, 80), 'SHORTAGE');

  // 28/38 = 73.68% -> need 2 consecutive classes: 30/40 = 75%
  assert.equal(calculateClassesNeededForTarget(28, 38, 75), 2);
  // Already at 75% -> 0 needed
  assert.equal(calculateClassesNeededForTarget(30, 40, 75), 0);
  // Target 100% with an absence is mathematically unrecoverable
  assert.equal(calculateClassesNeededForTarget(9, 10, 100), null);
});

test('session lifecycle transitions and geofence distance math', () => {
  assert.equal(canTransitionSessionStatus('SCHEDULED', 'ACTIVE'), true);
  assert.equal(canTransitionSessionStatus('ACTIVE', 'CLOSED'), true);
  assert.equal(canTransitionSessionStatus('CLOSED', 'ACTIVE'), false);
  assert.equal(canTransitionSessionStatus('CANCELLED', 'ACTIVE'), false);

  // Same point => 0m
  assert.equal(calculateHaversineDistanceMeters(12.823, 80.044, 12.823, 80.044), 0);
  // ~111m north
  const dist = calculateHaversineDistanceMeters(12.823, 80.044, 12.824, 80.044);
  assert.ok(dist >= 100 && dist <= 125, `Expected ~111m, got ${dist}`);
});
