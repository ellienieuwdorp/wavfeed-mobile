/// <reference types="node" />
/** First batches and targeted album checks share a normal gather, from Raw Documents through the store (ADR-0031). */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';

import {
  BAND_ID, bandDetailsPayload, discographyItem, feedPayload, ITEM_ID, nrEntry, PREORDER_ITEM_ID as album,
  PREORDER_URL, preorderNrEntry, preorderTralbumBlob, releasePagePayload, tralbumBlob,
} from '../../test/fixtures';
import type { BandcampDocument } from '../bandcamp/wire';
import { DAY_MS, HOUR_MS } from '../lib/time';
import { deliveryFacts, readFacts } from '../notifications/facts';
import { changed, save, selection } from '../notifications/preferences';
import { rebuild } from '../store/projection';
import { eligibleAlbum } from '../wishlist/reminders';

const os = { permission: 'granted' };
Object.assign(globalThis, { __reminders: os });
registerHooks({
  resolve(name, context, next) {
    if (name === '@/notifications/native') return { shortCircuit: true,
      url: 'data:text/javascript,export const permission = async () => globalThis.__reminders.permission' };
    return next(name, context);
  },
});
const { at, FAN, feedAnswer, followBands, ok, resetRig, rig, session, stories, turn } = await import('../../test/gatherRig');
const { runGatherTurn } = await import('./turn');
const { readReminderChecks } = await import('../store/wishlistChecks');

beforeEach(resetRig);
beforeEach(() => { os.permission = 'granted'; });
const day = Date.UTC(2026, 9, 13);
const key = `a:${album}`;

function wishlist(page: number, ids: number[], more = false, started = at()): BandcampDocument {
  const inputToken = page === 1 ? `${Math.floor(Date.parse(started) / 1000)}::a::` : String(page);
  const items = ids.map((id) => ({
    tralbum_type: 'a', tralbum_id: id, tralbum_title: `Album ${id}`, band_id: BAND_ID,
    tralbum_url: id === album ? PREORDER_URL : `https://nightgraft.bandcamp.com/album/${id}`, is_preorder: true,
  }));
  const nextToken = more ? String(page + 1) : null;
  return { endpoint: 'wishlist_items', fetchedAt: at(), payload: {
    snapshot_started_at: started, request: { fan_id: FAN.fanId, older_than_token: inputToken },
    response: { items, more_available: more, last_token: nextToken }, snapshotPage: { number: page, inputToken, nextToken },
  } };
}

async function choose(wishlist: 'ask' | 'always' | 'off', watches: Record<string, boolean> = {}) {
  await save(rig.db, changed(await selection(rig.db, FAN.fanId), { wishlist, watches }, rig.clock));
}

test('the first wishlist and catalog are available before wishlist page two, with no request per imported album', async (t) => {
  rig.followed = [BAND_ID];
  const payload = bandDetailsPayload();
  rig.bandDetails = ok({ kind: 'details', bandDetails: payload.bandDetails, document: { endpoint: 'band_details', fetchedAt: at(), payload } });
  const first = at();
  const walk = t.mock.method(session, 'fetchWishlistItems', async (_id: number, receive: (doc: BandcampDocument) => Promise<void>) => {
    for (let page = 1; page <= 13; page++) {
      const ids = Array.from({ length: page === 13 ? 1 : 100 }, (_, i) => page * 100 + i);
      await receive(wishlist(page, ids, page < 13, first));
      if (page === 1) {
        const facts = await readFacts(rig.db, rig.clock);
        assert.equal(facts.filter((fact) => fact.wishlisted).length, 100);
        assert.equal(rig.gather.wishlistStatus, 'incomplete');
        assert.ok(facts.some((fact) => fact.followed && !fact.wishlisted));
        assert.deepEqual(rig.cursors, []);
      }
    }
    return ok({ complete: true, pages: 13, seen: 1201 });
  });
  assert.equal((await turn()).outcome, 'done');
  assert.equal(walk.mock.callCount(), 1);
  assert.equal(rig.gather.wishlistStatus, 'complete');
  assert.equal(rig.gather.followsStatus, 'complete');
  assert.deepEqual(rig.bandDetailsAsked, [BAND_ID]);
  assert.deepEqual(rig.releasePages, []);
  assert.equal((await readFacts(rig.db, rig.clock)).filter((fact) => fact.wishlisted).length, 1201);
  assert.deepEqual(await deliveryFacts(rig.db, rig.clock, 0), []);
});

