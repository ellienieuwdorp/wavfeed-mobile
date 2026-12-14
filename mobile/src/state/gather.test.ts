/// <reference types="node" />
/**
 * The real runner, turn, sink and store on a mocked clock. Feed pages cost ten seconds, an unreachable page a
 * minute. The rig advances retry waits and moves the foreground state supplied by test/register.mjs (ADR-0017).
 */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { followingBandsFirstPage, nrEntry, purchaseAt } from '../../test/fixtures';
import { FAN, feedAnswer, ok, PAGE_SIZE, START, stories, type Story } from '../../test/gatherRig';
import { openTestStore } from '../../test/nodeDb';
import type { FeedUpdatesPage, OnDocument } from '../bandcamp/session';
import type { BandcampAnswer, Identity } from '../bandcamp/wire';
import { loadDemo } from '../demo/demo';
import type { GatherState, WalkState } from '../fetcher/sink';
import { GATHER_INTERVAL_MS } from '../fetcher/cadence';
import type { GatherReason, GatherSession } from '../fetcher/turn';
import { deleteKv, readKv } from '../store/kv';
import { readCurated, readNewReleases } from '../store/queries';
import type { Tally } from '../tally/catalogue';
import { GATHER_KEY, patchGather, WALK_KEY } from './gatherSink';
import type { RunnerDeps } from './mountedScreens';

const stub = (source: string) => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './appState' && context.parentURL?.endsWith('/state/gather.ts')) return stub('export function useAppState() {}');
    return next(specifier, context);
  },
});
const { chainStopped, FAILED_RETRIES, readDue, runner, STALL_TURNS } = await import('./gather');
const { AppState: foreground } = (await import('react-native')) as { AppState: { currentState: string; heard?: (next: string) => void } };

const REQUEST_MS = 10_000;

let db: SQLiteDatabase;
let close: () => void;
let turns: number;
let identity: BandcampAnswer<Identity>;
let feed: Story[];
let feedPage: (olderThan: number) => BandcampAnswer<FeedUpdatesPage> | Promise<BandcampAnswer<FeedUpdatesPage>>;
/** Turns whose identity probe answers after a minute, so the budget is spent before the walk. */
let slowProbe: (turn: number) => boolean;
let tallies: Tally[];
/** `probe` per identity probe and `stopped:<value>` per `setStopped`, in order. */
let events: string[];
/** What a screen does when the store changed under it. */
let invalidated: () => void;
const stopped = () => events.filter((event) => event.startsWith('stopped:')).at(-1);

const at = (): string => new Date(Date.now()).toISOString();

function servedPage(olderThan: number, entryAt = purchaseAt): BandcampAnswer<FeedUpdatesPage> {
  const page = feed.filter((story) => story.at < olderThan).slice(0, PAGE_SIZE);
  return feedAnswer(page, at(), entryAt);
}

const session: GatherSession = {
  fetchCollectionPage: async () => ({ kind: 'ok', value: { purchases: {}, next: null } }),
  async probeIdentity() {
    turns += 1;
    events.push('probe');
    if (slowProbe(turns)) mock.timers.tick(60_000);
    return identity;
  },
  pokeFeedPage: async (username) => ok({ endpoint: 'fan_feed_page', payload: { url: `/${username}/feed`, status: 200, bytes: 0 }, fetchedAt: at() }),
  fetchWishlistItems: async () => ok({ pages: 0, seen: 0, complete: true }),
  fetchFollowingBands: async () => ok({ pages: 0, seen: 0, complete: true }),
  fetchBandDetails: async () => ({ kind: 'error', status: 429 }),
  async fetchFeedUpdates(_fanId, olderThan) {
    const answer = await feedPage(olderThan);
    mock.timers.tick(answer.kind === 'ok' ? REQUEST_MS : 60_000);
    return answer;
  },
  fetchReleasePage: async () => ({ kind: 'error', status: 503 }),
};

