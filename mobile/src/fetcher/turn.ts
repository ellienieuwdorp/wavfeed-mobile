/**
 * One gather turn: the probe; while a walk is pending, the due lists and a small band details sweep (ADR-0017), so
 * hearts and Upcoming hold truth while history fills; a depth probe after the first page; the feed walk or
 * poll to `sinceTs`; once caught up, the due lists; then public pages for undated Releases (ADR-0011), owed Drop Tracks,
 * due Upcoming Releases and reminders (ADR-0031). A failed list is noted and the turn goes on; a feed or
 * depth answer of 403, 429 or 5xx fails the turn (ADR-0017), and any other non-page asks the probe and, signed in,
 * retries once. The cursor is written after every page and the store folds after every batch, so a killed turn resumes.
 * A background head check can run independently of both the poll and the older history cursor (ADR-0029, ADR-0030).
 */
import type { BandcampSession, ListWalk, OnDocument } from '../bandcamp/session';
import { parseFeedUpdates } from '../domain/parse';
import type { ParsedFeedUpdates } from '../domain/types';
import { parseReleasePage } from '../domain/parseReleasePage';
import { type BandcampAnswer, type BandcampDocument, type Identity, onBandcampHost, originOf, refusedOrDown } from '../bandcamp/wire';
import { COLLECTION_ITEMS_ENDPOINT, FEED_UPDATES_ENDPOINT, type ReleaseKey } from '../domain/endpoints';
import { DAY_MS } from '../lib/time';
import type { DueRelease, OwedTrackPage } from '../store/enrichment';
import { backedOff, booked } from './backoff';
import { elapsed, GATHER_INTERVAL_MS } from './cadence';
import { complete as listComplete, ForeignFanError, type Collection, type GatherFailure, type GatherSink, type GatherState, type ListStatus, type StorySample, type WalkState } from './sink';

export type GatherSession = Pick<
  BandcampSession,
  | 'probeIdentity'
  | 'pokeFeedPage'
  | 'fetchFeedUpdates'
  | 'fetchFollowingBands'
  | 'fetchCollectionPage'
  | 'fetchWishlistItems'
  | 'fetchBandDetails'
  | 'fetchReleasePage'
>;

export type GatherReason = 'open' | 'refresh' | 'timer' | 'background';

export type Batch = { phase: 'dating' | 'sweeping'; done: number; total: number };

export type GatherOptions = {
  /** A foreground turn yields at its next request boundary to a pull during history. */
  readonly yieldToPull?: () => boolean;
  /** A manual head check, or the continuation immediately after it. */
  readonly mode?: 'recent' | 'resume';
  readonly digestPriority?: 'fresh' | 'urgent' | 'final';
  readonly onBatch?: (batch: Batch) => void;
  readonly now: () => number;
  readonly reason: GatherReason;
  readonly budgetMs: number;
  /** Only the first turn of a pull gets a priority probe and may retry incomplete lists. */
  readonly freshPull?: boolean;
  /** Ends the turn at its next step, with any request on the wire withdrawn. */
  readonly signal?: AbortSignal;
  /** The pause before the feed's one retry; a timer unless a test passes its own clock. */
  readonly wait?: (ms: number) => Promise<void>;
};

export type TurnOutcome = 'done' | 'out_of_budget' | 'paused' | 'failed';

/** The request whose answer failed the turn. */
export type FailedStep = 'probe' | 'feed_poke' | 'feed_page' | 'depth_probe';

export type TurnSummary = {
  readonly reason: GatherReason;
  readonly outcome: TurnOutcome;
  readonly walkPending: boolean;
  /** A failed turn's `lastStatus`: the status of the Bandcamp error that ended it, 0 when none explains it; else null. */
  readonly status: number | null;
  /** A failed turn's request; null for any other turn, or one the store ended. */
  readonly failedStep: FailedStep | null;
  /** Whether a feed request was asked again after the probe said signed in. */
  readonly feedRetried: boolean;
};

/** Feed pages between folds. */
export const PAGES_PER_BATCH = 5;
/** A poll still short of what the store holds after this many pages goes on as a walk. */
export const POLL_MAX_PAGES = 10;
export const LIST_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const SWEEP_TURN_MAX = 12;
/** Due Pages swept before the feed while the first walk is pending; the rest of `SWEEP_TURN_MAX` follows the feed. */
export const PRE_WALK_SWEEP = 6;
/** Release pages per turn while the first walk is pending, and once it is done. */
export const RELEASE_PAGES_WALKING = 5;
export const RELEASE_PAGES_CAUGHT_UP = 25;
/** Held back from the walk per queued release page: the pacing gap and a slow answer. */
export const RELEASE_PAGE_RESERVE_MS = 2_000;
/** 2008-01-01 UTC, before Bandcamp's feed existed: the depth probe starts from it and no walk goes past it. */
export const DEPTH_PROBE_LOWER = 1199145600;
/** The depth probe: requests per first walk and how close it gets. */
export const DEPTH_PROBE_MAX = 8;
export const DEPTH_PROBE_RESOLUTION_S = 30 * 24 * 60 * 60;
/** The walk's own last pages its rate at the cursor is read over. */
export const RATE_PAGES = 5;
/** The pause before a feed request is asked again: time for the snapshot the poke asked for (unconfirmed). */
export const FEED_RETRY_AFTER_MS = 5_000;

type Ctx = {
  readonly digestPriority: GatherOptions['digestPriority'];
  readonly yieldToPull: GatherOptions['yieldToPull'];
  readonly mode: GatherOptions['mode'];
  readonly onBatch: GatherOptions['onBatch'];
  readonly session: GatherSession;
  readonly sink: GatherSink;
  readonly now: () => number;
  readonly reason: GatherReason;
  readonly signal: AbortSignal | undefined;
  readonly budgetMs: number;
  readonly freshPull: boolean;
  deadline: number;
  /** When this turn's last feed answer landed: `lastSuccessAt` once the feed step ends `done` or `pending`. */
  feedReadAt: number | null;
  readonly wait: (ms: number) => Promise<void>;
  rechecked: boolean;
  feedRetried: boolean;
  failedStep: FailedStep | null;
};

