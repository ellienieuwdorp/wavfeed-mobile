/// <reference types="node" />
/** Exercise the SQLite selection, individual event planner and OS ledger across retries and Fan changes (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testDb } from '../../test/nodeDb';
import { sampleWalk } from '../dev/sample';
import { EMPTY_GATHER_STATE } from '../fetcher/sink';
import { DAY_MS, HOUR_MS } from '../lib/time';
import { coverage } from './coverage';
import { individuals } from './individual';
import { consume, deliver, stillWanted, type Ledger } from './ledger';
import { changed, prune, type Selection } from './preferences';
import { NO_REMINDERS, type Notice, type ReleaseFact } from './types';

const noon = new Date(2027, 0, 4, 12);
const now = noon.getTime();
const start: Selection = { owner: 42, prefs: NO_REMINDERS, pagesSince: {}, watchesSince: {}, alwaysSince: 0 };
const fan = { ...EMPTY_GATHER_STATE, identity: { fanId: 42, username: 'test' }, initialWalkDone: true };
const enabled = changed(start, { pages: { '3': 'all' }, watches: { 'a:2': true }, wishlist: 'ask' }, now - DAY_MS);
const album: ReleaseFact = {
  key: 'a:2', title: 'Shore', artist: 'Demo artist', bandId: '3', artId: null, day: '2027-01-04',
  announcedAt: now - HOUR_MS, releasedAt: now, onSaleAt: now, followed: true, wishlisted: true,
  preorder: false, observedAt: now, url: '', playing: 11, total: 13,
};
const names = new Map([['3', 'Label']]);
const notice: Notice = {
  id: 'out:a:2', at: now, pageId: '3', wishlistMatch: true, title: 'Out now on Label', body: 'Demo artist · Shore', artId: null,
  target: { kind: 'player', key: 'a:2' },
};

test('one event for an 11/13 release matching both a label and the wishlist, distinct from an announcement', () => {
  const announced = { ...album, preorder: true, releasedAt: null, onSaleAt: null, playing: 13 };
  assert.deepEqual(individuals(enabled, [album, album], names, noon), [notice]);
  assert.equal(individuals(enabled, [announced], names, noon)[0]?.id, 'announced:a:2');
  const full = changed(enabled, { pages: { '3': 'full' } }, now - 1);
  assert.deepEqual(individuals(full, [announced], names, noon), []);
  assert.deepEqual(individuals(full, [{ ...album, followed: false, wishlisted: false }], names, noon), []);
  assert.deepEqual(individuals({ ...full, baseline: now }, [album], names, noon), []);
  assert.deepEqual(individuals(full, [album], names, new Date(now + DAY_MS + 1)), []);
});

test('quiet hours end at eight, explicit cancellations beat Always and an old event cannot cross a new opt-in', () => {
  const night = new Date(2027, 0, 4, 23, 55);
  const automatic = changed(start, { wishlist: 'always' }, now - 1);
  assert.equal(individuals(automatic, [album], names, night)[0]?.at, new Date(2027, 0, 5, 8).getTime());
  const cancelled = changed(automatic, { watches: { 'a:2': false } }, now);
  assert.deepEqual(individuals(cancelled, [album], names, night), []);
  assert.deepEqual(individuals(changed(start, { wishlist: 'always' }, now), [album], names, noon), []);
});

test('only authoritative snapshots prune choices and history needs a separate recent Feed check', async (t) => {
  const db = await testDb(t);
  const complete = { ...fan, lastSuccessAt: now, followsFetchedAt: now, wishlistFetchedAt: now,
    followsStatus: 'complete' as const, wishlistStatus: 'complete-empty' as const };
  assert.deepEqual((await prune(db, enabled, fan)).saved, enabled);
  assert.deepEqual((await prune(db, enabled, complete)).saved.prefs.watches, {});
  await db.runAsync("insert into follows values (3, '', '')");
  assert.deepEqual(await coverage(db, complete), { oldest: null, newest: now });
  const old = now - DAY_MS;
  await db.runAsync("insert into pages(band_id,name,first_seen_at,last_seen_at,catalog_read_at) values (3,'Label','','',?)", [new Date(old).toISOString()]);
  await db.runAsync("insert into band_sweeps (band_id,last_swept_at,tier,failures) values (3,?,'cold',0)", [new Date(old).toISOString()]);
  assert.deepEqual(await coverage(db, complete), { oldest: old, newest: now });
  for (const lastSuccessAt of [old, null]) {
    const head = await coverage(db, { ...complete, followsFetchedAt: old, lastSuccessAt, recentHeadAt: now });
    assert.deepEqual(head, { oldest: lastSuccessAt, newest: now });
  }
  assert.equal(await coverage(db, { ...complete, followsStatus: 'incomplete' }), null);
  assert.deepEqual(await coverage(db, { ...complete, lastError: 'bandcamp_unreachable' }), { oldest: null, newest: now });
  assert.equal(await coverage(db, { ...complete, lastError: 'other_fan' }), null);
  for (const history of [{ initialWalkDone: false }, { repair: sampleWalk() }]) {
    const state = { ...complete, ...history, followsFetchedAt: old };
    assert.equal(await coverage(db, state), null);
    const recentHeadAt = now - HOUR_MS;
    assert.deepEqual(await coverage(db, { ...state, recentHeadAt }), { oldest: null, newest: recentHeadAt });
    assert.equal(await coverage(db, { ...state, recentHeadAt, followsStatus: 'incomplete' }), null);
  }
});

function rig() {
  const ledger: Ledger = { owner: 42, entries: [] };
  const pending = new Map<string, Notice>();
  const calls: string[] = [];
  const state = { active: true, crash: false };
  let id = 0;
  const os = {
    pending: async () => [...pending.keys()],
    async schedule(token: string, value: Notice) {
      assert.ok(ledger.entries.some((e) => e.token === token));
      calls.push(token);
      pending.set(token, value);
      if (state.crash) throw new Error('interrupted');
    },
    async cancel(token: string) { pending.delete(token); },
  };
  return {
    ledger, calls, pending, state,
    run: (items: Notice[], time = now, eligible = true, prefs = enabled.prefs) =>
      deliver(os, ledger, items, time, () => String(++id), async () => undefined, async () => state.active,
        (n) => stillWanted(n, prefs), async () => eligible),
  };
}

test('retries use the saved token, pending copy is replaceable and a delivered tap is consumed once', async () => {
  const r = rig();
  const next = { ...notice, at: now + HOUR_MS };
  r.state.active = false;
  await r.run([next]);
  assert.equal(r.calls.length, 0);
  Object.assign(r.state, { active: true, crash: true });
  await assert.rejects(r.run([next]), /interrupted/);
  r.state.crash = false;
  await r.run([next]);
  await r.run([{ ...next, body: 'Updated' }]);
  assert.equal(r.pending.size, 1);
  assert.equal(r.pending.get('1')?.body, 'Updated');
  assert.equal(consume(r.ledger, '1', now), null);
  r.pending.clear();
  await r.run([next], next.at);
  assert.equal(r.pending.size, 0);
  assert.deepEqual(consume(r.ledger, '1', next.at), notice.target);
  assert.equal(consume(r.ledger, '1', next.at), null);
});

test('a held alert due at once after travel cancels the request the phone still holds', async () => {
  const r = rig();
  for (const at of [now + HOUR_MS, now, now]) await r.run([{ ...notice, at }]);
  assert.deepEqual(r.calls, ['1', '2']);
  assert.deepEqual([...r.pending.keys()], ['2']);
  assert.deepEqual(consume(r.ledger, '2', now), notice.target);
});

test('requests missing after a reboot are restored and obsolete requests cancelled', async () => {
  const r = rig();
  const many = Array.from({ length: 70 }, (_, i) => ({ ...notice, id: String(i), at: now + HOUR_MS }));
  await r.run(many);
  assert.equal(r.pending.size, 48);
  r.pending.clear();
  await r.run(many.slice(0, 2));
  assert.equal(r.pending.size, 2);
  await r.run([]);
  assert.equal(r.pending.size, 0);
});

test('membership can disappear during submission and each source independently retains a shared tap', async () => {
  const r = rig();
  await r.run([notice], now, false);
  assert.equal(r.calls.length, 0);
  await r.run([notice]);
  assert.equal(r.calls.length, 1);
  assert.equal(stillWanted(notice, { ...enabled.prefs, pages: {} }), true);
  await r.run([], now, true, { ...enabled.prefs, wishlist: 'off' });
  assert.equal(r.pending.size, 1);
  await r.run([], now, true, { ...NO_REMINDERS, friday: true });
  assert.equal(r.pending.size, 0);
  assert.equal(consume(r.ledger, '1', now), null);
});

test('editing one schedule preserves the other schedule and its coverage boundary', () => {
  const both = changed(start, { frequency: 'weekly', friday: true }, now);
  const event = changed(both, { fridayMinute: 840 }, now + HOUR_MS);
  const weekly = changed(event, { minute: 645, weekday: 2 }, now + 2 * HOUR_MS);
  assert.equal(event.prefs.since, now);
  assert.equal(weekly.prefs.since, now + 2 * HOUR_MS);
  assert.equal(weekly.prefs.fridaySince, now + HOUR_MS);
});

test('pausing retains choices and resuming ignores all music from the pause', () => {
  const paused = changed({ ...enabled, baseline: now - DAY_MS }, { paused: true }, now);
  const resumed = changed(paused, { paused: false }, now + HOUR_MS);
  assert.deepEqual(resumed.prefs.pages, enabled.prefs.pages);
  assert.deepEqual(resumed.prefs.watches, enabled.prefs.watches);
  assert.equal(resumed.prefs.since, now + HOUR_MS);
  assert.deepEqual(individuals(resumed, [{ ...album, releasedAt: now + 1 }], new Map(), new Date(now + HOUR_MS)), []);
});
