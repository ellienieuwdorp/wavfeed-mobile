/** The title's estimate follows the work in a gather, including history left by older versions (ADR-0030). */
import { backTo, catchUpHeader, copy, raised, soFar, updatedAgo } from '@/copy';
import { isDemoFan } from '@/demo/fan';
import type { GatherState, WalkState } from '@/fetcher/sink';
import { type Batch, DEPTH_PROBE_LOWER, DEPTH_PROBE_MAX, DEPTH_PROBE_RESOLUTION_S } from '@/fetcher/turn';
import type { catalogCoverage } from '@/store/queries';

import { unreached } from './standing';
import { forwardOnly, walkProgress } from './walkProgress';

export type GatherStatus = {
  readonly kind: 'progress' | 'current' | 'pending' | 'notice';
  readonly label: string;
  readonly spoken: string;
  readonly compact?: string;
  readonly fraction: number | null;
};

const s = copy.catchUp;
const progress = (label: string, fraction: number, spoken = label): GatherStatus => ({ kind: 'progress', label, spoken, fraction });
const still = (label: string, spoken = label, kind: GatherStatus['kind'] = 'notice'): GatherStatus => ({ kind, label, spoken, fraction: null });

/** The search halves the remaining interval with each answer. Zero-entry answers narrow it too. */
function history(walk: WalkState, count: number): GatherStatus {
  const lower = walk.probeLower ?? DEPTH_PROBE_LOWER;
  if (!walk.probed) {
    const checked = walk.probeChecks ?? walk.probeOldest.length;
    // The search for the start waits for the newest page.
    if (walk.pagesDone === 0 && checked === 0) return progress(s.history, 0.1);
    return progress(s.finding(Math.min(checked + 1, DEPTH_PROBE_MAX), DEPTH_PROBE_MAX), 0.1 + 0.1 * checked / DEPTH_PROBE_MAX);
  }
  const { reachedAt, fraction } = walkProgress(walk, count);
  if (reachedAt === null) return progress(s.history, 0.2);
  const target = walk.floor !== null && reachedAt >= walk.floor - DEPTH_PROBE_RESOLUTION_S ? walk.floor : null;
  const label = target === null ? raised(backTo(reachedAt, true)) : s.range(reachedAt, Math.min(target, reachedAt));
  // With sparse dates, use the span searched. An empty answer is a lower bound, never a known release date.
  const start = walk.newestSeen ?? Math.floor(walk.startedAt / 1000);
  const end = target ?? (lower < reachedAt ? lower : DEPTH_PROBE_LOWER);
  const timeShare = (start - reachedAt) / Math.max(1, start - end);
  const share = forwardOnly(walk.startedAt, fraction ?? Math.max(0, Math.min(0.99, timeShare)));
  const detail = catchUpHeader(soFar(count), backTo(reachedAt));
  const destination = target !== null && target < reachedAt ? `. ${s.estimatedStart(target)}` : '';
  return { ...progress(label, 0.2 + 0.6 * share, `${s.keepOpen}. ${detail}${destination}`), compact: s.reached(reachedAt) };
}

/** The first fifth finds the range, history ends at four fifths and the remaining work checks followed Pages.
 * A short refresh skips the range search. The final edge belongs to a successful chain alone. Coverage the store has
 * not answered yet is undefined, and a feed at rest says nothing until it has. */
export function gatherStatus(
  gather: GatherState & { readonly stopped: boolean },
  running: boolean,
  walk: WalkState | null,
  coverage: Awaited<ReturnType<typeof catalogCoverage>> | null | undefined,
  now: Date,
  withHistory = false,
  batch: Batch | null = null,
): GatherStatus | null {
  if (isDemoFan(gather.identity?.fanId)) return still(copy.demo.status, copy.demo.header);
  if (gather.pausedReason !== null) return still(s.signedOut);
  if (gather.identity === null && !running) return null;
  if (!running) {
    if (unreached(gather) || gather.lastError === 'bandcamp_unreachable') return still(s.unreachable, copy.notice.unreachable);
    if (gather.stopped || gather.lastError !== null) return still(s.stalled, s.stopped);
  }
  // Between turns a walk keeps its place. One with no page yet has none, and at rest it isn't loading.
  if (!gather.initialWalkDone && walk && (running || walk.pagesDone > 0)) return history(walk, gather.storiesSoFar);
  if (running) {
    const repair = gather.repair;
    if (repair && repair.pagesDone > 0) return history(repair, repair.recovered ?? 0);
    if (!gather.initialWalkDone || repair) {
      if (gather.phase === 'lists') return progress(s.lists, 0.06);
      if (gather.phase === 'sweeping') return progress(s.catalog, 0.08);
      if (gather.phase === 'walking') return progress(s.history, 0.09);
      return progress(s.account, 0.03);
    }
    if (coverage && coverage.remaining > 0) {
      const checked = coverage.total - coverage.remaining - coverage.failed;
      const from = withHistory ? 0.8 : 0.1;
      const fill = from + (0.98 - from) * checked / coverage.total;
      return progress(s.pages(checked, coverage.total), fill, s.checking(checked, coverage.total));
    }
    const share = batch?.phase === gather.phase ? batch.done / batch.total : 0;
    switch (gather.phase) {
      case 'idle': return progress(s.updating, 0.02);
      case 'probing': return progress(s.account, 0.08);
      case 'walking': return progress(s.feed, 0.25);
      case 'lists': return progress(s.lists, 0.45);
      case 'dating': return progress(s.dates, 0.55 + 0.25 * share);
      case 'sweeping': return progress(s.catalog, 0.8 + 0.18 * share);
    }
  }
  const incomplete = (asked: number | null, done: number | null) => asked !== null && (done === null || asked > done);
  if (!gather.initialWalkDone || gather.repair || (coverage && coverage.remaining + coverage.failed > 0) ||
    incomplete(gather.followsAskedAt, gather.followsFetchedAt) || incomplete(gather.wishlistAskedAt, gather.wishlistFetchedAt)) {
    return still(s.pending, s.pending, 'pending');
  }
  if (gather.lastSuccessAt === null || coverage === undefined) return null;
  const age = updatedAgo(gather.lastSuccessAt, now);
  return still(age, age, 'current');
}
