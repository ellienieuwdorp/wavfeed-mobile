/// <reference types="node" />
/** Gather turns walking the feed: a first walk and the polls after it, the order of a turn and how fresh the lists stay. */
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import { DAY_S, FAN, session, rig, resetRig, PAGE_SIZE, REQUEST_MS, stories, ok, signOut, turn, followBands, storyCount } from '../../test/gatherRig';
import { followedPages } from '../notifications/ui/followed';
import { writeKv } from '../store/kv';
import { createGatherSink, GATHER_KEY, replayAtLaunch } from '../state/gatherSink';
import { type GatherState } from './sink';
import { DEPTH_PROBE_LOWER, LIST_INTERVAL_MS, POLL_MAX_PAGES, runGatherTurn } from './turn';

beforeEach(resetRig);

describe('the feed walk', () => {
  test('a first walk takes the whole feed, and a poll after it stops at what the walk reached', async () => {
    rig.feed = stories(23, 1000);
    assert.deepEqual(await turn(), { reason: 'open', outcome: 'done', walkPending: false, status: null, failedStep: null, feedRetried: false });
    assert.equal(await storyCount(), 23);
    assert.equal(rig.gather.newestStoryDate, rig.feed[0]?.at);

    rig.clock += 15 * 60_000;
    rig.feed = [...stories(2, 2000, 60), ...rig.feed];
    rig.cursors = [];
    assert.equal((await turn(600_000, 'timer')).outcome, 'done');
    assert.equal(rig.cursors.length, 1, 'the first page already reaches held Stories, and a poll asks no depth probe');
    assert.equal(await storyCount(), 25);
  });

  test('two fresh pages above a gap cannot end the next complete poll early', async () => {
    rig.feed = stories(3, 1000, DAY_S);
    await turn();
    const held = rig.gather.newestStoryDate;
    const pull = () => runGatherTurn(session, rig.sink, { now: () => rig.clock, reason: 'refresh', budgetMs: 120_000, mode: 'recent' });
    rig.feed = [...stories(3 * PAGE_SIZE, 2000, 3600), ...rig.feed];
    await pull();
    rig.feed = [...stories(PAGE_SIZE, 3000, 60), ...rig.feed];
    await pull();
    assert.equal(rig.gather.newestStoryDate, held);
    assert.equal(await storyCount(), 3 + 2 * PAGE_SIZE);
    await turn(600_000, 'timer');
    assert.equal(await storyCount(), rig.feed.length);
    assert.equal(rig.gather.newestStoryDate, rig.feed[0]?.at);
  });

  test('two background heads before the first walk cannot hide the history below them', async () => {
    rig.feed = stories(100, 1000);
    await turn(20_000, 'background');
    rig.feed = [...stories(PAGE_SIZE, 2000, 60), ...rig.feed];
    await turn(20_000, 'background');
    assert.deepEqual(rig.asked, ['follows', 'feed', 'feed']);
    assert.equal(await storyCount(), 2 * PAGE_SIZE);
    assert.deepEqual([await rig.sink.readWalk(), rig.gather.newestStoryDate, rig.gather.lastSuccessAt], [null, null, null]);
    await turn();
    assert.deepEqual([await storyCount(), rig.gather.storiesSoFar], [rig.feed.length, rig.feed.length]);
  });

  test('an urgent wake leaves a held poll intact and a fresh wake covers the gap after checking the head', async () => {
    rig.feed = stories(1, 1000, DAY_S);
    await turn();
    rig.feed = [...stories(3 * PAGE_SIZE, 2000, 60), ...rig.feed];
    await turn(REQUEST_MS);
    const held = await rig.sink.readWalk();
    assert.ok(held);
    const { lastSuccessAt, newestStoryDate } = rig.gather;
    for (const digestPriority of ['urgent', 'fresh'] as const) {
      rig.cursors = [];
      const start = rig.clock;
      await runGatherTurn(session, rig.sink, { reason: 'background', now: () => rig.clock, budgetMs: 20_000, digestPriority });
      assert.equal(rig.gather.recentHeadAt, start + REQUEST_MS);
      if (digestPriority === 'urgent') {
        assert.deepEqual([await rig.sink.readWalk(), rig.gather.lastSuccessAt, rig.gather.newestStoryDate], [held, lastSuccessAt, newestStoryDate]);
      } else assert.equal(rig.cursors[1], held.olderThan);
    }
    assert.equal(await storyCount(), rig.feed.length);
    assert.equal(rig.gather.newestStoryDate, rig.feed[0]?.at);
  });

  test('a poll that reaches its page cap before what it holds keeps walking (audit B1)', async () => {
    rig.feed = stories(3, 1000, 86_400);
    await turn();
    const newer = POLL_MAX_PAGES * PAGE_SIZE + 7;
    rig.feed = [...stories(newer, 5000, 60), ...rig.feed];
    assert.equal((await turn(600_000, 'timer')).outcome, 'done');
    assert.equal(await storyCount(), 3 + newer);
  });

  test('a first walk 500 pages in goes on to the last page', async () => {
    rig.feed = stories(40, 1000);
    await turn(3_500);
    const held = await rig.sink.readWalk();
    assert.ok(held !== null);
    assert.equal(held.maxPages, Number.MAX_SAFE_INTEGER, 'an older bundle the phone rolls back to goes on too');
    await rig.sink.writeWalk({ ...held, pagesDone: 500, maxPages: 500 });
    assert.equal((await turn()).outcome, 'done');
    assert.equal(await storyCount(), 40);
  });

  test('a poll with nothing held takes the whole feed', async () => {
    await turn();
    rig.feed = stories((POLL_MAX_PAGES + 2) * PAGE_SIZE, 1000);
    assert.equal((await turn(600_000, 'timer')).outcome, 'done');
    assert.equal(await storyCount(), rig.feed.length);
  });

  test('a feed that goes on past its own start ends the walk there', async () => {
    rig.feed = stories(80, 1000, 3600, 182 * DAY_S);
    assert.equal((await turn()).outcome, 'done');
    assert.ok(rig.cursors.every((cursor) => cursor > DEPTH_PROBE_LOWER));
  });

  test('a window Bandcamp serves again ends the walk instead of running to the cap', async () => {
    rig.feed = stories(40, 1000);
    rig.replayFloor = rig.feed[PAGE_SIZE - 1]?.at ?? null;
    assert.equal((await turn()).outcome, 'done');
    assert.ok(rig.cursors.length < 5, `asked ${rig.cursors.length} pages`);
  });

  test('a turn out of budget resumes at its cursor', async () => {
    rig.feed = stories(40, 1000);
    assert.deepEqual(await turn(3_500), { reason: 'open', outcome: 'out_of_budget', walkPending: true, status: null, failedStep: null, feedRetried: false });
    assert.notEqual(rig.gather.lastSuccessAt, null, 'a pending walk names its last feed read');
    assert.equal((await turn()).outcome, 'done');
    assert.equal(new Set(rig.cursors).size, rig.cursors.length, 'no page asked twice');
    assert.equal(await storyCount(), 40);
  });

  test('a walk holds time back for the release pages it has queued (ADR-0011)', async () => {
    rig.feed = stories(200, 1000);
    await turn(12_000);
    assert.equal(rig.gather.releasesDated, 0);
    rig.releasePages = [];
    assert.deepEqual(await turn(12_000), { reason: 'open', outcome: 'out_of_budget', walkPending: true, status: null, failedStep: null, feedRetried: false });
    assert.equal(rig.releasePages.length, 5);
    assert.equal(rig.gather.releasesDated, 5);
  });

  test('the last success moves once the feed is in, before the release pages after it', async () => {
    rig.feed = stories(3, 1000, 86_400);
    await turn();
    const before = rig.gather.lastSuccessAt;
    assert.notEqual(before, null);

    rig.clock += 15 * 60_000;
    // A poll of three pages, so a stamp on every feed answer would show as more than one new value.
    rig.feed = [...stories(2 * PAGE_SIZE + 2, 2000, 60), ...rig.feed];
    rig.cursors = [];
    const polledFrom = rig.clock;
    const seen: Pick<GatherState, 'phase' | 'lastSuccessAt'>[] = [];
    const watched = createGatherSink({
      db: rig.db,
      setGather: (state) => {
        rig.gather = state;
        seen.push({ phase: state.phase, lastSuccessAt: state.lastSuccessAt });
      },
      invalidate: () => undefined,
    });
    // The fold takes time on a phone, so the clock at the feed step's end is past the last page's landing.
    rig.sink = {
      ...watched,
      async afterDocuments() {
        rig.clock += 50;
        await watched.afterDocuments();
      },
    };
    await turn(600_000, 'refresh');
    assert.ok(rig.releasePages.length > 0, 'the new Stories send the turn on to release pages');
    const dating = seen.findIndex((state) => state.phase === 'dating');
    assert.ok(dating > 0);
    const moved = seen.findIndex((state) => state.lastSuccessAt !== before);
    assert.ok(moved < dating && seen[moved]?.phase === 'walking', 'it moves as the feed step ends');
    assert.equal(rig.cursors.length, 3);
    assert.deepEqual(
      [...new Set(seen.map((state) => state.lastSuccessAt))],
      [before, polledFrom + rig.cursors.length * REQUEST_MS],
      'one new value, the moment the last feed page landed',
    );
    assert.equal(rig.gather.lastSuccessAt, seen[moved].lastSuccessAt, 'the release pages after the feed do not move it');
  });

  test('a failed first page after follows and a poke never stamps a successful read', async () => {
    rig.followed = [1, 2];
    rig.refuseFeed = () => ({ kind: 'error', status: 503 });
    assert.equal((await turn()).outcome, 'failed');
    assert.deepEqual([rig.gather.lastSuccessAt, rig.gather.recentHeadAt], [null, undefined]);
  });

  for (const outcome of ['failed', 'paused']) {
    test(`a poll ${outcome} on page two updates only the head timestamp`, async () => {
      rig.feed = stories(3, 1000);
      await turn();
      const read = rig.gather.lastSuccessAt;
      assert.ok(read);
      rig.clock += 15 * 60_000;
      rig.feed = [...stories(2 * PAGE_SIZE + 2, 2000, 60), ...rig.feed];
      rig.cursors = [];
      rig.refuseFeed = (asked) => asked !== 1 ? null : outcome === 'paused' ? signOut() : { kind: 'unreachable' };
      assert.equal((await turn(600_000, 'refresh')).outcome, outcome);
      assert.equal(rig.cursors.length, 2);
      assert.equal(rig.gather.lastSuccessAt, read);
      assert.ok((rig.gather.recentHeadAt ?? 0) > read);
    });
  }

  test('a turn the budget ends before its first feed answer leaves the last success where it was', async () => {
    // A first walk: the follow list lands and spends the budget before the poke.
    rig.followed = [1, 2];
    rig.feed = stories(3, 1000);
    assert.equal((await turn(REQUEST_MS)).outcome, 'out_of_budget');
    assert.deepEqual(rig.cursors, []);
    assert.equal(rig.gather.lastSuccessAt, null);

    await turn();
    const read = rig.gather.lastSuccessAt;
    assert.notEqual(read, null);

    // Caught up: the poke lands and spends the budget before the poll's first page.
    rig.clock += 15 * 60_000;
    rig.cursors = [];
    rig.pokeMs = REQUEST_MS;
    assert.equal((await turn(REQUEST_MS, 'refresh')).outcome, 'out_of_budget');
    assert.deepEqual(rig.cursors, []);
    assert.equal(rig.gather.lastSuccessAt, read);
  });
});

