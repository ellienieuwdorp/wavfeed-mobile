/// <reference types="node" />
/** First sign-in, restored choices, followed Pages and examples while history is still arriving (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testDb } from '../../../test/nodeDb';
import { DEMO_FAN_ID } from '../../demo/fan';
import { saveSignIn } from '../../state/signIn';
import { IDENTITY_KEY, writeKv } from '../../store/kv';
import { selected, NO_REMINDERS as off, type ReleaseFact } from '../types';
import { fridayChoices, summary } from './choices';
import { clock, occurrence, words } from './copy';
import { preview } from './example';
import { takeSetup } from './firstRun';
import { followedPages } from './followed';

test('a fresh sign-in or Demo replacement offers setup once, never for a different Fan or a reconnect', async (t) => {
  for (const demo of [false, true]) {
    const db = await testDb(t);
    const active = () => true;
    const signIn = () => saveSignIn({ db, setGather() {}, invalidate() {} }, { fanId: 7, username: null }, new AbortController().signal);
    if (demo) await writeKv(db, IDENTITY_KEY, { fanId: DEMO_FAN_ID });
    assert.equal(await takeSetup(db, 7, active), false);
    await signIn();
    assert.equal(await takeSetup(db, 8, active), false);
    assert.equal(await takeSetup(db, 7, () => false), false);
    assert.equal(await takeSetup(db, 7, active), true);
    assert.equal(await takeSetup(db, 7, active), false);
    await signIn();
    assert.equal(await takeSetup(db, 7, active), false);
  }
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
  assert.equal(summary(pages, 'undetermined'), words.pending);
  assert.equal(summary(pages, 'granted'), words.on);
  assert.equal(summary(pages, 'denied'), words.denied);
  assert.equal(summary(pages, 'unavailable'), words.unavailable);
  assert.match(clock(1085, 'en-US'), /6:05\s*PM/);
  assert.equal(clock(1085, 'en-GB'), '18:05');
});

const now = new Date('2027-02-04T20:00Z');

test('Tokyo offers real local choices, preserves Saturday on restore and advances after delivery', (t) => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  process.env.TZ = 'Asia/Tokyo';
  const friday = { ...off, friday: true, fridaySince: now.getTime() };
  const options = fridayChoices(now, friday);
  assert.deepEqual(options.at, new Date(2027, 1, 5, 18));
  assert.deepEqual(options.options.map(({ at }) => [at.getDay(), at.getHours()]), [[5, 18], [6, 10], [6, 14]]);
  const saturday = { ...friday, fridayMinute: 600, frequency: 'weekly' } as const;
  assert.deepEqual(fridayChoices(now, saturday).at, new Date(2027, 1, 6, 10));
  assert.equal(preview('friday', saturday, now, []).delivery, occurrence(new Date(2027, 1, 6, 10)));
  assert.equal(preview('roundup', saturday, now, []).delivery, occurrence(new Date(2027, 1, 5, 10)));
  const after = fridayChoices(new Date(2027, 1, 6, 11), saturday);
  assert.equal(after.at?.getMonth(), 2);
  assert.equal(after.options[0]?.at.getMonth(), 2);
  assert.deepEqual(fridayChoices(now, { ...friday, minute: 1080 }).options, []);
  assert.equal(fridayChoices(new Date(2028, 0), friday).at, null);
});

const album: ReleaseFact = {
  key: 'a:1', day: '2027-02-05', bandId: '4', title: 'Sand', artist: 'Dunes', artId: '5',
  announcedAt: null, releasedAt: null, wishlisted: true, followed: false, url: '',
  preorder: true, observedAt: now.getTime(), playing: 2, total: 12,
};

test('a real wishlist preview needs a partly playable Upcoming album. Hold a match when another arrives', () => {
  const sample = preview('wishlist', off, now, []);
  assert.equal(sample.caption, words.example);
  for (const change of [{ wishlisted: false }, { playing: 12 }, { playing: 0 }, { day: '2027-02-04' }, { preorder: null }, { key: 't:1' }]) {
    assert.deepEqual(preview('wishlist', off, now, [{ ...album, ...change }]), sample);
  }
  const match = preview('wishlist', off, now, [album]);
  assert.equal(match.body, 'Dunes · Sand');
  const second = { ...album, key: 'a:2' };
  assert.deepEqual(preview('wishlist', off, now, [second, album], album.key), match);
  assert.equal(preview('wishlist', off, now, [{ ...album, artId: null }, second], album.key).key, second.key);
});

test('a roundup example needs a recent release from a followed Page, never a wishlist or backfill guess', () => {
  const out = { ...album, followed: true, day: '2027-02-02', preorder: false, releasedAt: Date.parse('2027-02-02T10:00Z') };
  assert.equal(preview('roundup', off, now, [album]).caption, words.example);
  assert.equal(preview('roundup', off, now, [out]).key, out.key);
  assert.equal(preview('roundup', { ...off, frequency: 'daily' }, now, [out]).key, null);
  for (const change of [{ day: '2019-01-01' }, { releasedAt: null }, { followed: false }]) {
    assert.equal(preview('roundup', off, now, [{ ...out, ...change }]).key, null);
  }
});