type Step = 'go' | 'paused' | 'unreachable';
type FeedEnd = 'done' | 'pending' | 'error' | Exclude<Step, 'go'>;

let turnInFlight: Promise<TurnSummary> | null = null;

/** One turn at a time; a second caller shares the turn already running. */
export function runGatherTurn(
  session: GatherSession,
  sink: GatherSink,
  options: GatherOptions,
): Promise<TurnSummary> {
  if (turnInFlight !== null) return turnInFlight;
  turnInFlight = turn(session, sink, options).finally(() => {
    turnInFlight = null;
  });
  return turnInFlight;
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, signal?.aborted === true ? 0 : ms);
    signal?.addEventListener('abort', () => resolve());
  });
}

async function turn(session: GatherSession, sink: GatherSink, options: GatherOptions): Promise<TurnSummary> {
  const ctx: Ctx = {
    digestPriority: options.reason === 'background' ? options.digestPriority : undefined,
    yieldToPull: options.yieldToPull,
    mode: options.mode,
    onBatch: options.onBatch,
    session,
    sink,
    now: options.now,
    reason: options.reason,
    signal: options.signal,
    budgetMs: options.budgetMs,
    freshPull: options.freshPull ?? options.reason === 'refresh',
    deadline: options.now() + options.budgetMs,
    feedReadAt: null,
    wait: options.wait ?? ((ms) => pause(ms, options.signal)),
    rechecked: false,
    feedRetried: false,
    failedStep: null,
  };
  let summary: TurnSummary;
  try {
    const outcome = await gather(ctx);
    // A pull splits one turn into three. Leave the library-wide count to the
    // continuation so it does not run on both sides of the head request.
    const handoff = (ctx.mode === 'recent' && outcome === 'done') ||
      (ctx.yieldToPull?.() && (outcome === 'out_of_budget' || outcome === 'done'));
    const skipCount = ctx.reason === 'background' && (ctx.digestPriority === 'final' || outOfBudget(ctx));
    const counts = handoff || skipCount ? null : await sink.readReleaseDateCounts();
    const after = await sink.readGatherState();
    summary = {
      reason: options.reason,
      outcome,
      walkPending: !after.initialWalkDone || after.repair !== null || (await sink.readWalk()) !== null,
      status: outcome === 'failed' ? after.lastStatus : null,
      failedStep: outcome === 'failed' ? ctx.failedStep : null,
      feedRetried: ctx.feedRetried,
    };
    await sink.patchGatherState(counts
      ? { phase: 'idle', releasesDated: counts.dated, releasesUndated: counts.undated }
      : { phase: 'idle' });
  } catch (error) {
    // The sink threw: a store message, never a Bandcamp body (the session returns values).
    console.warn('gather turn stopped on the store:', error instanceof Error ? error.message : String(error));
    await sink.patchGatherState({ lastError: 'store_error', lastStatus: null, phase: 'idle' }).catch(() => undefined);
    summary = { reason: options.reason, outcome: 'failed', walkPending: false, status: null, failedStep: null, feedRetried: ctx.feedRetried };
  }
  return summary;
}

/**
 * A foreground turn frozen by iOS may restart its budget on return. A background wake has a fixed deadline.
 * `reserveMs` ends a step early, keeping that much for the steps after it.
 */
function outOfBudget(ctx: Ctx, reserveMs = 0): boolean {
  if (ctx.signal?.aborted === true || ctx.yieldToPull?.()) return true;
  const at = ctx.now();
  if (ctx.reason !== 'background' && at - ctx.deadline > ctx.budgetMs) ctx.deadline = at + ctx.budgetMs;
  return at >= ctx.deadline - reserveMs;
}

async function note(ctx: Ctx, failure: GatherFailure, status: number | null = null): Promise<void> {
  await ctx.sink.patchGatherState({ lastError: failure, lastStatus: status });
}

type Refusal = Exclude<BandcampAnswer<unknown>, { kind: 'ok' }>;

/** One line per answer that is not ok, for device checks: its kind and status, never a header or a body (ADR-0003). */
function warnAnswer(what: string, answer: Refusal): void {
  console.warn(`${what} answered ${answer.kind}${answer.kind === 'error' ? ` ${answer.status}` : ''}`);
}

function withdrawn(ctx: Ctx, answer: Refusal): boolean {
  return answer.kind === 'unreachable' && ctx.signal?.aborted === true;
}

async function probeIdentity(ctx: Ctx, press = false): Promise<BandcampAnswer<Identity>> {
  return booked(ctx, 'feed', await ctx.session.probeIdentity({ signal: ctx.signal, press }));
}

/** `step` names a request whose failure fails the turn; the lists' failures do not. */
async function settle(ctx: Ctx, what: string, answer: Refusal, step?: FailedStep): Promise<FeedEnd> {
  if (withdrawn(ctx, answer)) {
    await ctx.sink.patchGatherState({ lastError: null, lastStatus: null });
    return 'pending';
  }
  warnAnswer(what, answer);
  if (answer.kind === 'logged_out') {
    await ctx.sink.patchGatherState({ pausedReason: 'logged_out' });
    return 'paused';
  }
  if (step !== undefined) ctx.failedStep = step;
  if (answer.kind === 'unreachable') {
    await note(ctx, 'bandcamp_unreachable');
    return 'unreachable';
  }
  await note(ctx, 'bandcamp_error', answer.status);
  return 'error';
}