describe('the order of a turn', () => {
  const firsts = () => [...new Set(rig.asked)];

  test('while the first walk is pending the lists come before the feed, and once it is done the feed comes first', async () => {
    rig.feed = stories(3, 1000);
    assert.equal((await turn()).outcome, 'done');
    assert.deepEqual(firsts(), ['wishlist', 'follows', 'feed']);

    rig.clock += LIST_INTERVAL_MS;
    rig.asked = [];
    assert.equal((await turn(600_000, 'refresh')).outcome, 'done');
    assert.deepEqual(rig.asked, ['feed', 'wishlist', 'follows']);
  });

  test('lists read a day ahead, before the clock was set back, are due now', async () => {
    await turn();
    rig.clock -= 86_400_000;
    rig.asked = [];
    await turn(600_000, 'refresh');
    assert.deepEqual(rig.asked, ['feed', 'wishlist', 'follows']);
  });

  test('a walk still held after the first is done keeps the lists before the feed', async () => {
    rig.feed = stories(3, 1000);
    await turn();
    const newer = POLL_MAX_PAGES * PAGE_SIZE + 7;
    rig.feed = [...stories(newer, 5000, 60), ...rig.feed];
    rig.clock += LIST_INTERVAL_MS;
    // A poll capped short of what the store holds walks on, and the budget ends the turn mid-walk.
    assert.equal((await turn((POLL_MAX_PAGES + 1) * REQUEST_MS, 'timer')).outcome, 'out_of_budget');
    assert.equal((await rig.sink.readWalk())?.kind, 'feed_walk');
    rig.clock += LIST_INTERVAL_MS;
    rig.asked = [];
    await turn(600_000, 'timer');
    assert.deepEqual(firsts(), ['wishlist', 'follows', 'feed']);
  });

  test('a returning Fan can finish a partial follow list even if the Feed fails', async () => {
    rig.followed = Array.from({ length: 14 }, (_, i) => i + 1);
    rig.listsComplete = false;
    await turn();
    assert.equal(rig.gather.initialWalkDone, true);
    assert.equal((await followedPages(rig.db)).length, 14);
    rig.followed = Array.from({ length: 360 }, (_, i) => i + 1);
    rig.listsComplete = true;
    rig.refuseFeed = () => ({ kind: 'unreachable' });
    rig.asked = [];
    assert.equal((await turn(120_000, 'refresh')).outcome, 'failed');
    assert.equal((await followedPages(rig.db)).length, 360);
    assert.deepEqual(rig.asked, ['follows', 'feed']);
    assert.equal(rig.gather.followsStatus, 'complete');
  });

  test('a caught-up turn whose feed fails asks for no list after it (ADR-0017)', async () => {
    rig.feed = stories(3, 1000);
    await turn();
    const listed = rig.gather.wishlistFetchedAt;
    assert.notEqual(listed, null);

    rig.clock += LIST_INTERVAL_MS;
    rig.asked = [];
    rig.refuseFeed = () => ({ kind: 'error', status: 503 });
    assert.equal((await turn(600_000, 'refresh')).outcome, 'failed');
    assert.deepEqual(rig.asked, ['feed']);
    assert.equal(rig.gather.wishlistFetchedAt, listed);
  });
});

