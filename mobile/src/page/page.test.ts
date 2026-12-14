/// <reference types="node" />
/** Page identity, catalog reach and replay through the session and the phone's store (ADR-0031). */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { BandcampSession, PACING_MAX_MS } from '@/bandcamp/session';
import { BAND_DETAILS_PATH, type BandcampDocument } from '@/bandcamp/wire';
import { DEMO_FAN_ID } from '@/demo/fan';
import { BAND_DETAILS_ENDPOINT, FEED_UPDATES_ENDPOINT, FOLLOWING_BANDS_ENDPOINT, RELEASE_PAGE_ENDPOINT } from '@/domain/endpoints';
import { readBandDetails } from '@/fetcher/bandDetails';
import { createGatherSink, readBackoff } from '@/state/gatherSink';
import { putRaw } from '@/state/land';
import { rebuild } from '@/store/projection';
import { readSweepDue } from '@/store/queries';

import {
  BAND_ID, FAN_ID, ITEM_ID, UPCOMING_ITEM_ID, bandDetailsPayload, discographyItem, feedPayload, followingBandsFirstPage,
  fpEntry, nrEntry, releasePagePayload,
} from '../../test/fixtures';
import { testDb } from '../../test/nodeDb';
import { loadCatalog } from './catalog';
import { pageId, publisher, readPage } from './page';

const id = String(BAND_ID);
const key = { itemType: 'a', itemId: String(ITEM_ID) } as const;
const now = new Date('2026-09-13T23:59:59Z');

async function store(t: TestContext) {
  const db = await testDb(t);
  const deps = { db, invalidate: () => undefined };
  const land = (doc: BandcampDocument) => putRaw(deps, doc);
  const add = (endpoint: string, payload: unknown) => land({ endpoint, payload, fetchedAt: now.toISOString() });
  const app = { ...deps, setGather: () => undefined, gather: { identity: { fanId: FAN_ID, username: null } }, session: new BandcampSession(), putRaw: land };
  return { db, app, add };
}

test('a sparse feed never promotes the first artist or a label credit to the Page name', async (t) => {
  const { db, add } = await store(t);
  const entries = [fpEntry({ band_name: 'First artist' }), nrEntry({ item_id: 23, band_name: 'Various Artists' })];
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries, bandInfo: {} }));
  assert.equal(await publisher(db, key), id);
  const page = await readPage(db, id, now);
  assert.equal(page?.name, 'nightgraft.bandcamp.com');
  assert.deepEqual(page.releases.map((r) => [r.artistCredit, r.buyers.length]), [['Various Artists', 0], ['First artist', 1]]);
  await add(RELEASE_PAGE_ENDPOINT, releasePagePayload());
  assert.equal((await readPage(db, id, now))?.name, 'Nightgraft Recordings');
  await add(BAND_DETAILS_ENDPOINT, bandDetailsPayload({ details: { name: 'Nightgraft Records' } }));
  assert.equal((await readPage(db, id, now))?.name, 'Nightgraft Records');
  await add(FOLLOWING_BANDS_ENDPOINT, followingBandsFirstPage());
  assert.equal((await readPage(db, id, now))?.followed, true);
});

test('missing and invalid ids cannot open a different Page, even when titles or numeric ids match', async (t) => {
  const { db, add, app } = await store(t);
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries: [fpEntry({ band_id: undefined })] }));
  assert.equal(await publisher(db, key), null);
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries: [fpEntry()] }));
  assert.equal(await publisher(db, { ...key, itemType: 't' }), null);
  assert.equal((await readPage(db, id, now))?.name, 'Nightgraft Recordings');
  for (const invalid of ['', '0', '-1', '1e2', '1.0', '01', '9007199254740992', [id], undefined]) assert.equal(pageId(invalid), null);
  const sent = t.mock.method(globalThis, 'fetch', () => assert.fail());
  assert.equal(await loadCatalog(app, '123'), 'unavailable');
  assert.equal(await loadCatalog({ ...app, gather: { identity: { fanId: DEMO_FAN_ID, username: null } } }, id), 'unavailable');
  await add(FOLLOWING_BANDS_ENDPOINT, followingBandsFirstPage());
  assert.equal(await loadCatalog(app, id), 'unavailable');
  assert.equal(sent.mock.callCount(), 0);
});