/**
 * Not a page and not a refusal: a body that is not JSON, which the session reads as signed out, or a status other than
 * a 403, 429 or 5xx. A dead session answers the feed with a bare 400.
 */
function suspect(answer: BandcampAnswer<unknown>): answer is Refusal {
  return answer.kind === 'logged_out' || (answer.kind === 'error' && !refusedOrDown(answer.status));
}

/** A suspect answer the probe did not explain is Bandcamp's error; 0 when no HTTP status explains it (ADR-0003). */
function unexplained(answer: Refusal): Refusal {
  return answer.kind === 'logged_out' ? { kind: 'error', status: 0 } : answer;
}

/**
 * A feed request asked through the probe: a suspect answer asks the probe, so only the probe
 * pauses a turn as signed out; signed in, the request is asked once more after FEED_RETRY_AFTER_MS. Once per turn, so a
 * turn adds at most two requests; a refusal is never asked again (ADR-0017).
 */
async function askFeed<T>(ctx: Ctx, request: () => Promise<BandcampAnswer<T>>): Promise<BandcampAnswer<T>> {
  const ask = async () => booked(ctx, 'feed', await request());
  const answer = await ask();
  if (!suspect(answer)) return answer;
  if (ctx.rechecked) return unexplained(answer);
  ctx.rechecked = true;
  warnAnswer('feed request before the recheck', answer);
  if (ctx.reason === 'background' && outOfBudget(ctx)) return unexplained(answer);
  const probe = await probeIdentity(ctx);
  if (probe.kind !== 'ok') return probe;
  if (ctx.reason === 'background' && outOfBudget(ctx, FEED_RETRY_AFTER_MS)) return unexplained(answer);
  await ctx.wait(FEED_RETRY_AFTER_MS);
  if (ctx.reason === 'background' && outOfBudget(ctx)) return unexplained(answer);
  ctx.feedRetried = true;
  const again = await ask();
  return suspect(again) ? unexplained(again) : again;
}

async function store(ctx: Ctx, doc: BandcampDocument): Promise<void> {
  await ctx.sink.putRaw(doc);
  // The walk's pages and the depth probe's answers share the endpoint; the poke's page does not.
  if (doc.endpoint === FEED_UPDATES_ENDPOINT) ctx.feedReadAt = ctx.now();
}

async function gather(ctx: Ctx): Promise<TurnOutcome> {
  const { sink } = ctx;
  const before = await sink.readGatherState();
  await sink.patchGatherState({ lastTurnAt: ctx.now(), phase: 'probing' });

  const probe = await probeIdentity(ctx, ctx.freshPull);
  if (probe.kind === 'logged_out') {
    // The probe answered, so no failure stands; `gather_finished` reads `lastError` as this turn's.
    await sink.patchGatherState({
      pausedReason: before.identity === null ? 'not_connected' : 'logged_out',
      lastError: null,
      lastStatus: null,
    });
    return 'paused';
  }
  if (probe.kind !== 'ok') {
    // A turn nobody answered leaves the next open due.
    if (probe.kind === 'unreachable') await sink.patchGatherState({ lastTurnAt: before.lastTurnAt });
    return (await settle(ctx, 'probe', probe, 'probe')) === 'pending' ? 'out_of_budget' : 'failed';
  }

  const identity = probe.value;
  const otherFan = before.identity !== null && before.identity.fanId !== identity.fanId;
  try {
    await sink.patchGatherState({
      identity,
      pausedReason: null,
      lastError: null,
      lastStatus: null,
      // A different Fan signed in: nothing gathered for the last one speaks for this one.
      ...(otherFan
        ? { initialWalkDone: false, storiesSoFar: 0, newestStoryDate: null,
          followsFetchedAt: null, followsAskedAt: null, followsStatus: 'pending',
          wishlistFetchedAt: null, wishlistAskedAt: null, wishlistStatus: 'pending' }
        : {}),
    });
  } catch (error) {
    if (!(error instanceof ForeignFanError)) throw error;
    // The sink has paused the store as logged out, so the signed-out notice asks for this store's Fan again.
    await note(ctx, 'other_fan');
    return 'paused';
  }

  if (ctx.mode === 'recent') return recentFeed(ctx, identity);
  const state = await sink.readGatherState();
  const held = await sink.readWalk();
  const walkPending = !state.initialWalkDone || held?.kind === 'feed_walk';
  // Recover a missing follow list before a long or failed poll can strand the picker (ADR-0031).
  // Once complete, routine follow refreshes keep their usual place after the poll.
  const priority = ctx.reason === 'background' && (!state.initialWalkDone || ctx.digestPriority !== undefined);
  const recover = (state.initialWalkDone || priority) && !listComplete(state.followsStatus);
  const headReserve = priority ? 2 * RELEASE_PAGE_RESERVE_MS : 0;
  if (recover && (await runFollows(ctx, identity, state, undefined, headReserve)) === 'paused') return 'paused';
  const headOnly = priority && (!state.initialWalkDone || ctx.digestPriority !== 'fresh');
  // A new poll can use its first page for both jobs. A held cursor cannot (ADR-0029).
  if (headOnly || (priority && held && held.pagesDone > 0)) {
    if (outOfBudget(ctx)) return 'out_of_budget';
    const recent = await recentFeed(ctx, identity);
    if (recent !== 'done') return recent;
    if (outOfBudget(ctx)) return 'out_of_budget';
    if (headOnly) {
      const quota = ctx.digestPriority === 'final' ? 1 : ctx.digestPriority === 'urgent' ? PRE_WALK_SWEEP : SWEEP_TURN_MAX;
      await runSweep(ctx, quota);
      return outOfBudget(ctx) ? 'out_of_budget' : 'done';
    }
    // Only the resumed poll can update lastSuccessAt for recovery after a sign-out.
    ctx.feedReadAt = null;
  }
  const firstCollection = state.collection?.fetchedAt == null;
  if (state.initialWalkDone && firstCollection) await runCollection(ctx, identity, state);
  let swept = 0;
  if (walkPending && !priority) {
    const firstCatalog = async () => {
      if (!outOfBudget(ctx)) swept = await runSweep(ctx, 1);
    };
    if ((await runLists(ctx, identity, recover, firstCatalog)) === 'paused') return 'paused';
    if (!outOfBudget(ctx)) swept += await runSweep(ctx, PRE_WALK_SWEEP - swept);
  }

  // A poll is a few pages, so only a walk, which spends the whole budget, holds time back for release pages.
  const dating = walkPending ? RELEASE_PAGES_WALKING : RELEASE_PAGES_CAUGHT_UP;
  const queued = walkPending && !priority
    ? Math.min(dating, new Set((await releasePageQueues(ctx, dating)).flat().map((page) => `${page.key.itemType}:${page.key.itemId}`)).size)
    : 0;
  // The head was just read. Resume an interrupted poll or first walk at its
  // cursor, but go directly back to the remaining lists, dates or history repair.
  const resumeReads = ctx.mode === 'resume' && state.initialWalkDone && held === null;
  const feed = resumeReads ? 'done' : await runFeed(ctx, identity, queued * RELEASE_PAGE_RESERVE_MS);
  if (feed === 'paused') return 'paused';
  if (feed === 'unreachable' || feed === 'error') return 'failed';
  if (ctx.feedReadAt !== null) await sink.patchGatherState({ lastSuccessAt: ctx.feedReadAt });

  if (priority && !outOfBudget(ctx)) await runSweep(ctx, SWEEP_TURN_MAX);
  if (!walkPending && (await runLists(ctx, identity, recover)) === 'paused') return 'paused';
  if (state.initialWalkDone && !firstCollection) await runCollection(ctx, identity, state);
  if (!priority && !outOfBudget(ctx)) await runReleasePages(ctx, state.repair === null ? dating : RELEASE_PAGES_WALKING);
  if (!priority && !outOfBudget(ctx)) await runSweep(ctx, SWEEP_TURN_MAX - swept);
  if (state.repair !== null && feed === 'done') {
    // The current poll gets first use of every wake. History never advances its high-water mark.
    const history = await runFeed(ctx, identity, 0, state.repair);
    if (history === 'paused') return 'paused';
    if (history !== 'done') return history === 'pending' ? 'out_of_budget' : 'failed';
  }
  return feed === 'pending' || outOfBudget(ctx) ? 'out_of_budget' : 'done';
}

