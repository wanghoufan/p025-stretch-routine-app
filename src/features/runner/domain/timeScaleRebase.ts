import type { ActiveSession } from '../../../domain/session/ActiveSession';
import { isActive, isPaused } from '../../../domain/session/RunnerState';
import { normalizeTimeScale } from '../../settings/timeScale';
import { effectiveTimeScale } from './runnerTime';

/**
 * 「时光流速」 hot switch without resetting the countdown.
 *
 * Session timestamps stay in the real monotonic domain; the scale is applied
 * when elapsed time is derived (`phaseElapsedMs`). Simply changing the
 * multiplier mid-phase would therefore reinterpret the time already spent and
 * make the countdown jump. Instead the phase anchor is moved so that the
 * *routine* elapsed time is preserved exactly:
 *
 *   routineElapsed = (reference - phaseStart - pauses) × fromScale
 *   phaseStart'    = reference - routineElapsed / toScale
 *
 * The remaining routine time is unchanged at the switch instant, and every
 * following tick advances with the new scale. `statsEligible` is cleared for
 * good once the session has run at any scale above 1×.
 */
export function rebaseSessionTimeScale(
  session: ActiveSession,
  nowElapsedMs: number,
  fromScale: number,
  toScale: number,
): ActiveSession {
  if (session.phaseStartedElapsedMs === null || !isActive(session.state)) {
    return session;
  }

  const from = effectiveTimeScale(fromScale);
  const to = effectiveTimeScale(toScale);
  if (from === to) {
    return session;
  }

  // While paused the frozen reference is the pause instant, so the anchor is
  // moved relative to it and the pause bookkeeping restarts from there.
  const reference = isPaused(session.state) && session.pausedAtElapsedMs !== null
    ? session.pausedAtElapsedMs
    : nowElapsedMs;

  const realElapsed = Math.max(
    0,
    reference - session.phaseStartedElapsedMs - session.accumulatedPauseMs,
  );
  const routineElapsed = realElapsed * from;
  // Integer milliseconds (the columns are integer-affinity). Round the elapsed
  // time UP so the remaining second can never tick up by one after the switch.
  const rebasedRealElapsed = Math.ceil(routineElapsed / to);

  return {
    ...session,
    phaseStartedElapsedMs: reference - rebasedRealElapsed,
    accumulatedPauseMs: 0,
    lastUpdatedElapsedMs: nowElapsedMs,
    // A session that ever ran above 1× is a test run: never counted.
    statsEligible: session.statsEligible && normalizeTimeScale(to) === 1,
  };
}
