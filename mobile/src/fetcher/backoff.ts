/**
 * How long Bandcamp has asked each endpoint family to be left alone (ADR-0017), as values the store holds, so a fresh
 * process stays stopped too (ADR-0014). A 403 or 429 opens it, and for band details so do three failures running; the
 * cooldown doubles per reopening, an hour at most, and a `Retry-After` is its floor.
 */
import { type BandcampAnswer, REFUSAL_STATUSES } from '../bandcamp/wire';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../lib/time';
import type { GatherSink } from './sink';

/** `feed`: the probe, the feed page and the feed. */
export type BackoffFamily = 'feed' | 'collection' | 'band_details' | 'release_page';

export type Backoff = {
  readonly openUntil: number;
  readonly failures: number;
  readonly opens: number;
  readonly successesSinceOpen: number;
};

export const NO_BACKOFF: Backoff = { openUntil: 0, failures: 0, opens: 0, successesSinceOpen: 0 };

const FAILURE_THRESHOLD = 3;
const COOLDOWN_MS = 5 * MINUTE_MS;
const MAX_COOLDOWN_MS = HOUR_MS;
const MAX_RETRY_AFTER_MS = DAY_MS;
const RECOVERY_SUCCESSES = 5;

/** An end further off than any back-off lasts means the phone's clock went back since. */
export function backedOff({ openUntil }: Backoff, nowMs: number): boolean {
  return openUntil > nowMs && openUntil - nowMs <= MAX_RETRY_AFTER_MS;
}

/** The same object when the answer changes nothing. */
export function afterAnswer(held: Backoff, family: BackoffFamily, answer: BandcampAnswer<unknown>, nowMs: number): Backoff {
  if (answer.kind === 'ok') {
    if (held.failures === 0 && held.opens === 0) return held;
    const successesSinceOpen = held.successesSinceOpen + 1;
    if (successesSinceOpen >= RECOVERY_SUCCESSES) return { ...NO_BACKOFF, openUntil: held.openUntil };
    return { ...held, failures: 0, successesSinceOpen };
  }
  const refused = answer.kind === 'error' && REFUSAL_STATUSES.includes(answer.status);
  if (!refused && family !== 'band_details') return held;
  const failures = held.failures + 1;
  if (!refused && failures < FAILURE_THRESHOLD) return { ...held, failures };
  const cooldown = Math.min(COOLDOWN_MS * 2 ** held.opens, MAX_COOLDOWN_MS);
  const asked = Math.min(answer.kind === 'error' ? (answer.retryAfterMs ?? 0) : 0, MAX_RETRY_AFTER_MS);
  const until = nowMs + Math.max(cooldown, asked);
  return {
    openUntil: backedOff(held, nowMs) ? Math.max(held.openUntil, until) : until,
    failures: 0,
    opens: held.opens + 1,
    successesSinceOpen: 0,
  };
}

/** Books an answer in its family's back-off, before the next read. */
export async function booked<T>(
  ctx: { sink: Pick<GatherSink, 'readBackoff' | 'writeBackoff'>; now: () => number },
  family: BackoffFamily,
  answer: BandcampAnswer<T>,
): Promise<BandcampAnswer<T>> {
  const held = await ctx.sink.readBackoff(family);
  const next = afterAnswer(held, family, answer, ctx.now());
  if (next !== held) await ctx.sink.writeBackoff(family, next);
  return answer;
}