// Read the head once without writing either cursor or advancing the high-water mark.
// The next complete poll must still cover any gap below this page (ADR-0030).
async function recentFeed(ctx: Ctx, identity: Identity): Promise<TurnOutcome> {
  const { sink, session } = ctx;
  const refuse = async (answer: Refusal, step: FailedStep): Promise<TurnOutcome> => {
    const end = await settle(ctx, 'recent feed', answer, step);
    return end === 'paused' ? 'paused' : end === 'pending' ? 'out_of_budget' : 'failed';
  };
  await sink.patchGatherState({ phase: 'walking' });
  const username = identity.username;
  if (username !== null) {
    const poke = await askFeed(ctx, () => session.pokeFeedPage(username, ctx.signal));
    if (poke.kind !== 'ok') return refuse(poke, 'feed_poke');
    await store(ctx, poke.value);
  }
  if (outOfBudget(ctx)) return 'out_of_budget';
  const cursor = Math.floor(ctx.now() / 1000);
  const page = await askFeed(ctx, () => session.fetchFeedUpdates(identity.fanId, cursor, ctx.signal));
  if (page.kind !== 'ok') return refuse(page, 'feed_page');
  await store(ctx, page.value.document);
  await sink.afterDocuments();
  await checkHead(ctx, page.value.document);
  return 'done';
}

async function checkHead(ctx: Ctx, document: BandcampDocument) {
  const manual = ctx.mode === 'recent';
  if (ctx.feedReadAt !== null) await ctx.sink.patchGatherState({
    recentHeadAt: ctx.feedReadAt, ...(manual ? { lastSuccessAt: ctx.feedReadAt } : {}),
  });
  if (outOfBudget(ctx)) return;
  const head = parseFeedUpdates(document.payload);
  if (!manual || head.releases.length) {
    await runReleasePages(ctx, manual ? RELEASE_PAGES_CAUGHT_UP : RELEASE_PAGES_WALKING, head);
  }
}

function planWalk(state: GatherState, identity: Identity, nowMs: number): WalkState {
  const walk = !state.initialWalkDone;
  return {
    kind: walk ? 'feed_walk' : 'feed_poll',
    fanId: identity.fanId,
    username: identity.username,
    olderThan: Math.floor(nowMs / 1000),
    pagesDone: 0,
    dedupedRun: 0,
    maxPages: Number.MAX_SAFE_INTEGER,
    poked: false,
    startedAt: nowMs,
    sinceTs: walk ? null : state.newestStoryDate,
    newestSeen: null,
    // A poll never probes.
    probed: !walk,
    floor: null,
    probeOldest: [],
    samples: [],
    recent: [],
  };
}

function sampleOf(count: number, oldest: number | null, newest: number | null): StorySample | null {
  return count > 0 && oldest !== null && newest !== null ? { newest, oldest, count } : null;
}

