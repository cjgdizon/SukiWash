import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_THROTTLE_MS,
  evaluateInactivityPhase,
  INACTIVITY_TIMEOUT_MS,
  isServerSessionExpired,
  SESSION_KEEPALIVE_INTERVAL_MS,
  shouldAcceptActivityReset,
  shouldRefreshActiveSession,
  WARNING_COUNTDOWN_MS,
} from '../../web/src/lib/inactivity.ts';

describe('Inactivity timeout state machine', () => {
  it('stays active for 3 minutes, warns for 30 seconds, then expires', () => {
    const start = 1_000_000;

    expect(INACTIVITY_TIMEOUT_MS).toBe(180_000);
    expect(WARNING_COUNTDOWN_MS).toBe(30_000);

    expect(evaluateInactivityPhase(start, start)).toEqual({
      phase: 'active',
      msUntilWarning: 180_000,
    });
    expect(evaluateInactivityPhase(start, start + 179_999)).toEqual({
      phase: 'active',
      msUntilWarning: 1,
    });

    expect(evaluateInactivityPhase(start, start + 180_000)).toEqual({
      phase: 'warning',
      secondsRemaining: 30,
    });
    expect(evaluateInactivityPhase(start, start + 195_400)).toEqual({
      phase: 'warning',
      secondsRemaining: 15,
    });
    expect(evaluateInactivityPhase(start, start + 209_999)).toEqual({
      phase: 'warning',
      secondsRemaining: 1,
    });

    expect(evaluateInactivityPhase(start, start + 210_000)).toEqual({
      phase: 'expired',
    });
    // Background tab wake-up well past deadline expires immediately
    expect(evaluateInactivityPhase(start, start + 600_000)).toEqual({
      phase: 'expired',
    });
  });

  it('throttles passive activity resets and blocks passive resets while warning is open', () => {
    const last = 50_000;

    expect(shouldAcceptActivityReset(last, last + ACTIVITY_THROTTLE_MS - 1, false)).toBe(false);
    expect(shouldAcceptActivityReset(last, last + ACTIVITY_THROTTLE_MS, false)).toBe(true);
    expect(shouldAcceptActivityReset(last, last + 10_000, true)).toBe(false);
  });

  it('tracks active server session keepalive cadence and JWT expiration boundary', () => {
    const lastRefresh = 1_000_000;
    expect(SESSION_KEEPALIVE_INTERVAL_MS).toBe(90_000);

    expect(shouldRefreshActiveSession(lastRefresh, lastRefresh + 89_999)).toBe(false);
    expect(shouldRefreshActiveSession(lastRefresh, lastRefresh + 90_000)).toBe(true);

    expect(isServerSessionExpired(undefined, 1_000_000)).toBe(false);
    expect(isServerSessionExpired(1_001, 1_000_000)).toBe(false);
    expect(isServerSessionExpired(1_000, 1_000_000)).toBe(true);
    expect(isServerSessionExpired(999, 1_000_000)).toBe(true);
  });
});