describe('list freshness', () => {
  test('partial lists retain their additions and are asked on the next pull; only complete walks acquire the six-hour gate', async () => {
    await followBands([1]);
    await rig.db.runAsync("insert into wishlist_items (item_type, item_id, last_seen_snapshot_at) values ('a', 1001, '')");
    rig.followed = [2];
    rig.wishlisted = [1000];
    rig.listsComplete = false;
    rig.bandDetails = ok({ kind: 'gone', status: 404 });
    rig.feed = stories(3, 2000);
    const calls = () => ['wishlist', 'follows'].map((list) => rig.asked.filter((request) => request === list).length);
    const memberships = async () => [
      (await rig.db.getAllAsync<{ item_id: number }>('select item_id from wishlist_items order by item_id')).map((row) => row.item_id),
      (await rig.db.getAllAsync<{ band_id: number }>('select band_id from follows order by band_id')).map((row) => row.band_id),
    ];

    assert.equal((await turn(REQUEST_MS)).outcome, 'out_of_budget');
    assert.deepEqual(await memberships(), [[1000, 1001], [1, 2]], 'admitted partial pages stay additive');
    const firstAsk = rig.gather.wishlistAskedAt;
    assert.ok(firstAsk !== null, 'the first attempt makes hearts available');
    assert.equal(rig.gather.initialWalkDone, false);

    rig.clock += 60_000;
    assert.equal((await turn(600_000, 'refresh')).outcome, 'done');
    assert.deepEqual(calls(), [2, 2], 'a pull asks both incomplete lists again');
    assert.deepEqual([rig.gather.wishlistFetchedAt, rig.gather.followsFetchedAt], [null, null]);
    assert.ok(rig.gather.wishlistAskedAt !== null && rig.gather.wishlistAskedAt > firstAsk);
    assert.equal(rig.gather.initialWalkDone, true, 'the held first walk resumes');
    assert.equal(await storyCount(), 3);

    rig.listsComplete = true;
    rig.clock += 60_000;
    await turn(600_000, 'refresh');
    assert.deepEqual(calls(), [3, 3]);
    const completed = [rig.gather.wishlistFetchedAt, rig.gather.followsFetchedAt];
    assert.ok(completed.every((stamp) => stamp !== null));
    const lastAsk = rig.gather.wishlistAskedAt;
    rig.clock += 60_000;
    await turn(600_000, 'refresh');
    assert.deepEqual(calls(), [3, 3], 'a completed read retains its six-hour gate');
    assert.deepEqual([rig.gather.wishlistFetchedAt, rig.gather.followsFetchedAt], completed);
    assert.equal(rig.gather.wishlistAskedAt, lastAsk, 'skipping a fresh list is not an attempt');

    rig.listsComplete = false;
    rig.clock += LIST_INTERVAL_MS;
    await turn(600_000, 'refresh');
    assert.deepEqual(calls(), [4, 4]);
    assert.deepEqual([rig.gather.wishlistFetchedAt, rig.gather.followsFetchedAt], completed, 'a partial retry cannot refresh an older completed read');
    rig.clock += 60_000;
    await turn(600_000, 'refresh');
    assert.deepEqual(calls(), [5, 5]);
  });
});