async function runFeed(ctx: Ctx, identity: Identity, reserveMs: number, repair: WalkState | null = null): Promise<FeedEnd> {
  const { session, sink } = ctx;
  const state = await sink.readGatherState();
  const held = await sink.readWalk();
  // A poll cut before its first page starts over from now, or it would miss every Story since.
  const resumed = held?.kind === 'feed_poll' && held.pagesDone === 0 ? null : held;
  let walk = repair ?? (resumed !== null && resumed.fanId === identity.fanId ? resumed : planWalk(state, identity, ctx.now()));
  const history = repair !== null;
  const save = (next: WalkState) => history ? sink.patchGatherState({ repair: next }) : sink.writeWalk(next);
  const catchingUp = !state.initialWalkDone;
  // A first walk probed before the walk kept samples reads them once from the answers the probe landed.
  if (walk.kind === 'feed_walk' && walk.samples === undefined) {
    walk = { ...walk, samples: await sink.readFeedSamples(walk.startedAt, walk.olderThan) };
  }
  let storiesSoFar = resumed === null ? 0 : walk.storiesSoFar ?? state.storiesSoFar;
  if (catchingUp) walk = { ...walk, storiesSoFar };

  await save(walk);
  await sink.patchGatherState({ phase: 'walking', ...(catchingUp ? { storiesSoFar } : {}) });

  if (!walk.poked) {
    if (walk.username !== null) {
      if (outOfBudget(ctx, reserveMs)) return 'pending';
      const username = walk.username;
      const poke = await askFeed(ctx, () => session.pokeFeedPage(username, ctx.signal));
      if (poke.kind !== 'ok') return await settle(ctx, 'feed poke', poke, 'feed_poke');
      await store(ctx, poke.value);
    }
    walk = { ...walk, poked: true };
    await save(walk);
  }

  let sinceFold = 0;
  for (;;) {
    // Show the newest page before estimating history. Resume a probe already begun by an earlier build.
    if ((walk.pagesDone > 0 || (walk.probeChecks ?? 0) > 0) && !walk.probed && walk.kind === 'feed_walk') {
      if (outOfBudget(ctx, reserveMs)) return 'pending';
      const probed = await probeDepth(ctx, walk, reserveMs, save);
      if (typeof probed === 'string') return probed;
      walk = probed;
    }
    // A poll capped short of what we hold keeps walking, so it leaves no gap (audit B1).
    if (walk.kind === 'feed_poll' && walk.pagesDone >= POLL_MAX_PAGES) {
      walk = { ...walk, kind: 'feed_walk' };
      await save(walk);
    }
    if (outOfBudget(ctx, reserveMs)) {
      await sink.afterDocuments();
      return 'pending';
    }

    const { fanId, olderThan } = walk;
    const page = await askFeed(ctx, () => session.fetchFeedUpdates(fanId, olderThan, ctx.signal));
    if (page.kind !== 'ok') {
      await sink.afterDocuments();
      return await settle(ctx, 'feed page', page, 'feed_page');
    }

    const { entryCount, oldestStoryDate: oldest, newestStoryDate } = page.value;
    await store(ctx, page.value.document);
    if (!history && resumed === null && walk.pagesDone === 0 && ctx.feedReadAt !== null) {
      if (ctx.digestPriority === 'fresh') {
        await sink.afterDocuments();
        await checkHead(ctx, page.value.document);
        await sink.patchGatherState({ phase: 'walking' });
      } else await sink.patchGatherState({ recentHeadAt: ctx.feedReadAt });
    }
    // Depth probes and independent head reads can have stored any number of consecutive pages.
    // Count each descending step at its cursor, even when its document repeats (ADR-0030).
    if (catchingUp && entryCount > 0 && (oldest === null || oldest < walk.olderThan)) {
      storiesSoFar += entryCount;
      walk = { ...walk, storiesSoFar };
      await sink.patchGatherState({ storiesSoFar });
    }

    const sample = sampleOf(entryCount, oldest, newestStoryDate);
    walk = {
      ...walk,
      ...(sample === null ? {} : { recent: [...(walk.recent ?? []), sample].slice(-RATE_PAGES) }),
      pagesDone: walk.pagesDone + 1,
      ...(history ? { recovered: (walk.recovered ?? 0) + entryCount } : {}),
      newestSeen:
        newestStoryDate === null ? walk.newestSeen : Math.max(walk.newestSeen ?? newestStoryDate, newestStoryDate),
    };

    const reachedKnown =
      // Nothing left down there, or no cursor to ask the next page with.
      entryCount === 0 ||
      oldest === null ||
      // Bandcamp replayed the same window; following it never ends. Nor would a feed that goes on past its own start.
      oldest >= walk.olderThan ||
      oldest <= DEPTH_PROBE_LOWER ||
      // Older than the newest Story a finished walk reached (server feed.ts, stop condition 3).
      (walk.sinceTs !== null && oldest <= walk.sinceTs);
    if (oldest === null || reachedKnown) {
      if (history) {
        await sink.afterDocuments();
        await sink.patchGatherState({ repair: null });
        return 'done';
      }
      await save(walk);
      return await finishWalk(ctx, walk);
    }

    walk = { ...walk, olderThan: oldest };
    await save(walk);
    sinceFold += 1;
    if ((catchingUp && walk.pagesDone === 1) || sinceFold >= PAGES_PER_BATCH) {
      sinceFold = 0;
      await sink.afterDocuments();
    }
  }
}

/**
 * The depth probe: the feed carries no total, but `older_than` takes any time, so a binary search from
 * DEPTH_PROBE_LOWER to the cursor finds the oldest Story within DEPTH_PROBE_RESOLUTION_S; answers land raw (ADR-0004)
 * and are kept as fill samples, leaving count and cursor to the walk. The budget, a signed-out answer or a Bandcamp
 * error (which fails the turn, ADR-0017) cut it short with the bounds kept, so the next turn searches on.
 */