// The runner reaches only these; the session is the turn's slice of BandcampSession.
const app = (): RunnerDeps => ({
  db,
  session: session as RunnerDeps['session'],
  setGather: () => undefined,
  invalidate: () => invalidated(),
  track: (tally) => tallies.push(tally),
  setStopped: (value) => events.push(`stopped:${value}`),
});

async function gather(reason: GatherReason = 'open'): Promise<void> {
  let ended = false;
  const run = runner(reason, app()).finally(() => {
    ended = true;
  });
  // oxlint-disable-next-line typescript/no-unnecessary-condition -- the finally callback sets ended, which narrowing cannot see
  while (!ended) {
    await new Promise((resolve) => setImmediate(resolve));
    mock.timers.runAll();
  }
  return run;
}

const walk = () => readKv<WalkState>(db, WALK_KEY);
const walkDone = async () => (await readKv<GatherState>(db, GATHER_KEY))?.initialWalkDone === true;

beforeEach(async () => {
  const store = await openTestStore();
  db = store.db;
  close = () => { if (store.sync.isOpen) store.close(); };
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: START });
  mock.method(console, 'log', () => undefined);
  mock.method(console, 'warn', () => undefined);
  foreground.currentState = 'active';
  turns = 0;
  identity = ok(FAN);
  feed = stories(80 * PAGE_SIZE, 1000);
  feedPage = servedPage;
  slowProbe = () => false;
  tallies = [];
  events = [];
  invalidated = () => undefined;
});

afterEach(() => {
  close();
  mock.reset();
  mock.timers.reset();
});

test('partial lists wait between automatic attempts and manual-chain continuations, but a new pull retries them', async (t) => {
  feed = feed.slice(0, 40 * PAGE_SIZE);
  const incomplete = async () => ok({ pages: 1, seen: 0, complete: false });
  const wishlist = t.mock.method(session, 'fetchWishlistItems', incomplete);
  const follows = t.mock.method(session, 'fetchFollowingBands', incomplete);
  const calls = () => [wishlist.mock.callCount(), follows.mock.callCount()];

  await gather('refresh');
  assert.ok(turns > 3, 'the manual chain continued through several feed turns');
  assert.equal(await walkDone(), true);
  assert.deepEqual(calls(), [1, 1], 'continuations do not repeat partial list walks');
  assert.deepEqual(
    [(await readKv<GatherState>(db, GATHER_KEY))?.wishlistFetchedAt, (await readKv<GatherState>(db, GATHER_KEY))?.followsFetchedAt],
    [null, null],
  );

  await gather('timer');
  assert.deepEqual(calls(), [1, 1], 'an automatic attempt waits for the fifteen-minute cadence');
  mock.timers.tick(60_000);
  await gather('refresh');
  assert.deepEqual(calls(), [2, 2], 'a new pull bypasses the incomplete-attempt gate');
  await gather('open');
  assert.deepEqual(calls(), [2, 2], 'the next sink reads the persisted attempt gate');

  mock.timers.tick(GATHER_INTERVAL_MS);
  await gather('timer');
  assert.deepEqual(calls(), [3, 3], 'automatic reads retry partial lists when the attempt gate expires');
});

const untilBackground = (page = servedPage) => (olderThan: number) => {
  if (turns === 3) foreground.currentState = 'background';
  return page(olderThan);
};

test('turns that leave the walk where it was end the chain, and a turn that moves it starts the count again', async () => {
  slowProbe = (turn) => {
    // Past twenty turns the Fan answers signed out, so a chain the guard failed to end stops here instead of spinning.
    if (turn > 20) identity = { kind: 'logged_out' };
    return turn !== 1 && turn !== 4;
  };
  await gather();
  assert.equal(turns, 4 + STALL_TURNS);
  assert.equal(await walkDone(), false);
  assert.equal(stopped(), 'stopped:true');
});

test('a chain whose turns fail unanswered stops with the walk pending, and the next chain clears that before its first turn', async () => {
  feedPage = () => ({ kind: 'unreachable' });
  await gather();
  assert.equal(await walkDone(), false);
  assert.equal(stopped(), 'stopped:true');
  feedPage = servedPage;
  events = [];
  await gather('refresh');
  assert.deepEqual(events.slice(0, 2), ['stopped:false', 'probe']);
  assert.equal(await walkDone(), true);
  assert.equal(stopped(), 'stopped:false');
});

