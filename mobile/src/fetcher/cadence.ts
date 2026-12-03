/**
 * The gather cadence shared by the foreground schedule and incomplete list attempts: pending feed walks resume on every wake, and other automatic work waits fifteen minutes.
 */
export const GATHER_INTERVAL_MS = 15 * 60 * 1000;

/** A turn stamps itself just after the timer that started it, so the timer's next tick comes this much early. */
const TIMER_SLACK_MS = 5_000;

/** Whether `ms` passed since a stored time. One as far ahead counts too: the phone's clock was set back. */
export function elapsed(since: number | null, now: number, ms: number): boolean {
  return since === null || Math.abs(now - since) >= ms;
}

/** `walk`: a walk is pending; `due`: the last turn is fifteen minutes old or none ran; `no`: neither. */
export type Due = 'walk' | 'due' | 'no';

export function dueFrom(walkPending: boolean, lastTurnAt: number | null, now: number): Due {
  if (walkPending) return 'walk';
  return elapsed(lastTurnAt, now, GATHER_INTERVAL_MS - TIMER_SLACK_MS) ? 'due' : 'no';
}