async function probeDepth(ctx: Ctx, walk: WalkState, reserveMs: number, save: (step: WalkState) => Promise<void>): Promise<WalkState | FeedEnd> {
  let lo = walk.probeLower ?? DEPTH_PROBE_LOWER;
  let known = walk.floor;
  const probeOldest = [...walk.probeOldest];
  const samples = [...(walk.samples ?? [])];
  let stored = false;
  let cut: 'budget' | Refusal | null = null;

  const wide = () => (known ?? walk.olderThan) - lo > DEPTH_PROBE_RESOLUTION_S;
  let probeChecks = walk.probeChecks ?? probeOldest.length;
  const checkpoint = (probed: boolean): WalkState => ({ ...walk, probed, probeChecks, floor: known, probeOldest: [...probeOldest], samples: [...samples], probeLower: lo });
  while (probeChecks < DEPTH_PROBE_MAX && wide()) {
    if (outOfBudget(ctx, reserveMs)) {
      cut = 'budget';
      break;
    }
    const cursor = Math.floor((lo + (known ?? walk.olderThan)) / 2);
    const answer = await askFeed(ctx, () => ctx.session.fetchFeedUpdates(walk.fanId, cursor, ctx.signal));
    if (answer.kind === 'logged_out' || answer.kind === 'error') {
      cut = answer;
      break;
    }
    // An offline phone fails the walk's first page too, which is where the turn notes it.
    if (answer.kind !== 'ok') {
      warnAnswer('depth probe', answer);
      break;
    }

    await store(ctx, answer.value.document);
    stored = true;
    const { entryCount, oldestStoryDate: oldest, newestStoryDate } = answer.value;
    if (entryCount === 0) lo = cursor;
    else if (oldest !== null && oldest < cursor) {
      known = Math.min(known ?? oldest, oldest);
      probeOldest.push(oldest);
      const sample = sampleOf(entryCount, oldest, newestStoryDate);
      if (sample !== null) samples.push(sample);
    } else break;
    probeChecks += 1;
    await save(checkpoint(false));
  }

  const probed = checkpoint(cut === null);
  await save(probed);
  if (stored) await ctx.sink.afterDocuments();
  if (cut !== null && cut !== 'budget') return await settle(ctx, 'depth probe', cut, 'depth_probe');
  return probed;
}

async function finishWalk(ctx: Ctx, walk: WalkState): Promise<FeedEnd> {
  const state = await ctx.sink.readGatherState();
  const newest =
    walk.newestSeen === null
      ? state.newestStoryDate
      : Math.max(state.newestStoryDate ?? walk.newestSeen, walk.newestSeen);
  await ctx.sink.writeWalk(null);
  await ctx.sink.patchGatherState({ initialWalkDone: true, newestStoryDate: newest });
  await ctx.sink.afterDocuments();
  return 'done';
}

/** Incomplete reads stay due, with automatic attempts spaced by the gather cadence. */
function listDue(ctx: Ctx, fetchedAt: number | null, askedAt: number | null): boolean {
  return elapsed(fetchedAt, ctx.now(), LIST_INTERVAL_MS) &&
    (ctx.freshPull || elapsed(askedAt, ctx.now(), GATHER_INTERVAL_MS));
}

/** Publish the first batch before paging. Only a complete snapshot can attest to an empty list (ADR-0031). */
async function runList(
  ctx: Ctx, list: 'wishlist' | 'follows', fetchList: (receive: OnDocument) => Promise<BandcampAnswer<ListWalk>>,
  afterFirst?: () => Promise<void>,
): Promise<Step> {
  const { sink } = ctx;
  let pages = 0;
  const answer = await fetchList(async (doc) => {
    await store(ctx, doc);
    pages += 1;
    if (pages !== 1 || !afterFirst) return;
    await sink.patchGatherState(list === 'wishlist' ? { wishlistStatus: 'incomplete' } : { followsStatus: 'incomplete' });
    await sink.afterDocuments();
    await afterFirst();
  });
  if (pages > (afterFirst ? 1 : 0)) await sink.afterDocuments();

  let status: ListStatus;
  if (answer.kind !== 'ok') {
    const end = await settle(ctx, list === 'wishlist' ? 'wishlist walk' : list, answer);
    if (end === 'paused') return end;
    status = pages > 0 ? 'incomplete' : 'failed';
  } else {
    status = !answer.value.complete ? 'incomplete' : answer.value.seen === 0 ? 'complete-empty' : 'complete';
  }
  const at = ctx.now();
  const complete = status === 'complete' || status === 'complete-empty';
  await sink.patchGatherState(list === 'wishlist'
    ? { wishlistStatus: status, wishlistAskedAt: at, ...(complete ? { wishlistFetchedAt: at } : {}) }
    : { followsStatus: status, followsAskedAt: at, ...(complete ? { followsFetchedAt: at } : {}) });
  return answer.kind === 'unreachable' ? 'unreachable' : 'go';
}

// Foreground only. Publish the initial pages as they arrive. Later reads replace the list only at the end (ADR-0031).
async function runCollection(ctx: Ctx, { fanId }: Identity, state: GatherState) {
  if (ctx.reason === 'background' || outOfBudget(ctx)) return;
  const previous = state.collection?.fanId === fanId ? state.collection : null;
  if (previous && (!elapsed(previous.fetchedAt, ctx.now(), DAY_MS) ||
      (!ctx.freshPull && !elapsed(previous.askedAt, ctx.now(), GATHER_INTERVAL_MS)))) return;
  if (backedOff(await ctx.sink.readBackoff('collection'), ctx.now())) return;
  let index: Collection = previous ?? { fanId, askedAt: ctx.now(), fetchedAt: null, next: null, pending: [], published: [] };
  for (let page = 0; page < 2 && !outOfBudget(ctx); page += 1) {
    const answer = await booked(ctx, 'collection', await ctx.session.fetchCollectionPage(fanId, index.next, ctx.signal));
    const at = ctx.now();
    if (answer.kind !== 'ok') {
      await ctx.sink.patchGatherState({ collection: { ...index, askedAt: at } });
      break;
    }
    const { purchases, next } = answer.value;
    const { id } = await ctx.sink.putRaw({
      endpoint: COLLECTION_ITEMS_ENDPOINT, payload: { fanId, purchases }, fetchedAt: new Date(at).toISOString(),
    });
    // A looping continuation cannot grow the stored page list indefinitely.
    if (next !== null && index.pending.includes(id)) {
      await ctx.sink.patchGatherState({ collection: { ...index, askedAt: at, pending: [], next: null } });
      break;
    }
    const pages = [...index.pending, id];
    index = next === null
      ? { fanId, askedAt: at, fetchedAt: at, published: pages, pending: [], next }
      : { ...index, askedAt: at, pending: pages, next };
    await ctx.sink.patchGatherState({ collection: index });
    if (next === null) break;
  }
}