test('a completed old walk resumes below its 500 pages, past sparse probes, without blocking new activity', async () => {
  rig.feed = stories(500 * PAGE_SIZE + 17, 1000);
  const old = rig.feed[500 * PAGE_SIZE - 1];
  assert.ok(old);
  const first = rig.feed[0];
  assert.ok(first);
  const save = async (cursor: number) => {
    const page = await session.fetchFeedUpdates(FAN.fanId, cursor);
    assert.ok(page.kind === 'ok');
    await rig.sink.putRaw(page.value.document);
  };
  await save(old.at - 600);
  for (let i = 0; i < 500; i += 1) await save((rig.feed[i * PAGE_SIZE]?.at ?? 0) + 1);
  await writeKv(rig.db, GATHER_KEY, { identity: FAN, initialWalkDone: true, newestStoryDate: first.at });
  const deps = { db: rig.db, setGather: (state: GatherState) => (rig.gather = state), invalidate: () => undefined };
  await replayAtLaunch(deps);
  assert.equal(rig.gather.repair?.olderThan, old.at);
  rig.cursors = [];
  await turn(7 * REQUEST_MS);
  assert.equal(rig.cursors[1], old.at);
  const repair = (await rig.sink.readGatherState()).repair;
  assert.ok(repair && repair.pagesDone > 0);
  const checkpoint = repair.olderThan;
  assert.ok(checkpoint < old.at);
  await replayAtLaunch(deps);
  rig.feed = [...stories(1, 9000, 60), ...rig.feed];
  rig.cursors = [];
  await turn();
  assert.ok(rig.cursors.slice(1).includes(checkpoint));
  assert.equal(rig.gather.repair, null);
  assert.equal(await storyCount(), rig.feed.length);
  assert.equal(rig.gather.newestStoryDate, rig.feed[0]?.at);
});