test('a caught-up chain whose feed stays unreachable ends after its retries, though each turn starts its poll over', async () => {
  feed = feed.slice(0, PAGE_SIZE);
  await gather();
  turns = 0;
  // Past twenty turns the feed answers, so a chain that lost its limit still ends here.
  feedPage = (olderThan) => (turns > 20 ? servedPage(olderThan) : { kind: 'unreachable' });
  await gather('refresh');
  assert.equal(turns, 1 + FAILED_RETRIES);
});

test('a sign-out from Settings mid-chain ends the chain before the next probe answers for it', async () => {
  feedPage = async (olderThan) => {
    if (turns === 2 && identity.kind === 'ok') {
      identity = { kind: 'logged_out' };
      await patchGather(app(), { pausedReason: 'not_connected' });
    }
    return servedPage(olderThan);
  };
  await gather();
  assert.equal(turns, 2);
  assert.equal((await readKv<GatherState>(db, GATHER_KEY))?.pausedReason, 'not_connected');
  assert.equal(stopped(), 'stopped:false');
});

test('a sign-out from Settings during a turn stays one when Bandcamp then answers that turn as signed out', async () => {
  feedPage = async () => {
    if (identity.kind === 'ok') {
      identity = { kind: 'logged_out' };
      await patchGather(app(), { pausedReason: 'not_connected' });
    }
    return { kind: 'error', status: 400 };
  };
  await gather();
  assert.equal((await readKv<GatherState>(db, GATHER_KEY))?.pausedReason, 'not_connected');
  const before = turns;
  await gather();
  assert.equal(turns, before, 'no later turn probes for a Fan who signed out');
});

test('a store holding the Demo runs no turn, so no probe can call it signed out', async () => {
  await loadDemo(db, START);
  identity = { kind: 'logged_out' };
  await gather();
  assert.equal(turns, 0);
  assert.equal((await readKv<GatherState>(db, GATHER_KEY))?.pausedReason, null);
});

test('a first walk Bandcamp fails the same way three turns running shows as stopped, until it moves', async () => {
  const ended: (string | undefined)[] = [];
  const open = async () => {
    await gather();
    ended.push(stopped());
  };
  feedPage = () => ({ kind: 'error', status: 503 });
  for (let i = 0; i < STALL_TURNS; i += 1) await open();
  assert.deepEqual(ended, ['stopped:false', 'stopped:false', 'stopped:true']);

  // Each turn lands pages before it fails.
  let asked = 0;
  feedPage = (olderThan) => ((asked += 1) % 3 === 0 ? { kind: 'error', status: 503 } : servedPage(olderThan));
  for (let i = 0; i < STALL_TURNS; i += 1) await open();
  assert.deepEqual(ended.slice(STALL_TURNS), ['stopped:false', 'stopped:false', 'stopped:false']);
});

test('a store closed under the chain ends it without a rejection', async () => {
  feedPage = (olderThan) => {
    if (turns === 2) close();
    return servedPage(olderThan);
  };
  await gather();
  assert.equal(turns, 2);
});

const names = () => tallies.map((tally) => tally.name);
const finished = () => tallies.find((tally) => tally.name === 'gather_finished')?.props;

test('a long first walk finishes in one chain and reports its Sync Run only once', async () => {
  await gather();
  assert.ok(turns > 12, `took ${turns} turns`);
  assert.equal(await walkDone(), true);
  assert.equal(await walk(), null);
  assert.equal(stopped(), 'stopped:false');
  assert.deepEqual(names(), ['sync_run_finished', 'gather_finished']);
  assert.deepEqual(tallies[0]?.props, { pages: '21 to 100', stories: '100+', took: '10m+' });
  assert.deepEqual(finished(), {
    reason: 'open',
    outcome: 'done',
    turns: '6 to 20',
    retries: '0',
    walk_pending: false,
    failure: 'none',
    paused: 'none',
    status_class: 'none',
    took: '10m+',
    release_pages_failed: '0',
    sweep_breaker_opened: false,
    failed_step: 'none',
    status_code: 'none',
    feed_retried: false,
  });
  tallies = [];
  await gather('refresh');
  assert.deepEqual(names(), ['gather_finished']);
  assert.equal(finished()?.reason, 'refresh');
});