test('only a clean snapshot can report an empty list, including after interrupted paging', async (t) => {
  const status = () => [rig.gather.wishlistStatus, rig.gather.followsStatus];
  assert.deepEqual(status(), ['pending', 'pending']);
  const read = t.mock.method(session, 'fetchWishlistItems', async () => ({ kind: 'unreachable' }));
  await turn();
  assert.deepEqual(status(), ['failed', 'pending']);
  read.mock.mockImplementation(async (_id: number, receive: (doc: BandcampDocument) => Promise<void>) => {
    await receive(wishlist(1, [album], true));
    return { kind: 'unreachable' };
  });
  await turn(600_000, 'refresh');
  assert.deepEqual(status(), ['incomplete', 'complete-empty'], 'the returning Fan can finish follows before a broken wishlist');
  read.mock.restore();
  rig.clock += HOUR_MS;
  t.mock.method(session, 'fetchWishlistItems', async (_id: number, receive: (doc: BandcampDocument) => Promise<void>) => {
    await receive(wishlist(1, []));
    return ok({ complete: true, pages: 1, seen: 0 });
  });
  await turn(600_000, 'refresh');
  assert.deepEqual(status(), ['complete-empty', 'complete-empty']);
  assert.equal((await readFacts(rig.db, rig.clock)).some((fact) => fact.wishlisted), false);
});

function release(preorder = true, moved?: string): BandcampDocument {
  const tralbum = preorderTralbumBlob({ is_preorder: preorder }, [1, 2, 3, 4]);
  if (moved) {
    tralbum.album_release_date = moved;
    tralbum.current = { ...(tralbum.current as object), release_date: moved };
  }
  return { endpoint: 'release_page', fetchedAt: at(), payload: releasePagePayload({
    itemId: album, itemUrl: PREORDER_URL, tralbum,
  }) };
}

async function hold(ids = [album]) {
  const sink = rig.sink;
  await sink.patchGatherState({ identity: FAN, initialWalkDone: true, wishlistFetchedAt: rig.clock });
  await sink.putRaw(wishlist(1, ids));
  await sink.putRaw(release());
  await sink.afterDocuments();
  await choose('ask', { [key]: true });
  rig.releasePage = () => ok({ kind: 'page', document: release() });
}

test('a final wake checks the reminder and confirms a dated announcement before one spare catalog', async (t) => {
  await hold();
  rig.clock = day;
  rig.followed = [BAND_ID, 2, 3];
  rig.bandDetails = ok({ kind: 'gone', status: 404 });
  const entries = stories(2, ITEM_ID);
  t.mock.method(session, 'fetchFeedUpdates', async () => feedAnswer(entries, at(), (item_id) =>
    nrEntry({ item_id, new_date: at(), story_date: at() })));
  await rig.sink.markReleasePageAttempt({ itemType: 'a', itemId: ITEM_ID + 1 }, 'failed', rig.clock);
  const tralbum = tralbumBlob({ current: { id: ITEM_ID, release_date: at(), publish_date: at() }, album_release_date: at() });
  rig.releasePage = (id) => ok({ kind: 'page', document: id === album ? release(false) :
    { endpoint: 'release_page', fetchedAt: at(), payload: releasePagePayload({ tralbum }) } });
  await runGatherTurn(session, rig.sink, { reason: 'background', now: () => rig.clock, budgetMs: 20_000, digestPriority: 'final' });
  assert.deepEqual(rig.releasePages, [album, ITEM_ID]);
  assert.ok((await readFacts(rig.db, rig.clock)).find((fact) => fact.key === `a:${ITEM_ID}`)?.releasedAt);
  assert.equal(rig.bandDetailsAsked.length, 1);
});

test('check on the prior day and again on release day, back off, stop on explicit release and replay', async () => {
  await hold();
  const gather = async (ms: number) => {
    rig.clock = ms;
    assert.equal((await turn()).outcome, 'done');
    return rig.releasePages.length;
  };
  assert.equal(await gather(day - DAY_MS - 60_000), 0);
  assert.equal(await gather(day - DAY_MS), 1);
  assert.equal(await gather(day - HOUR_MS), 1);
  assert.equal(await gather(day), 2);
  assert.equal(await gather(day + HOUR_MS), 2);
  assert.equal((await readFacts(rig.db, rig.clock))[0]?.releasedAt, null);
  rig.releasePage = () => ok({ kind: 'page', document: release(false) });
  assert.equal(await gather(day + 7 * HOUR_MS), 3);
  assert.ok((await readFacts(rig.db, rig.clock))[0]?.releasedAt);
  await rebuild(rig.db);
  assert.equal(await gather(day + 8 * DAY_MS), 3);
});

test('a blocked phone still polls Feed and drops queued reminder checks until permission returns', async () => {
  await hold([album, 7, 8]);
  await choose('always');
  os.permission = 'denied';
  await turn();
  assert.ok(rig.asked.includes('feed'));
  assert.deepEqual(rig.releasePages, []);
  os.permission = 'granted';
  rig.releasePage = () => {
    os.permission = 'channel';
    return ok({ kind: 'gone', status: 404 });
  };
  await turn();
  assert.deepEqual(rig.releasePages, [7]);
  await turn();
  assert.deepEqual(rig.releasePages, [7]);
  os.permission = 'granted';
  await turn();
  assert.deepEqual(rig.releasePages, [7, 8]);
});