test('an installed repair resumes at its cursor and keeps its estimate separate from the newest poll', async () => {
  rig.feed = stories(600, 1000, 3600, DAY_S);
  const cursor = rig.feed[20]?.at;
  assert.ok(cursor);
  await writeKv(rig.db, GATHER_KEY, { identity: FAN, initialWalkDone: true, historyBefore: cursor, newestStoryDate: rig.feed[0]?.at });
  await turn(20 * REQUEST_MS);
  const repair = rig.gather.repair;
  assert.ok(repair && repair.probed && repair.floor !== null && repair.floor < repair.olderThan);
  assert.ok(repair.pagesDone > 0 && repair.olderThan < cursor);
  assert.equal(await rig.sink.readWalk(), null);
  rig.cursors = [];
  await turn();
  assert.equal(rig.cursors[1], repair.olderThan);
  assert.equal(rig.gather.repair, null);
});

test('existing follows gain collection counts before a failed poll, without a catalog or background fetch', async (t) => {
  rig.followed = [1, 2];
  const collection = t.mock.method(session, 'fetchCollectionPage', async () => ok({ purchases: { a10: 2, t10: 2 }, next: null }));
  await turn(60_000, 'background');
  assert.equal(collection.mock.callCount(), 0);
  rig.refuseFeed = () => ({ kind: 'unreachable' });
  assert.equal((await turn()).outcome, 'failed');
  assert.deepEqual((await followedPages(rig.db)).map((row) => [row.id, row.owned]), [['2', 2], ['1', 0]]);
  await turn();
  assert.equal(collection.mock.callCount(), 1);
  rig.probe = ok({ ...FAN, fanId: FAN.fanId + 1 });
  rig.clock += DAY_S * 1000;
  assert.equal((await turn()).outcome, 'paused');
  assert.equal(collection.mock.callCount(), 1);
});

