/// <reference types="node" />
/** Release evidence survives replay and only a public read can confirm availability (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  BAND_ID, bandDetailsPayload, discographyItem, feedPayload, followingBandsFirstPage, fpEntry,
  ITEM_ID, ITEM_URL, nrEntry, releasePagePayload,
} from '../../test/fixtures';
import { testDb } from '../../test/nodeDb';
import { BAND_DETAILS_ENDPOINT, FEED_UPDATES_ENDPOINT, FOLLOWING_BANDS_ENDPOINT, RELEASE_PAGE_ENDPOINT, WISHLIST_ITEMS_ENDPOINT } from '../domain/endpoints';
import { fold, rebuild, REPLAY_THROUGH_KEY } from '../store/projection';
import { readKv } from '../store/kv';
import { insertRawDocument } from '../store/rawDocuments';
import { readFacts } from './facts';
import { individuals } from './individual';
import { planRoundups } from './roundup';
import { NO_REMINDERS, type Preferences } from './types';

const first = '2026-10-10T12:00:00.000Z';
const next = '2026-10-11T12:00:00.000Z';
const later = '2026-10-12T12:00:00.000Z';
const today = '2026-10-11T00:00:00.000Z';
const future = '2026-11-02T00:00:00.000Z';
const old = '2015-03-26T00:00:00.000Z';
const album = { tralbum_type: 'a', tralbum_id: ITEM_ID, band_id: BAND_ID, band_name: 'Label', item_title: 'Dunes', item_url: ITEM_URL };

async function put(db: SQLiteDatabase, endpoint: string, fetchedAt: string, payload: unknown) {
  await insertRawDocument(db, { endpoint, fetchedAt, payload });
  assert.equal((await fold(db)).documentsFailed, 0);
}

function wishlist(db: SQLiteDatabase, at: string, items: unknown[]) {
  return put(db, WISHLIST_ITEMS_ENDPOINT, at, {
    snapshot_started_at: at, request: { older_than_token: `${Date.parse(at) / 1000}::a::` }, response: { items, more_available: false },
  });
}

function page(db: SQLiteDatabase, at: string, isPreorder: unknown, fields: Record<string, unknown> = {}) {
  const tralbum = { id: ITEM_ID, is_preorder: isPreorder, current: { release_date: future, publish_date: first }, ...fields };
  return put(db, RELEASE_PAGE_ENDPOINT, at, releasePagePayload({ tralbum }));
}

function catalog(db: SQLiteDatabase, at: string, items: unknown[]) {
  return put(db, BAND_DETAILS_ENDPOINT, at, bandDetailsPayload({ items }));
}

async function fact(db: SQLiteDatabase) {
  const rows = await readFacts(db, Date.parse(later));
  assert.equal(rows.length, 1);
  assert.ok(rows[0]);
  return rows[0];
}

test('a wishlist-only album can be dated and replayed, and a damaged snapshot cannot unheart it', async (t) => {
  const db = await testDb(t);
  await wishlist(db, first, [
    { ...album, artist: 'Mila', item_art: { art_id: 42 } },
    { ...album, tralbum_type: 't', tralbum_id: 2, album_id: ITEM_ID, album_title: 'Dunes' },
  ]);
  assert.deepEqual(await fact(db), {
    key: `a:${ITEM_ID}`, title: 'Dunes', artist: 'Mila', bandId: String(BAND_ID), artId: '42', day: null,
    announcedAt: null, releasedAt: null, onSaleAt: null, followed: false, wishlisted: true, preorder: null,
    observedAt: null, url: ITEM_URL, playing: null, total: null,
  });
  await page(db, next, true, { artist: 'Mila & Max', trackinfo: [{ id: 2, title: 'Sand', streaming: 1, file: { 'mp3-128': 'https://example.com/song' } }] });
  await wishlist(db, later, [{}]);
  const held = await fact(db);
  assert.deepEqual([held.wishlisted, held.artist, held.day, held.playing, held.total, held.releasedAt], [true, 'Mila & Max', '2026-11-02', 1, 1, null]);
  await rebuild(db);
  assert.deepEqual(await fact(db), held);
  await wishlist(db, '2026-10-13T10:00:00Z', []);
  assert.equal((await fact(db)).wishlisted, false);
});

test('missing flags and an unrelated page leave the pre-order intact. A fresh false confirms early once', async (t) => {
  const db = await testDb(t);
  await wishlist(db, first, [{ ...album, band_name: undefined }]);
  await page(db, first, true);
  assert.equal((await fact(db)).artist, 'Nightgraft Recordings');
  await page(db, next, undefined);
  await page(db, next, false, { id: 999 });
  const held = await fact(db);
  assert.deepEqual([held.announcedAt, held.preorder, held.observedAt, held.releasedAt], [Date.parse(first), true, Date.parse(first), null]);
  await page(db, next, false);
  await page(db, later, false, { artist: 'Mila' });
  const out = await fact(db);
  assert.deepEqual([out.day, out.preorder, out.observedAt, out.releasedAt], ['2026-11-02', false, Date.parse(later), Date.parse(next)]);
  await rebuild(db);
  assert.deepEqual(await fact(db), out);
});

test('only new additions after a catalog baseline announce. Old imports, missing flags and the day alone cannot release', async (t) => {
  const db = await testDb(t);
  await put(db, FOLLOWING_BANDS_ENDPOINT, first, followingBandsFirstPage());
  const item = (id: number, date: string, preorder?: boolean) => discographyItem({ item_id: id, release_date: date, is_preorder: preorder });
  const base = [item(1, future, true), item(2, today), item(3, old, false)];
  await catalog(db, first, base);
  await catalog(db, next, [...base, item(4, future, true), item(5, old, false), item(6, today, false),
    item(7, first, false), item(8, '2026-10-09T00:00:00.000Z', false), item(9, first)]);
  const rows = await readFacts(db, Date.parse(later));
  assert.ok(rows.every((r) => r.followed));
  assert.deepEqual(rows.map((r) => [r.key, r.preorder, r.announcedAt, r.releasedAt, r.onSaleAt]), [
    ['a:8', false, null, null, null], ['a:7', false, null, Date.parse(next), Date.parse(first)], ['a:9', null, null, null, null],
    ['a:2', null, null, null, null], ['a:6', false, Date.parse(next), Date.parse(next), Date.parse(today)],
    ['a:1', true, null, null, null], ['a:4', true, Date.parse(next), null, null],
  ]);
  await catalog(db, later, [item(1, future, false)]);
  assert.equal((await readFacts(db, Date.parse(later))).find((r) => r.key === 'a:1')?.releasedAt, Date.parse(later));
});

test('a reobserved catalog body uses its own time and conflicting reads cannot confirm', async (t) => {
  const db = await testDb(t);
  const items = (preorder: boolean) => [discographyItem({ item_id: ITEM_ID, release_date: future, is_preorder: preorder })];
  await catalog(db, first, items(false));
  await catalog(db, next, items(true));
  await catalog(db, later, items(false));
  await rebuild(db);
  assert.equal((await fact(db)).releasedAt, Date.parse(later));
  await page(db, later, true);
  const held = await fact(db);
  assert.deepEqual([held.preorder, held.releasedAt], [null, null]);
});

test('a direct sale is confirmed when read on its day or the next, counts once and never crosses a later opt-in', async (t) => {
  const story = '2026-10-10T20:00:00.000Z';
  for (const [at, confirmed] of [['2026-10-10T21:00:00.000Z', true], [next, true], [later, false]] as const) {
    const db = await testDb(t);
    await put(db, FOLLOWING_BANDS_ENDPOINT, first, followingBandsFirstPage());
    await put(db, FEED_UPDATES_ENDPOINT, at, feedPayload({ entries: [nrEntry({ story_date: '2026-10-10T20:30:00.000Z', is_preorder: false })] }));
    await page(db, at, false, { current: { release_date: first, publish_date: story } });
    await page(db, '2026-10-12T13:00:00.000Z', false, { current: { release_date: first } });
    await rebuild(db);
    const now = Date.parse('2026-10-13T00:00:00Z');
    const [held] = await readFacts(db, now);
    assert.ok(held);
    const [sale, read] = [Date.parse(story), Date.parse(at)];
    assert.deepEqual([held.announcedAt, held.releasedAt, held.onSaleAt], confirmed ? [sale, read, sale] : [sale, null, null]);
    const replay = await readFacts(db, now, (await readKv<number>(db, REPLAY_THROUGH_KEY)) ?? 0);
    for (const [since, count] of [[sale - 1, confirmed ? 1 : 0], [sale + 1, 0], [read - 1, 0]] as const) {
      const prefs: Preferences = { ...NO_REMINDERS, pages: { [BAND_ID]: 'full' }, frequency: 'daily', since };
      const saved = { owner: 1, prefs, pagesSince: { [BAND_ID]: since }, watchesSince: {}, alwaysSince: 0 };
      assert.equal(individuals(saved, [held], new Map(), new Date(read)).length, count);
      assert.deepEqual(individuals(saved, replay, new Map(), new Date(read)), []);
      assert.equal(individuals(saved, replay, new Map(), new Date(read), new Set(['out:' + held.key])).length, count);
      const mornings = [11, 12, 13].map((day) => new Date(2026, 9, day, 9, 30));
      const counted: Date[] = mornings.filter((now) => planRoundups(prefs, [held], now, now.getTime())[0]?.at === now.getTime() + 30 * 60_000);
      assert.equal(counted.length, count);
    }
  }
});

test('a repair cannot turn an old pre-order story into a new release, and a purchase cannot confirm one', async (t) => {
  const db = await testDb(t);
  await put(db, FEED_UPDATES_ENDPOINT, first, feedPayload({ entries: [nrEntry({ story_date: old, is_preorder: true })] }));
  await wishlist(db, first, [album]);
  await put(db, FEED_UPDATES_ENDPOINT, next, feedPayload({ entries: [fpEntry({ story_date: next })] }));
  assert.equal((await fact(db)).preorder, null);
  await page(db, later, false, { current: { release_date: old } });
  const held = await fact(db);
  assert.deepEqual([held.announcedAt, held.releasedAt], [Date.parse(old), null]);
});

test('a page needs a matching response id and consistent album evidence', async (t) => {
  const db = await testDb(t);
  await wishlist(db, first, [{ ...album, is_preorder: true }]);
  const before = await fact(db);
  for (const fields of [{ id: undefined }, { album_is_preorder: true }, { current: { album_id: 999 } }]) {
    await page(db, next, false, fields);
    const held = await fact(db);
    assert.deepEqual([held.preorder, held.observedAt, held.announcedAt, held.releasedAt], [true, before.observedAt, null, null]);
  }
  await page(db, later, false, { id: undefined, current: { id: ITEM_ID, type: 'album' } });
  const out = await fact(db);
  assert.equal(out.releasedAt, Date.parse(later));
  await rebuild(db);
  assert.deepEqual(await fact(db), out);
});

test('conflicting catalog flags cannot end a pre-order', async (t) => {
  const db = await testDb(t);
  const item = discographyItem({ item_id: ITEM_ID, release_date: future, is_preorder: true });
  await catalog(db, first, [item]);
  const held = await fact(db);
  const out = { ...item, is_preorder: false };
  await catalog(db, next, [{ ...out, album_is_preorder: true }]);
  assert.deepEqual(await fact(db), held);
  await catalog(db, later, [item, out]);
  await rebuild(db);
  assert.deepEqual(await fact(db), held);
});

for (const source of ['purchase', 'wishlist']) {
  test(`an album first seen by ${source} can still be new to the publishing Page's catalog`, async (t) => {
    const db = await testDb(t);
    await put(db, FOLLOWING_BANDS_ENDPOINT, first, followingBandsFirstPage());
    await catalog(db, first, []);
    if (source === 'wishlist') await wishlist(db, today, [album]);
    else await put(db, FEED_UPDATES_ENDPOINT, today, feedPayload({ entries: [fpEntry({ story_date: today })] }));
    const heldBeforeCatalog = await db.getFirstAsync<{ announced_at: string | null }>(
      "select announced_at from releases where item_type = 'a' and item_id = ?", [ITEM_ID],
    );
    assert.equal(heldBeforeCatalog?.announced_at, null);
    const item = discographyItem({ item_id: ITEM_ID, release_date: today, is_preorder: false });
    await catalog(db, next, [item]);
    const out = await fact(db);
    assert.deepEqual([out.followed, out.announcedAt, out.releasedAt], [true, Date.parse(next), Date.parse(next)]);
    await catalog(db, later, [{ ...item, title: 'Updated' }]);
    await rebuild(db);
    const held = await fact(db);
    assert.deepEqual([held.announcedAt, held.releasedAt, held.observedAt], [out.announcedAt, out.releasedAt, Date.parse(later)]);
  });
}

test('an undetermined first catalog entry stays historical through same-day enrichment and repeat reads', async (t) => {
  const db = await testDb(t);
  await put(db, FOLLOWING_BANDS_ENDPOINT, first, followingBandsFirstPage());
  const item = discographyItem({ item_id: ITEM_ID, release_date: today, is_preorder: undefined });
  await catalog(db, today, [item]);
  await page(db, next, false, { current: { release_date: today, publish_date: today } });
  const held = await fact(db);
  assert.deepEqual([held.preorder, held.observedAt, held.announcedAt, held.releasedAt], [false, Date.parse(next), null, null]);
  await catalog(db, '2026-10-11T13:00:00Z', [{ ...item, is_preorder: false }]);
  await rebuild(db);
  const repeated = await fact(db);
  assert.deepEqual([repeated.announcedAt, repeated.releasedAt], [null, null]);
});