test('a chain the background ends sends gather_finished alone, with the walk still pending', async () => {
  feedPage = untilBackground();
  await gather();
  assert.equal(turns, 3);
  assert.equal(await walkDone(), false);
  assert.ok(((await walk())?.pagesDone ?? 0) > 0);
  assert.equal(stopped(), 'stopped:false', 'the next open resumes it');
  assert.deepEqual(names(), ['gather_finished']);
  assert.equal(finished()?.outcome, 'out_of_budget');
  assert.equal(finished()?.walk_pending, true);
  assert.equal(finished()?.turns, '2 to 5');
});

test('progress restores retries and the final Tally counts them across the chain', async () => {
  let asked = 0;
  feedPage = (olderThan) => ((asked += 1) % 15 === 0 ? { kind: 'unreachable' } : servedPage(olderThan));
  await gather();
  assert.ok(asked > 15 * (1 + FAILED_RETRIES), `asked ${asked} pages`);
  assert.equal(await walkDone(), true);
  assert.deepEqual(names(), ['sync_run_finished', 'gather_finished']);
  // Past FAILED_RETRIES, since each turn that moves the walk gives the retries back.
  assert.equal(finished()?.retries, '6 to 20');
});

test('a chain Bandcamp ends with a status carries the failure and its class, and a signed-out chain sends nothing', async () => {
  feedPage = () => ({ kind: 'error', status: 503 });
  await gather();
  assert.deepEqual(names(), ['gather_finished']);
  assert.equal(finished()?.outcome, 'failed');
  assert.equal(finished()?.failure, 'bandcamp_error');
  assert.equal(finished()?.status_class, '5xx');
  assert.equal(stopped(), 'stopped:false', 'one status asks for fewer requests, not a pull');
  tallies = [];
  await patchGather(app(), { pausedReason: 'not_connected' });
  await gather();
  assert.deepEqual(names(), []);
});

test('only a turn Bandcamp never answered reads as unreached, until one ends any other way', async () => {
  const reads = async () => {
    mock.timers.tick(GATHER_INTERVAL_MS);
    await gather('refresh');
    return typeof (await readKv<GatherState>(db, GATHER_KEY))?.unreachedAt === 'number';
  };
  assert.equal(await reads(), false);
  const others = [{ kind: 'error', status: 403 }, { kind: 'error', status: 429 }, { kind: 'logged_out' }, ok(FAN)] as const;
  for (const answer of others) {
    identity = { kind: 'unreachable' };
    assert.equal(await reads(), true);
    identity = answer;
    assert.equal(await reads(), false, JSON.stringify(answer));
    identity = ok(FAN);
    await reads();
  }
  feedPage = () => ({ kind: 'unreachable' });
  assert.equal(await reads(), true);
});

test('a turn the app was put away during does not read as unreached', async (t) => {
  await gather();
  mock.timers.tick(GATHER_INTERVAL_MS);
  t.mock.method(session, 'probeIdentity', async () => {
    foreground.heard?.('background');
    return { kind: 'unreachable' };
  });
  await gather('refresh');
  const state = await readKv<GatherState>(db, GATHER_KEY);
  assert.equal(state?.lastError, 'bandcamp_unreachable');
  assert.equal(state.unreachedAt, null);
});

