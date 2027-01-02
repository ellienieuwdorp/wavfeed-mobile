/**
 * What a gather turn writes through, so the turn owns the order of requests and the store owns where they land. Every response enters through `putRaw` before anything reads it (ADR-0004), and
 * everything the screen shows about gathering is a field of `GatherState`.
 */
import type { BandcampDocument, Identity } from '../bandcamp/wire';
import type { ReleaseKey } from '../domain/endpoints';
import type { DueRelease, OwedTrackPage, ReleaseDateCounts, ReleasePageOutcome, UndatedRelease } from '../store/enrichment';
import type { Backoff, BackoffFamily } from './backoff';

export type WalkKind = 'feed_walk' | 'feed_poll';

/** One feed answer with entries: its newest and oldest Story dates, unix seconds, and how many Stories it held. */
export type StorySample = { readonly newest: number; readonly oldest: number; readonly count: number };

/**
 * A feed walk or poll in progress, in Unix seconds: `olderThan` is the next cursor, `sinceTs` the stop line and
 * `newestSeen` the next one. The depth probe runs once per first walk: `floor` is the oldest Story it proved and
 * `probeOldest` each answer's oldest. `samples` and `recent` feed the fill estimate. A walk stored before the probe
 * reads as not probed; one stored without samples gets them from the probe's Raw Documents.
 */
export type WalkState = {
  readonly kind: WalkKind;
  readonly fanId: number;
  readonly username: string | null;
  readonly olderThan: number;
  readonly pagesDone: number;
  /** Count at this cursor so a repeated page counts only when the walk crosses it (ADR-0030). */
  readonly storiesSoFar?: number;
  readonly dedupedRun: number;
  /** Read only by an older bundle an update can roll back to, which stops there and measures the fill by it. */
  readonly maxPages?: number;
  readonly poked: boolean;
  readonly startedAt: number;
  readonly sinceTs: number | null;
  readonly newestSeen: number | null;
  readonly probed: boolean;
  readonly probeChecks?: number;
  readonly recovered?: number;
  readonly floor: number | null;
  readonly probeOldest: readonly number[];
  /** Where a probe cut short by the budget or a sign-out goes on searching from; absent until one is. */
  readonly probeLower?: number;
  readonly samples?: readonly StorySample[];
  /** The walk's last `RATE_PAGES` pages with entries, oldest last. */
  readonly recent?: readonly StorySample[];
};

export type PausedReason = 'logged_out' | 'not_connected';

/** A code, never a message (ADR-0003). `other_fan`: the probe answered as a Fan this store does not belong to. */
export type GatherFailure = 'bandcamp_unreachable' | 'bandcamp_error' | 'store_error' | 'other_fan';

/** Thrown from `patchGatherState` when the probe answers as a Fan this store does not belong to (`other_fan`). */
export class ForeignFanError extends Error {
  constructor() {
    super('a different Fan is signed in');
  }
}

export type GatherPhase = 'idle' | 'probing' | 'walking' | 'lists' | 'sweeping' | 'dating';
export type ListStatus = 'pending' | 'failed' | 'incomplete' | 'complete-empty' | 'complete';

export function complete(status: ListStatus) {
  return status === 'complete' || status === 'complete-empty';
}

/** Raw Document ids for the last complete collection and a resumable replacement (ADR-0031). */
export type Collection = {
  fanId: number;
  askedAt: number;
  fetchedAt: number | null;
  next: string | null;
  pending: number[];
  published: number[];
};