test('one public read extends only the held catalog, dates by GMT, carries early buyers and replays unchanged', async (t) => {
  const { db, add, app } = await store(t);
  const items = [
    discographyItem({ item_url: undefined }),
    discographyItem({ item_id: 42, release_date: '20 Sep 2026 00:00:00 GMT' }),
    discographyItem({ item_id: 41, release_date: '16 Aug 2026 00:00:00 GMT', is_preorder: false }),
    discographyItem({ item_id: 99, band_id: 999, band_name: 'Another page' }),
  ];
  const payload = bandDetailsPayload({ items });
  const sent = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `https://bandcamp.com${BAND_DETAILS_PATH}?band_id=${id}`);
    assert.equal(init.credentials, 'omit');
    return Response.json(payload.bandDetails);
  });
  const track = fpEntry({ item_type: 't', album_id: UPCOMING_ITEM_ID });
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries: [track, nrEntry({ item_id: 40 })] }));
  assert.equal((await readPage(db, id, now))?.followed, false);
  assert.equal(sent.mock.callCount(), 0);
  assert.deepEqual(await Promise.all([loadCatalog(app, id), loadCatalog(app, id)]), ['loaded', 'loaded']);
  assert.equal(sent.mock.callCount(), 1);
  const stored = await db.getFirstAsync<{ payload: string }>('select payload from raw_documents where endpoint = ?', [BAND_DETAILS_ENDPOINT]);
  assert.equal(stored?.payload, JSON.stringify(payload));
  const page = await readPage(db, id, now);
  assert.deepEqual(page?.upcoming.map((r) => r.itemId), [String(UPCOMING_ITEM_ID), '42']);
  assert.ok(page.catalogReadAt);
  assert.deepEqual(page.upcoming[0]?.buyers.map((f) => f.fanId), [String(FAN_ID)]);
  assert.deepEqual(page.releases.map((r) => r.itemId), ['41', '40']);
  const midnight = new Date('2026-09-14T00:00:00Z');
  assert.deepEqual((await readPage(db, id, midnight))?.releases.map((r) => r.itemId), [String(UPCOMING_ITEM_ID), '41', '40']);
  assert.deepEqual(await readSweepDue(db, now, 10), []);
  for (const table of ['follows', 'band_sweeps']) assert.equal(await db.getFirstAsync(`select * from ${table}`), null);
  assert.equal((await db.getAllAsync('select * from stories')).length, 2);
  await rebuild(db);
  assert.deepEqual(await readPage(db, id, now), page);
});

test('a refused read keeps held music and the Sweep cooldown blocks the next press', async (t) => {
  const { db, add, app } = await store(t);
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries: [fpEntry()] }));
  const before = await readPage(db, id, now);
  const sent = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }));
  assert.equal(await loadCatalog(app, id), 'failed');
  assert.ok((await readBackoff(db, 'band_details')).openUntil > Date.now());
  assert.equal(await loadCatalog(app, id), 'failed');
  assert.equal(sent.mock.callCount(), 1);
  assert.deepEqual(await readPage(db, id, now), before);
});

test('an incomplete response lands before being rejected and a confirmed empty catalog survives replay', async (t) => {
  const { db, add, app } = await store(t);
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries: [fpEntry()] }));
  const partial = await readPage(db, id, now);
  assert.equal(partial?.catalogReadAt, null);
  const malformed = { message: 'missing discography' };
  t.mock.method(globalThis, 'fetch', async () => Response.json(malformed));
  assert.equal(await loadCatalog(app, id), 'failed');
  const raw = await db.getFirstAsync<{ payload: string }>('select payload from raw_documents where endpoint = ?', [BAND_DETAILS_ENDPOINT]);
  assert.deepEqual(JSON.parse(raw?.payload ?? 'null'), { bandId: BAND_ID, bandDetails: malformed });
  assert.deepEqual(await readPage(db, id, now), partial);
  const other = String(BAND_ID + 1);
  await add(BAND_DETAILS_ENDPOINT, bandDetailsPayload({ items: [], bandId: Number(other) }));
  const page = await readPage(db, other, now);
  assert.ok(page?.catalogReadAt);
  assert.deepEqual([page.upcoming, page.releases], [[], []]);
  await rebuild(db);
  assert.deepEqual(await readPage(db, other, now), page);
});

test('a catalog tap jumps a waiting Sweep, and the refusal stops that Sweep at dispatch', async (t) => {
  const { db, add, app } = await store(t);
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries: [fpEntry()] }));
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: now.getTime() });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    return new Response('', { status: calls.length === 1 ? 404 : 429 });
  });
  await app.session.fetchBandDetails(1);
  const queued = readBandDetails(app.session, createGatherSink(app), 2, Date.now, {});
  assert.equal(await loadCatalog(app, id), 'failed');
  assert.equal(calls[1], `https://bandcamp.com${BAND_DETAILS_PATH}?band_id=${id}`);
  t.mock.timers.tick(PACING_MAX_MS);
  assert.equal(await queued, null);
  assert.equal(calls.length, 2);
  assert.equal((await readBackoff(db, 'band_details')).opens, 1);
});

test('a catalog tap queued during a Sweep waits for its refusal to land before testing the cooldown', async (t) => {
  const { db, add, app } = await store(t);
  await add(FEED_UPDATES_ENDPOINT, feedPayload({ entries: [fpEntry()] }));
  const onWire = Promise.withResolvers<void>();
  const sent = t.mock.method(globalThis, 'fetch', async () => {
    onWire.resolve();
    return new Response('', { status: 429 });
  });
  const sweep = readBandDetails(app.session, createGatherSink(app), 1, Date.now, {});
  await onWire.promise;
  const tap = loadCatalog(app, id);
  assert.equal((await sweep)?.kind, 'error');
  assert.equal(await tap, 'failed');
  assert.equal(sent.mock.callCount(), 1);
  assert.equal((await readBackoff(db, 'band_details')).opens, 1);
});