test('only a chain that stalled or failed unanswered, with the walk pending and unpaused, is stopped', () => {
  const last = { reason: 'open', outcome: 'out_of_budget', walkPending: true, status: null, failedStep: null, feedRetried: false } as const;
  const end = { last, turns: 3, retries: 0, cut: false, stalled: false };
  const unanswered = { ...last, outcome: 'failed', failedStep: 'feed_page' } as const;
  assert.equal(chainStopped({ ...end, stalled: true }, null), true);
  assert.equal(chainStopped({ ...end, last: unanswered, retries: FAILED_RETRIES }, null), true);
  assert.equal(chainStopped({ ...end, cut: true, stalled: true }, null), false, 'left the foreground or signed out');
  assert.equal(chainStopped({ ...end, stalled: true }, 'logged_out'), false);
  assert.equal(chainStopped({ ...end, last: { ...last, outcome: 'done', walkPending: false } }, null), false);
  assert.equal(chainStopped({ ...end, last: { ...unanswered, status: 503 } }, null), false);
  assert.equal(chainStopped(end, null), false, 'out of budget with turns still moving the walk');
});

/** Each Story announces a Release out that day, so New releases and the Feed draw it on its Story alone. */
const announced = (olderThan: number) =>
  servedPage(olderThan, (itemId, storyAt) => {
    const day = purchaseAt(itemId, storyAt).story_date;
    return nrEntry({ story_date: day, new_date: day, item_id: itemId, album_id: itemId, item_url: `https://nightgraft.bandcamp.com/album/r${itemId}` });
  });

type Drawn = { readonly releases: string[]; readonly feed: string[] };

/** The Releases New releases and the Feed hold, newest first; item ids rise with age, the Feed stops at five. */
async function drawn(): Promise<Drawn> {
  const { weeks } = await readNewReleases(db, { now: new Date(START) });
  const releases = weeks.flatMap((week) => week.releases.map(({ release }) => release.itemId));
  return { releases: releases.sort(), feed: (await readCurated(db)).newFromPages.map((item) => item.itemId).sort() };
}

/** `recent` Stories a minute apart, then five from 2012, which only the depth probe reaches early. */
function longHistory(recent: number): void {
  const old = Date.UTC(2012, 5, 1) / 1000;
  feed = [...feed.slice(0, recent), ...Array.from({ length: PAGE_SIZE }, (_, i) => ({ itemId: 1000 + recent + i, at: old - i * 86_400 }))];
}
const newest = (count: number) => feed.slice(0, count).map((story) => String(story.itemId));
const whole = () => ({ releases: newest(feed.length), feed: newest(5) });

/** Gathers and answers what the views drew each time the store changed. */
async function watched(reason: GatherReason = 'open', page: typeof feedPage = announced): Promise<Drawn[]> {
  const reads: Promise<Drawn>[] = [];
  invalidated = () => reads.push(drawn());
  feedPage = page;
  await gather(reason);
  return Promise.all(reads);
}

test('while the first walk runs, the Feed and New releases reach back no further than it has, and hold everything once it ends', async () => {
  longHistory(60);
  const reads = await watched();
  for (const { releases, feed: curated } of reads) {
    assert.deepEqual([releases, curated], [newest(releases.length), newest(Math.min(releases.length, 5))]);
  }
  assert.ok(reads.some(({ releases }) => releases.length > 0 && releases.length < 60), 'read while it filled');
  assert.deepEqual(reads.at(-1), whole());
});

for (const answer of [{ kind: 'unreachable' }, { kind: 'error', status: 403 }] as const) {
  test(`a first walk ${answer.kind === 'error' ? 'Bandcamp refuses' : 'nobody answers'} hides nothing once its chain ends, until a page lands`, async () => {
    longHistory(60);
    const cut = await watched('open', (olderThan) => (olderThan === feed[PAGE_SIZE - 1]?.at ? answer : announced(olderThan)));
    assert.equal(await walkDone(), false);
    const probed = whole().releases.slice(60);
    assert.deepEqual(cut.at(-1)?.releases, [...newest(PAGE_SIZE), ...probed]);

    const reads = await watched('refresh');
    assert.deepEqual(reads[0]?.releases, [...newest(PAGE_SIZE), ...probed]);
    assert.ok(reads.some(({ releases }) => releases.length > 0 && !releases.some((itemId) => probed.includes(itemId))));
    assert.deepEqual(reads.at(-1), whole());
  });
}

