import type { Response } from 'express';

export type AttendanceRealtimeEventType =
  | 'CONNECTED'
  | 'ATTENDANCE_MARKED'
  | 'ATTENDANCE_COUNT_UPDATED'
  | 'SESSION_STARTED'
  | 'SESSION_CLOSED'
  | 'QR_REFRESHED';

interface Subscriber {
  id: string;
  res: Response;
}

const sessionSubscribers = new Map<string, Set<Subscriber>>();

/**
 * Registers an authenticated SSE client for a specific attendance session.
 * Returns an unsubscribe cleanup callback.
 */
export function subscribeToSession(sessionId: string, res: Response): () => void {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const sub: Subscriber = { id, res };

  let set = sessionSubscribers.get(sessionId);
  if (!set) {
    set = new Set();
    sessionSubscribers.set(sessionId, set);
  }
  set.add(sub);

  res.write(`event: CONNECTED\ndata: ${JSON.stringify({ sessionId, serverTime: new Date().toISOString() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      // Closed socket cleanup handled by close event
    }
  }, 20_000);

  return () => {
    clearInterval(heartbeat);
    const current = sessionSubscribers.get(sessionId);
    if (current) {
      current.delete(sub);
      if (current.size === 0) {
        sessionSubscribers.delete(sessionId);
      }
    }
  };
}

/**
 * Broadcasts a minimal server-authoritative attendance event to all authorized listeners
 * subscribed to the given session.
 */
export function emitSessionEvent(
  sessionId: string,
  eventType: AttendanceRealtimeEventType,
  payload: Record<string, unknown>
): void {
  const subs = sessionSubscribers.get(sessionId);
  if (!subs || subs.size === 0) return;

  const serialized = `event: ${eventType}\ndata: ${JSON.stringify({
    type: eventType,
    sessionId,
    timestamp: new Date().toISOString(),
    ...payload,
  })}\n\n`;

  for (const sub of subs) {
    try {
      sub.res.write(serialized);
    } catch {
      subs.delete(sub);
    }
  }
}
