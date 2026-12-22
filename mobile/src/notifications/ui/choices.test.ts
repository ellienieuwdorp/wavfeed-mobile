/// <reference types="node" />
/** First sign-in, restored choices, followed Pages and independent schedules (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { followingBandsFirstPage } from '../../../test/fixtures';
import { testDb } from '../../../test/nodeDb';
import { DEMO_FAN_ID } from '../../demo/fan';
import { FOLLOWING_BANDS_ENDPOINT, WISHLIST_ITEMS_ENDPOINT } from '../../domain/endpoints';
import { createGatherSink } from '../../state/gatherSink';
import { saveSignIn } from '../../state/signIn';
import { IDENTITY_KEY, writeKv } from '../../store/kv';
import { ensureProjectionVersion, fold, PROJECTION_VERSION_KEY } from '../../store/projection';
import { insertRawDocument } from '../../store/rawDocuments';
import { save, selection } from '../preferences';
import { selected, NO_REMINDERS as off } from '../types';
import { backgroundDetail, summary } from './choices';
import { clock, weekdayMarks, words } from './copy';
import { fridayChoices, roundupTimes } from '../calendar';
import { finishInvitation, needsInvitation, offerSetup, takeSetup } from './firstRun';
import { followedPages, pageDetail, selectedFirst } from './followed';

test('a fresh sign-in or Demo replacement offers setup once, never for a different Fan or a reconnect', async (t) => {
  for (const demo of [false, true]) {
    const db = await testDb(t);
    const active = () => true;
    const signIn = () => saveSignIn({ db, setGather() {}, invalidate() {} }, { fanId: 7, username: null }, new AbortController().signal);
    if (demo) await writeKv(db, IDENTITY_KEY, { fanId: DEMO_FAN_ID });
    assert.equal(await takeSetup(db, 7, active), false);
    await signIn();
    assert.equal(await needsInvitation(db, 7), false);
    assert.equal(await takeSetup(db, 8, active), false);
    assert.equal(await takeSetup(db, 7, () => false), false);
    assert.equal(await takeSetup(db, 7, active), true);
    assert.equal(await needsInvitation(db, 7), false);
    assert.equal(await takeSetup(db, 7, active), false);
    await signIn();
    assert.equal(await takeSetup(db, 7, active), false);
  }
});

test('a returning Fan sees one invitation, without creating preferences or overwriting pending setup', async (t) => {
  const db = await testDb(t);
  assert.equal(await needsInvitation(db, 7), false);
  await writeKv(db, IDENTITY_KEY, { fanId: 7 });
  assert.equal(await needsInvitation(db, 8), false);
  await finishInvitation(db, 8);
  assert.equal(await needsInvitation(db, 7), true);
  await finishInvitation(db, 7);
  assert.equal(await needsInvitation(db, 7), false);
  assert.equal(await takeSetup(db, 7, () => true), false);
  await offerSetup(db, 7);
  await finishInvitation(db, 7);
  assert.equal(await takeSetup(db, 7, () => true), true);
});

test('already configured Fans skip the invitation even with reminders off', async (t) => {
  const db = await testDb(t);
  await writeKv(db, IDENTITY_KEY, { fanId: 7 });
  await save(db, await selection(db, 7));
  assert.equal(await needsInvitation(db, 7), false);
});

test('the first follow batch and continuations populate the picker before a Sweep, including on upgrade', async (t) => {
  const db = await testDb(t);
  const at = '2026-10-10T12:00:00.000Z';
  const follow = async (payload: unknown) => {
    await insertRawDocument(db, { endpoint: FOLLOWING_BANDS_ENDPOINT, payload, fetchedAt: at });
    assert.equal((await fold(db)).documentsFailed, 0);
  };
  await follow(followingBandsFirstPage([12, 14]));
  assert.deepEqual((await followedPages(db)).map((row) => [row.name, row.imageId]), [['Band 12', 40118822], ['Band 14', 40118822]]);
  await follow({ page: 2, followingBands: { followeers: [{ id: 21, name: 'Coda', image_id: null }], more_available: false } });
  const items = [14, 21, 21, 99].map((band_id, i) => ({ band_id, item_type: 'album', item_id: 50 + i }));
  await insertRawDocument(db, { endpoint: WISHLIST_ITEMS_ENDPOINT, fetchedAt: at, payload: {
    snapshot_started_at: at, request: { older_than_token: `${Date.parse(at) / 1000}::a::` },
    response: { items: [...items, items[0]], more_available: false },
  } });
  assert.equal((await fold(db)).documentsFailed, 0);
  const ranked = await followedPages(db);
  assert.deepEqual(ranked.map((row) => [row.name, row.imageId, row.wishlisted]), [
    ['Coda', null, 2], ['Band 14', 40118822, 1], ['Band 12', 40118822, 0],
  ]);
  assert.deepEqual(selectedFirst(ranked, { 12: 'all' }).map((row) => row.id), ['12', '21', '14']);
  assert.deepEqual(selectedFirst(ranked, {}, new Map([['14', 0], ['12', 1]])).map((row) => row.id), ['14', '12', '21']);
  await writeKv(db, PROJECTION_VERSION_KEY, 12);
  await db.execAsync('delete from pages');
  assert.equal(await ensureProjectionVersion(db), true);
  assert.deepEqual(await followedPages(db), ranked);
});

test('follow names supersede wishlist credits, preserve catalog names and accept later Page links', async (t) => {
  const db = await testDb(t);
  const at = '2026-10-10T12:00:00.000Z';
  await db.execAsync(`
    insert into pages(band_id, name, first_seen_at, last_seen_at, catalog_read_at) values
      (3, 'Artist credit', '', '', null), (4, 'Catalog name', '', '', '2026-09-01');`);
  await insertRawDocument(db, { endpoint: FOLLOWING_BANDS_ENDPOINT, payload: followingBandsFirstPage([3, 4, 5]), fetchedAt: at });
  await fold(db);
  const items = [{ band_id: 5, band_name: 'Other credit', band_url: 'https://label.bandcamp.com', item_type: 'album', item_id: 11, item_title: 'Music' }];
  await insertRawDocument(db, { endpoint: WISHLIST_ITEMS_ENDPOINT, fetchedAt: at, payload: {
    snapshot_started_at: at, response: { items, more_available: false },
  } });
  await fold(db);
  assert.deepEqual((await followedPages(db)).map((row) => [row.name, row.url]), [
    ['Band 5', 'https://label.bandcamp.com'], ['Band 3', null], ['Catalog name', null],
  ]);
});

test('pick only followed Pages, retaining two labels with the same name and different IDs', async (t) => {
  const db = await testDb(t);
  await db.execAsync(`
    insert into pages(band_id, name, first_seen_at, last_seen_at) values
      (3, 'A', '', ''), (4, 'A', '', ''), (5, 'B', '', '');
    insert into follows values (3, '', ''), (4, '', '');`);
  assert.deepEqual((await followedPages(db)).map((row) => [row.id, row.duplicates]), [['3', 2], ['4', 2]]);
});

test('even a single Page is an opt-in, a cancelled watch is not, and permission gates effective delivery', () => {
  const pages = { ...off, pages: { '3': 'full' } } as const;
  assert.equal(selected({ ...off, watches: { 'a:1': false } }), false);
  assert.equal(summary(off, 'granted'), words.off);
  assert.equal(summary({ ...off, paused: false }, 'granted'), 'No alerts selected');
  assert.equal(summary({ ...pages, paused: true }, 'granted'), words.off);
  assert.equal(summary(pages, 'undetermined'), words.pending);
  assert.equal(summary(pages, 'granted'), words.on);
  assert.equal(summary(pages, 'denied'), words.denied);
  assert.equal(summary(pages, 'unavailable'), words.unavailable);
  assert.equal(summary(pages, 'channel'), words.channelOff);
  assert.equal(summary(pages, 'retryable'), words.pending);
  const background = { answer: true, on: true, allowed: true };
  assert.equal(backgroundDetail(pages, background), undefined);
  assert.equal(backgroundDetail({ ...off, friday: true, frequency: 'daily' }, { ...background, on: false }), undefined);
  assert.equal(backgroundDetail({ ...pages, paused: true }, { ...background, allowed: false }), undefined);
  assert.equal(clock(5, 'en-US', true), '00:05');
  assert.match(clock(1085, 'en-GB', false), /6:05\s*pm/i);
  assert.match(clock(1085, 'en-US'), /6:05\s*PM/);
  assert.equal(clock(1085, 'en-GB'), '18:05');
});

test('weekdays shorten to two letters, or to the narrow names where two letters repeat', () => {
  assert.deepEqual(weekdayMarks('en-US'), ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
  assert.deepEqual(weekdayMarks('nl-NL'), ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za']);
  const arabic = weekdayMarks('ar');
  assert.ok(new Set(arabic).size > 1 && arabic.every((mark) => mark.length === 1));
});

const now = new Date('2027-02-04T20:00Z');

test('Tokyo offers real local choices, preserves Saturday on restore and advances after delivery', (t) => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  process.env.TZ = 'Asia/Tokyo';
  const friday = { ...off, friday: true, fridaySince: now.getTime() };
  const options = fridayChoices(now, friday);
  assert.ok(options);
  assert.deepEqual(options.at, new Date(2027, 1, 5, 18));
  assert.deepEqual(options.ranges.map(({ day, first, last }) => [day, first, last]), [[5, 1020, 1439], [6, 0, 1019]]);
  const saturday = { ...friday, fridayDay: 6, fridayMinute: 600, frequency: 'weekly' } as const;
  assert.deepEqual(fridayChoices(now, saturday)?.at, new Date(2027, 1, 6, 10));
  assert.equal(roundupTimes(saturday, now)[0]?.at, new Date(2027, 1, 6, 10).getTime());
  const after = fridayChoices(new Date(2027, 1, 6, 11), saturday);
  assert.ok(after);
  assert.equal(after.at.getMonth(), 2);
  assert.equal(after.ranges[0]?.date.getMonth(), 2);
  assert.deepEqual(fridayChoices(now, { ...friday, minute: 1080 }), options);
  assert.equal(fridayChoices(new Date(2028, 0), friday), undefined);
});

test('Page ranking combines confirmed purchases with wishlist items once, scoped to this Fan', async (t) => {
  const db = await testDb(t);
  await writeKv(db, IDENTITY_KEY, { fanId: 7 });
  const sink = createGatherSink({ db, setGather() {}, invalidate() {} });
  await db.execAsync(`
    insert into pages(band_id, name, first_seen_at, last_seen_at) values (1,'A','',''),(2,'B','','');
    insert into follows values (1,'',''),(2,'','');
    insert into wishlist_items(item_type,item_id,band_id,last_seen_snapshot_at) values ('a',1,2,''), ('a',2,1,''), ('a',3,2,''), ('a',4,1,'');`);
  async function snapshot(purchases: Record<string, number>) {
    const { id } = await sink.putRaw({ endpoint: 'collection_items', fetchedAt: new Date().toISOString(), payload: { fanId: 7, purchases } });
    await sink.patchGatherState({ collection: { fanId: 7, askedAt: 1, fetchedAt: 1, next: null, pending: [], published: [id] } });
    return followedPages(db);
  }
  const both = await snapshot({ a1: 2, t1: 2, t9: 9 });
  assert.deepEqual(both.map((p) => [p.name, p.owned, p.wishlisted]), [['B', 2, 1], ['A', 0, 2]]);
  assert.ok(both[0]);
  assert.equal(pageDetail(both[0]), '2 in your collection · 1 on your wishlist');
  assert.equal(pageDetail(both[0], words.full), words.full);
  const cleared = await snapshot({});
  assert.equal(cleared[0]?.name, 'A');
  assert.equal(cleared[0].owned, 0);
  assert.deepEqual(await snapshot({ a1: 2, t1: 2, t9: 9 }), both);
  await writeKv(db, IDENTITY_KEY, { fanId: 8 });
  assert.deepEqual(await followedPages(db), cleared);
});

test('same-name Pages show the Bandcamp address from either follow batch, even in an older store', async (t) => {
  const db = await testDb(t);
  const profile = (band_id: number, subdomain: string) => ({ band_id, name: 'Echo', url_hints: { subdomain } });
  const batches = [
    { item_cache: { following_bands: { 3: profile(3, 'echo') } }, following_bands: { item_count: 3 } },
    { followeers: [profile(4, 'echo-2'), profile(5, 'not/a/host')], more_available: false },
  ];
  for (const [index, followingBands] of batches.entries()) {
    await insertRawDocument(db, { endpoint: FOLLOWING_BANDS_ENDPOINT, fetchedAt: new Date().toISOString(), payload: { page: index + 1, followingBands } });
  }
  await fold(db);
  const pages = await followedPages(db);
  assert.deepEqual(pages.map((row) => pageDetail(row)), ['echo.bandcamp.com', 'echo-2.bandcamp.com', undefined]);
  await db.execAsync('update pages set url = null');
  assert.deepEqual(await followedPages(db), pages);
});