test('a sign-out from Settings while the first walk runs ends the hiding', async () => {
  longHistory(10);
  const reads: Drawn[] = [];
  await watched('open', async (olderThan) => {
    if (olderThan !== feed[PAGE_SIZE - 1]?.at) return announced(olderThan);
    await patchGather(app(), { pausedReason: 'not_connected' });
    reads.push(await drawn());
    return { kind: 'unreachable' };
  });
  assert.deepEqual(reads[0]?.releases, [...newest(PAGE_SIZE), ...whole().releases.slice(10)], 'before the chain has ended, as a kill there would leave it');
});

test('a first walk that replaces another hides nothing the store held', async () => {
  longHistory(10);
  await watched();
  // As a turn killed between dropping the finished walk and noting it done leaves the store.
  await deleteKv(db, WALK_KEY);
  await patchGather(app(), { initialWalkDone: false });
  mock.timers.tick(60_000);
  const reads = await watched();
  assert.ok(reads.length > 0);
  for (const read of reads) assert.deepEqual(read, whole());
});

test('a first walk the background cuts short hides on, since the next open resumes it', async () => {
  longHistory(60);
  const reads = await watched('open', untilBackground(announced));
  const reached = reads.at(-1)?.releases ?? [];
  assert.ok(reached.length > 0);
  assert.deepEqual(reached, newest(reached.length));
});

test('a poll hides nothing, even with the clock set back since the first walk', async () => {
  longHistory(10);
  await watched();
  mock.timers.setTime(START - 24 * 3_600_000);
  const during: Drawn[] = [];
  await watched('refresh', async (olderThan) => {
    during.push(await drawn());
    return announced(olderThan);
  });
  assert.deepEqual(during[0], whole());
});

test('a short return recovers missing follows without retrying a recent attempt or waking in background', async () => {
  const now = Date.now();
  await patchGather(app(), {
    initialWalkDone: true, identity: FAN, lastTurnAt: now, followsStatus: 'incomplete',
    collection: { fanId: FAN.fanId, askedAt: now, fetchedAt: null, next: null, pending: [], published: [] },
  });
  assert.equal(await readDue(db, now, 'background'), 'no');
  assert.equal(await readDue(db, now), 'due');
  await patchGather(app(), { followsAskedAt: now });
  assert.equal(await readDue(db, now), 'no');
  await patchGather(app(), { followsAskedAt: now - GATHER_INTERVAL_MS });
  assert.equal(await readDue(db, now), 'due');
  await patchGather(app(), { followsStatus: 'complete-empty', followsFetchedAt: now });
  assert.equal(await readDue(db, now), 'no');
});

test('opening resumes the missing discographies after a short background turn and skips fresh ones', async (t) => {
  await patchGather(app(), { initialWalkDone: true, identity: FAN });
  feed = [];
  const ids = Array.from({ length: 31 }, (_, i) => i + 1);
  const asked: number[] = [];
  t.mock.method(session, 'fetchFollowingBands', async (_id: number, _handle: string, put: OnDocument) => {
    await put({ endpoint: 'following_bands', payload: followingBandsFirstPage(ids, at()), fetchedAt: at() });
    return ok({ pages: 1, seen: ids.length, complete: true });
  });
  t.mock.method(session, 'fetchBandDetails', async (id: number) => {
    asked.push(id);
    return ok({ kind: 'gone', status: 404 });
  });
  await gather('background');
  assert.equal(await readDue(db, Date.now()), 'due');
  await gather();
  assert.deepEqual(asked, ids);
  await gather('refresh');
  assert.deepEqual(asked, ids);
});

test('an upgrade with a current Feed and follows gathers a missing collection once in the foreground', async () => {
  const now = Date.now();
  await patchGather(app(), { initialWalkDone: true, identity: FAN, lastTurnAt: now, followsStatus: 'complete', followsFetchedAt: now });
  assert.equal(await readDue(db, now, 'background'), 'no');
  assert.equal(await readDue(db, now), 'due');
  feed = [];
  await gather('open');
  assert.equal(await readDue(db, Date.now()), 'no');
});