/** Epoch milliseconds, but `newestStoryDate` is unix seconds. `not_connected` means no probe has answered as a Fan. */
export type GatherState = {
  readonly collection: Collection | null;
  readonly identity: Identity | null;
  readonly pausedReason: PausedReason | null;
  readonly lastError: GatherFailure | null;
  /** Written with `lastError`: a `bandcamp_error`'s status, 0 when no HTTP status explains it; else null. */
  readonly lastStatus: number | null;
  readonly lastTurnAt: number | null;
  readonly lastSuccessAt: number | null;
  /** Latest successful read from the newest end of the Feed, independent of history. */
  readonly recentHeadAt?: number;
  /** When the last turn ended because Bandcamp never answered; null once one ends any other way. */
  readonly unreachedAt: number | null;
  readonly initialWalkDone: boolean;
  /** Next older page of a capped walk, independent of the current feed poll (ADR-0030). */
  readonly repair: WalkState | null;
  /** The held walk's cursor when no turn was left to move it; the next page moves the cursor off it. */
  readonly walkStoppedAt: number | null;
  readonly storiesSoFar: number;
  readonly phase: GatherPhase;
  readonly newestStoryDate: number | null;
  /** Latest list attempt, separate from the timestamps of earlier complete snapshots (ADR-0031). */
  readonly followsStatus: ListStatus;
  readonly wishlistStatus: ListStatus;
  readonly followsFetchedAt: number | null;
  /** Last follow-list attempt, separate from completed-read freshness. */
  readonly followsAskedAt: number | null;
  readonly wishlistFetchedAt: number | null;
  /** When the wishlist was last asked, whatever it answered; hearts take presses from the first ask on. */
  readonly wishlistAskedAt: number | null;
  /** Releases a Story reaches, with and without a release date, as the last turn left them. */
  readonly releasesDated: number;
  readonly releasesUndated: number;
  /** The way Bandcamp last failed a pending walk's turn, where the walk stood, and how many turns it failed so. */
  readonly walkFailure: { readonly way: string; readonly turns: number } | null;
};

export const EMPTY_GATHER_STATE: GatherState = {
  collection: null,
  identity: null,
  pausedReason: null,
  lastError: null,
  lastStatus: null,
  lastTurnAt: null,
  lastSuccessAt: null,
  unreachedAt: null,
  initialWalkDone: false,
  repair: null,
  walkStoppedAt: null,
  storiesSoFar: 0,
  phase: 'idle',
  newestStoryDate: null,
  followsStatus: 'pending',
  wishlistStatus: 'pending',
  followsFetchedAt: null,
  followsAskedAt: null,
  wishlistFetchedAt: null,
  wishlistAskedAt: null,
  releasesDated: 0,
  releasesUndated: 0,
  walkFailure: null,
};

export type GatherSink = {
  putRaw(doc: BandcampDocument): Promise<{ id: number; deduped: boolean }>;
  readWalk(): Promise<WalkState | null>;
  /** Feed answers with entries landed since `sinceMs` whose oldest Story is older than `below`. */
  readFeedSamples(sinceMs: number, below: number): Promise<readonly StorySample[]>;
  writeWalk(w: WalkState | null): Promise<void>;
  readGatherState(): Promise<GatherState>;
  patchGatherState(p: Partial<GatherState>): Promise<void>;
  readBackoff(family: BackoffFamily): Promise<Backoff>;
  writeBackoff(family: BackoffFamily, backoff: Backoff): Promise<void>;
  /** Only followed Pages, never-swept first. */
  readSweepDue(nowMs: number, limit: number): Promise<readonly number[]>;
  /** The store books the Page's next visit from the band details `putRaw` last held for it (ADR-0017). */
  markSwept(bandId: number, nowMs: number, ok: boolean): Promise<void>;
  afterDocuments(): Promise<void>;
  /** Undated Releases whose page is due a visit, newest Story first (ADR-0011). */
  readUndatedReleases(nowMs: number, limit: number, keys?: readonly ReleaseKey[]): Promise<readonly UndatedRelease[]>;
  /** Upcoming Releases whose page is due a read again, for a Drop. */
  readUpcomingDue(nowMs: number, limit: number, only?: ReleaseKey, keys?: readonly ReleaseKey[]): Promise<readonly DueRelease[]>;
  /** Track pages a Drop still owes, which date it. */
  readOwedTrackPages(nowMs: number, limit: number, albumId?: number, keys?: readonly ReleaseKey[]): Promise<readonly OwedTrackPage[]>;
  markReleasePageAttempt(key: ReleaseKey, outcome: ReleasePageOutcome, nowMs: number): Promise<void>;
  readReminderChecks(nowMs: number, only?: ReleaseKey): Promise<readonly DueRelease[]>;
  readHeadChecks(nowMs: number, limit: number, keys: readonly ReleaseKey[]): Promise<readonly DueRelease[]>;
  readReleaseDateCounts(): Promise<ReleaseDateCounts>;
};