async function runFollows(ctx: Ctx, identity: Identity, state: GatherState, firstCatalog?: () => Promise<void>, reserveMs = 0): Promise<Step> {
  const { fanId, username } = identity;
  const fetchedAt = listComplete(state.followsStatus) ? state.followsFetchedAt : null;
  if (!username || !listDue(ctx, fetchedAt, state.followsAskedAt) || outOfBudget(ctx)) return 'go';
  await ctx.sink.patchGatherState({ phase: 'lists' });
  return runList(ctx, 'follows', (receive) => ctx.session.fetchFollowingBands(fanId, username, receive, ctx.signal, () => !outOfBudget(ctx, reserveMs)),
    !state.initialWalkDone && state.followsFetchedAt === null ? async () => {
      await firstCatalog?.();
      await ctx.sink.patchGatherState({ phase: 'lists' });
    } : undefined);
}

async function runLists(ctx: Ctx, identity: Identity, checkedFollows: boolean, firstCatalog?: () => Promise<void>): Promise<Step> {
  const { session, sink } = ctx;
  const { fanId } = identity;
  const state = await sink.readGatherState();
  const canContinue = () => !outOfBudget(ctx);
  await sink.patchGatherState({ phase: 'lists' });

  const follows = async () => {
    if (checkedFollows) return;
    checkedFollows = true;
    await runFollows(ctx, identity, state, firstCatalog);
    if (!state.initialWalkDone) await runCollection(ctx, identity, state);
  };

  if (listDue(ctx, state.wishlistFetchedAt, state.wishlistAskedAt) && canContinue()) {
    const step = await runList(ctx, 'wishlist', (receive) => session.fetchWishlistItems(fanId, receive, ctx.signal, canContinue),
      !state.initialWalkDone && state.wishlistFetchedAt === null ? follows : undefined);
    if (step !== 'go') return step;
  }
  await follows();
  return 'go';
}

function namesReleaseDate(payload: unknown): boolean {
  try {
    return parseReleasePage(payload).releaseDate !== null;
  } catch {
    return false;
  }
}

/**
 * Books a refused answer. A page's own 4xx counts against it, and so does a label's own domain that is down, or its page
 * would head every pass; on Bandcamp's hosts an offline phone, a 429 or a 5xx says nothing about the page.
 */
async function refused(ctx: Ctx, what: string, url: string, key: ReleaseKey, answer: Refusal): Promise<void> {
  const down = answer.kind !== 'error' || answer.status >= 500;
  if (down ? !onBandcampHost(url) : answer.status !== 429) await ctx.sink.markReleasePageAttempt(key, 'failed', ctx.now());
  warnAnswer(what, answer);
}

/** One public page, stored before anything reads it and booked in the attempts; `refused` ends the pass. */
async function readPublicPage(ctx: Ctx, what: string, url: string, key: ReleaseKey): Promise<BandcampDocument | 'none' | 'refused'> {
  const answer = await ctx.session.fetchReleasePage(url, key, { signal: ctx.signal, putRaw: (doc) => ctx.sink.putRaw(doc) });
  if (answer.kind === 'aborted') return 'refused';
  await booked(ctx, 'release_page', answer);
  if (answer.kind !== 'ok') {
    await refused(ctx, what, url, key, answer);
    return 'refused';
  }
  const page = answer.value;
  if (page.kind !== 'page') {
    await ctx.sink.markReleasePageAttempt(key, page.kind, ctx.now());
    return 'none';
  }
  await store(ctx, page.document);
  await ctx.sink.markReleasePageAttempt(key, namesReleaseDate(page.document.payload) ? 'dated' : 'undated', ctx.now());
  return page.document;
}

/** A page due this pass, addressed by the source's URL or Track path. */
type DuePage = { readonly what: 'release page' | 'track page' | 'reminder check'; readonly url: string; readonly key: ReleaseKey };
type ReleasePageQueues = [DuePage[], DuePage[], DuePage[], DuePage[]];

function release(due: DueRelease): DuePage {
  return { what: 'release page', url: due.url, key: { itemType: due.itemType, itemId: due.itemId } };
}

function tracks(owed: readonly OwedTrackPage[]): DuePage[] {
  return owed.flatMap((track) => {
    const origin = originOf(track.releaseUrl);
    const key: ReleaseKey = { itemType: track.itemType, itemId: track.itemId };
    return origin === null ? [] : [{ what: 'track page', url: `${origin}${track.path}`, key }];
  });
}

