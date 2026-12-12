import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_THROTTLE_MS,
  evaluateInactivityPhase,
  INACTIVITY_TIMEOUT_MS,
  shouldAcceptActivityReset,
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
});
