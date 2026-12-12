// Pure inactivity timeout state calculations with zero DOM/React dependencies
// so both the React guard and Vitest unit tests can import directly.

export const INACTIVITY_TIMEOUT_MS = 3 * 60 * 1000;
export const WARNING_COUNTDOWN_MS = 30 * 1000;
export const ACTIVITY_THROTTLE_MS = 1000;
export const SESSION_KEEPALIVE_INTERVAL_MS = 90 * 1000;

export type InactivityPhase =
  | { phase: 'active'; msUntilWarning: number }
  | { phase: 'warning'; secondsRemaining: number }
  | { phase: 'expired' };

export function evaluateInactivityPhase(
  lastActivityAt: number,
  now: number,
  inactivityMs = INACTIVITY_TIMEOUT_MS,
  warningMs = WARNING_COUNTDOWN_MS,
): InactivityPhase {
  const elapsed = Math.max(0, now - lastActivityAt);
  if (elapsed < inactivityMs) {
    return { phase: 'active', msUntilWarning: inactivityMs - elapsed };
  }
  const totalMs = inactivityMs + warningMs;
  if (elapsed < totalMs) {
    return {
      phase: 'warning',
      secondsRemaining: Math.max(1, Math.ceil((totalMs - elapsed) / 1000)),
    };
  }
  return { phase: 'expired' };
}

export function shouldAcceptActivityReset(
  lastActivityAt: number,
  now: number,
  isWarningOpen: boolean,
  throttleMs = ACTIVITY_THROTTLE_MS,
): boolean {
  if (isWarningOpen) return false;
  return now - lastActivityAt >= throttleMs;
}

export function shouldRefreshActiveSession(
  lastServerRefreshAt: number,
  now: number,
  intervalMs = SESSION_KEEPALIVE_INTERVAL_MS,
): boolean {
  return now - lastServerRefreshAt >= intervalMs;
}

export function isServerSessionExpired(
  expiresAtSec: number | null | undefined,
  now: number,
): boolean {
  if (typeof expiresAtSec !== 'number' || !Number.isFinite(expiresAtSec)) return false;
  return expiresAtSec * 1000 <= now;
}