test('a later date moves both checks, and an early release found in the meantime cancels them', async () => {
  await hold();
  rig.clock = day - HOUR_MS;
  const moved = '20 Oct 2026 00:00:00 GMT';
  await rig.sink.putRaw(release(true, moved));
  await rig.sink.afterDocuments();
  assert.deepEqual(await readReminderChecks(rig.db, day), []);
  assert.equal((await readReminderChecks(rig.db, day + 6 * DAY_MS))[0]?.itemId, album);
  rig.clock = day;
  await rig.sink.putRaw(release(false, moved));
  await rig.sink.afterDocuments();
  assert.deepEqual(await readReminderChecks(rig.db, day + 6 * DAY_MS), []);
  assert.deepEqual(await readReminderChecks(rig.db, day + 7 * DAY_MS), []);
});

test('a missing flag leaves partial albums eligible, and never starts a watch for a Track or a known release', async () => {
  await hold();
  const [fact] = await readFacts(rig.db, rig.clock);
  assert.ok(fact);
  const unknown = { ...fact, preorder: null, playing: 2, total: 12, day: null };
  assert.ok(eligibleAlbum(unknown, day));
  assert.ok(eligibleAlbum({ ...unknown, playing: 12, preorder: true }, day));
  assert.equal(eligibleAlbum({ ...unknown, playing: 12 }, day), false);
  assert.equal(eligibleAlbum({ ...unknown, key: 't:1' }, day, true), false);
  assert.equal(eligibleAlbum({ ...unknown, wishlisted: false }, day, true), false);
  assert.equal(eligibleAlbum({ ...unknown, playing: 11, total: 13, preorder: false }, day, true), false);
});

test('an undated import waits behind the due album and another Fan never inherits its checks', async () => {
  await hold([album, 7, 8, 9]);
  await choose('always');
  const checks = await readReminderChecks(rig.db, day + HOUR_MS);
  assert.deepEqual(checks.map((check) => check.itemId), [album, 7]);
  await save(rig.db, { ...await selection(rig.db, FAN.fanId), owner: FAN.fanId + 1 });
  assert.deepEqual(await readReminderChecks(rig.db, day + HOUR_MS), []);
});

test('a repeating wishlist flag cannot delay the release-day attempt or its next retry', async () => {
  await hold();
  for (const ms of [day, day + HOUR_MS, day + 7 * HOUR_MS]) {
    rig.clock = ms;
    await rig.sink.putRaw(wishlist(1, [album]));
    await rig.sink.afterDocuments();
    assert.equal((await readFacts(rig.db, rig.clock))[0]?.observedAt, ms);
    await turn();
    assert.equal(rig.releasePages.length, ms > day + HOUR_MS ? 2 : 1);
  }
});

test('a subscribed Page checks a held pre-order after a silent catalog and changed feed entry', async () => {
  await rig.sink.patchGatherState({ identity: FAN, initialWalkDone: true });
  const catalog = async (preorder?: boolean) => {
    const item = discographyItem({ item_id: album, item_url: PREORDER_URL, is_preorder: preorder, release_date: new Date(day).toISOString() });
    await rig.sink.putRaw({ endpoint: 'band_details', fetchedAt: at(), payload: bandDetailsPayload({ items: [item] }) });
    await rig.sink.afterDocuments();
  };
  await catalog(true);
  await save(rig.db, changed(await selection(rig.db, FAN.fanId), { pages: { [BAND_ID]: 'full' } }, rig.clock));
  assert.deepEqual(await readReminderChecks(rig.db, day), [], 'an unfollowed Page does not qualify');
  await followBands([BAND_ID]);
  assert.deepEqual(await readReminderChecks(rig.db, day - HOUR_MS), []);
  rig.clock = day;
  await catalog();
  const entry = preorderNrEntry({ is_preorder: false, new_date: at(), story_date: at() });
  await rig.sink.putRaw({ endpoint: 'fan_dash_feed_updates', fetchedAt: at(), payload: feedPayload({ entries: [entry] }) });
  await rig.sink.afterDocuments();
  assert.equal((await readFacts(rig.db, day))[0]?.releasedAt, null);
  rig.releasePage = () => ok({ kind: 'page', document: release(false) });
  await turn();
  assert.deepEqual(rig.releasePages, [album]);
  assert.ok((await readFacts(rig.db, rig.clock))[0]?.releasedAt);
  assert.deepEqual(await readReminderChecks(rig.db, day + DAY_MS), []);
});

test('release-page rate limits survive a new turn and a cancelled queued check never starts', async (t) => {
  await hold([album, 7, 8, 9]);
  await choose('always', { 'a:7': false });
  rig.releasePage = () => ({ kind: 'error', status: 429, retryAfterMs: HOUR_MS });
  await turn();
  rig.clock += HOUR_MS / 2;
  await turn();
  assert.deepEqual(rig.releasePages, [8]);
  rig.clock += HOUR_MS;
  const read = t.mock.method(session, 'fetchReleasePage', async () => {
    await choose('off');
    return ok({ kind: 'gone', status: 404 });
  });
  await turn();
  assert.equal(read.mock.callCount(), 1);
  assert.deepEqual(await readReminderChecks(rig.db, rig.clock), []);
});