test('a large collection resumes, deduplicates overlaps and retains the complete read during a failed replacement', async (t) => {
  rig.followed = [2];
  const pages = t.mock.method(session, 'fetchCollectionPage', async (_fan: number, cursor: string | null) => {
    if (!cursor) return ok({ purchases: { a1: 2 }, next: 'second' });
    if (cursor === 'second') return ok({ purchases: { a1: 2, t1: 2 }, next: 'last' });
    return ok({ purchases: { a2: 2 }, next: null });
  });
  const count = async () => (await followedPages(rig.db))[0]?.owned;
  await turn();
  assert.equal(await count(), 2);
  assert.equal(pages.mock.callCount(), 2);
  await turn(60_000, 'refresh');
  assert.equal(await count(), 3);
  rig.clock += DAY_S * 1000;
  pages.mock.mockImplementation(async () => ({ kind: 'error' as const, status: 429 }));
  await turn();
  await turn(60_000, 'refresh');
  assert.equal(pages.mock.callCount(), 4);
  assert.equal(await count(), 3);
});

test('a mid-walk pull defers the library count to the continuation', async (t) => {
  const count = t.mock.method(rig.sink, 'readReleaseDateCounts');
  rig.feed = stories(PAGE_SIZE + 1, 1000);
  const options = { reason: 'open', now: () => rig.clock, budgetMs: 600_000 } as const;
  const yielded = await runGatherTurn(session, rig.sink, { ...options, yieldToPull: () => rig.cursors.length > 0 });
  assert.equal(yielded.outcome, 'out_of_budget');
  await runGatherTurn(session, rig.sink, { ...options, mode: 'recent' });
  assert.equal(count.mock.callCount(), 0);
  await runGatherTurn(session, rig.sink, { ...options, mode: 'resume' });
  assert.equal(count.mock.callCount(), 1);
  assert.equal(rig.gather.releasesDated + rig.gather.releasesUndated, rig.feed.length);
});