/** The same due queues govern the walk's reserved time and the bounded enrichment pass. */
async function releasePageQueues(ctx: Ctx, quota: number, head?: ParsedFeedUpdates): Promise<ReleasePageQueues> {
  if (backedOff(await ctx.sink.readBackoff('release_page'), ctx.now())) return [[], [], [], []];
  const keys = head?.releases;
  const announcements = head && ctx.reason === 'background'
    ? await ctx.sink.readHeadChecks(ctx.now(), quota, head.stories.filter((story) => story.storyType === 'new_release'))
    : [];
  const final = ctx.digestPriority === 'final';
  const undated = final ? [] : await ctx.sink.readUndatedReleases(ctx.now(), quota, keys);
  const owed = final || ctx.digestPriority === 'urgent' ? [] : await ctx.sink.readOwedTrackPages(ctx.now(), quota, undefined, keys);
  const upcoming = final ? [] : await ctx.sink.readUpcomingDue(ctx.now(), quota, undefined, keys);
  // A pull during history only dates the recent feed. The resumed queue handles reminders.
  const checks = ctx.mode === 'recent' ? [] : await ctx.sink.readReminderChecks(ctx.now());
  return [[...announcements, ...undated].map(release), tracks(owed), upcoming.map(release), checks.map((due) => ({ ...release(due), what: 'reminder check' }))];
}

/**
 * Up to `quota` public pages, rotating reminder checks, undated Releases, owed Drop Tracks and Upcoming Releases. Each page
 * lands and folds before newly owed Tracks or its due parent album enter their queues, so dependent work shares the
 * allowance without crowding out planned pages. The store's attempt book gates every dependency too. A page left by
 * quota or budget stays due next pass; one refused request ends the pass (ADR-0001).
 */
async function runReleasePages(ctx: Ctx, quota: number, head?: ParsedFeedUpdates): Promise<void> {
  const { sink } = ctx;
  const queues = await releasePageQueues(ctx, quota, head);
  if (queues.every((queue) => queue.length === 0)) return;
  await sink.patchGatherState({ phase: 'dating' });
  let asked = 0;
  let next = queues.length - 1;
  const requested = new Set<string>();
  const keyOf = (key: ReleaseKey): string => `${key.itemType}:${key.itemId}`;
  const enqueue = (queue: DuePage[], page: DuePage, first = false): void => {
    const key = keyOf(page.key);
    if (requested.has(key)) return;
    for (const held of queues) {
      const index = held.findIndex((pending) => keyOf(pending.key) === key);
      if (index < 0) continue;
      if (!first) return;
      // Fresh Track evidence promotes the existing parent using its current canonical due page.
      held.splice(index, 1);
    }
    if (first) queue.unshift(page);
    else queue.push(page);
  };

  while (asked < quota && !outOfBudget(ctx)) {
    let page: DuePage | undefined;
    for (let checked = 0; checked < queues.length && page === undefined; checked += 1) {
      const queue = queues[next] ?? [];
      next = (next + 1) % queues.length;
      while (page === undefined) {
        const candidate = queue.shift();
        if (candidate === undefined) break;
        if (!requested.has(keyOf(candidate.key))) page = candidate;
      }
    }
    if (page === undefined) break;
    if (page.what === 'reminder check') {
      const [current] = await sink.readReminderChecks(ctx.now(), page.key);
      if (!current) continue;
      page = { ...release(current), what: 'reminder check' };
    }
    if (outOfBudget(ctx)) break;
    // A response can add a parent or its tracks to the remaining work.
    const queued = new Set(queues.flat().map((entry) => keyOf(entry.key)).filter((key) => !requested.has(key)));
    queued.add(keyOf(page.key));
    ctx.onBatch?.({ phase: 'dating', done: asked, total: Math.min(quota, asked + queued.size) });
    requested.add(keyOf(page.key));
    asked += 1;
    const read = await readPublicPage(ctx, page.what, page.url, page.key);
    if (read === 'refused') break;
    if (read === 'none') continue;
    await sink.afterDocuments();
    if (ctx.digestPriority === 'final' || ctx.digestPriority === 'urgent') continue;
    if (page.key.itemType === 'a') {
      for (const track of tracks(await sink.readOwedTrackPages(ctx.now(), quota, page.key.itemId))) enqueue(queues[1], track);
    } else {
      let album: ReturnType<typeof parseReleasePage>['album'];
      try { album = parseReleasePage(read.payload).album; }
      catch { continue; }
      if (album === null || album.url === null || album.releaseDate === null) continue;
      for (const parent of await sink.readUpcomingDue(ctx.now(), 1, { itemType: 'a', itemId: album.itemId })) {
        enqueue(queues[2], release(parent), true);
      }
    }
  }
}

/** Up to `quota` due followed Pages; answers how many were asked. */
async function runSweep(ctx: Ctx, quota: number): Promise<number> {
  const { session, sink } = ctx;
  const waits = async () => backedOff(await sink.readBackoff('band_details'), ctx.now());
  if (quota <= 0 || (await waits())) return 0;
  await sink.patchGatherState({ phase: 'sweeping' });

  const due = await sink.readSweepDue(ctx.now(), quota);
  let wrote = false;
  let asked = 0;

  for (const bandId of due) {
    if (outOfBudget(ctx)) break;
    ctx.onBatch?.({ phase: 'sweeping', done: asked, total: due.length });
    asked += 1;
    const answer = await session.fetchBandDetails(bandId, ctx.signal);
    if (answer.kind !== 'ok' && withdrawn(ctx, answer)) break;
    const at = ctx.now();
    await booked(ctx, 'band_details', answer);

    if (answer.kind === 'ok') {
      if (answer.value.kind === 'details') {
        await store(ctx, answer.value.document);
        wrote = true;
      }
      await sink.markSwept(bandId, at, true);
      continue;
    }

    await sink.markSwept(bandId, at, false);
    if (answer.kind === 'unreachable') {
      await note(ctx, 'bandcamp_unreachable');
      break;
    }
    if (await waits()) {
      await note(ctx, 'bandcamp_error', answer.kind === 'error' ? answer.status : 0);
      break;
    }
  }
  if (wrote) await sink.afterDocuments();
  return asked;
}
