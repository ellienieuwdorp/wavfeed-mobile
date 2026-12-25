/// <reference types="node" />
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { HOUR_MS } from '@/lib/time';
import { settledDigest } from './calendar';
import { planRoundups } from './roundup';
import { NO_REMINDERS, type Preferences, type ReleaseFact } from './types';

beforeEach(() => { process.env.TZ = 'UTC'; });
const daily: Preferences = { ...NO_REMINDERS, frequency: 'daily' };
const friday: Preferences = { ...NO_REMINDERS, friday: true };
const now = new Date('2027-02-05T09:30Z');
const fire = Date.parse('2027-02-05T10:00Z');
const checked = fire - 3 * HOUR_MS;
const release: ReleaseFact = {
  key: 'a:1', title: 'Glacier', artist: 'Haze', bandId: '23', artId: null, day: '2027-02-05',
  announcedAt: null, releasedAt: checked, onSaleAt: checked, followed: true, wishlisted: false, preorder: false,
  observedAt: checked, url: '', playing: null, total: null,
};
const announcement = { ...release, day: '2027-09-10', releasedAt: null, onSaleAt: null, announcedAt: checked, preorder: true };

function first(prefs: Preferences, facts: readonly ReleaseFact[], freshAt: number | null = checked, when = now) {
  const [notice] = planRoundups(prefs, facts, when, freshAt);
  assert.ok(notice && notice.target.kind === 'releases');
  return { ...notice, keys: notice.target.keys, label: notice.target.label };
}

test('a complete check can suppress an empty digest and stale evidence stays neutral', () => {
  const single = first(daily, [release]);
  assert.equal(single.title, 'Daily digest');
  assert.equal(single.at, fire);
  assert.deepEqual(single.keys, ['a:1']);
  const time = new Date(checked).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  assert.equal(single.body, `1 new release from pages you follow. As of ${time}.`);
  assert.match(planRoundups(daily, [release], now, checked, checked, { hours24: true })[0]?.body ?? '', /As of 07:00\.$/);
  assert.equal(first(daily, []).at, Date.parse('2027-02-06T10:00Z'));
  for (const stale of [checked - 1, null, now.getTime() + 1]) {
    const neutral = first(daily, [release], stale);
    assert.equal(neutral.id, single.id);
    assert.deepEqual(neutral.keys, []);
    assert.equal(neutral.body, 'Check New releases for music from pages you follow.');
  }
  assert.deepEqual(planRoundups(NO_REMINDERS, [release], now, checked), []);
});

test('one key per release, no pre-orders, Drops, unfollowed pages or future evidence', () => {
  const facts = Array.from({ length: 20 }, (_, i) => ({ ...release, key: `a:${i}` }));
  const notice = first({ ...daily, frequency: 'weekly' }, [
    ...facts, { ...release, bandId: '70' }, { ...announcement, key: 'a:9' },
    { ...release, key: 'a:21', preorder: true, playing: 12, total: 12 },
    { ...release, key: 'a:22', followed: false, wishlisted: true },
    { ...release, key: 'a:23', releasedAt: null, playing: 1 },
    { ...release, key: 'a:24', releasedAt: checked + 1 },
    { ...release, key: 'a:25', day: '2027-05-01' },
    { ...release, key: 'a:26', preorder: null },
  ]);
  assert.equal(notice.title, 'Weekly digest');
  assert.match(notice.body, /^20 new releases from pages you follow\./);
  assert.doesNotMatch(notice.body, /upcoming/);
  assert.deepEqual(notice.keys, facts.map((f) => f.key).sort());
});

test('two announcements alone open Upcoming and never count as Friday releases', () => {
  const facts = [announcement, { ...announcement, key: 'a:2' }, announcement];
  const ordinary = first(daily, facts);
  assert.match(ordinary.body, /^Pages you follow announced 2 upcoming releases\./);
  assert.deepEqual(ordinary.keys, ['a:1', 'a:2']);
  const event = first(friday, facts);
  assert.equal(event.body, 'Explore new releases and support your favourite artists.');
  assert.deepEqual(event.keys, []);
  const both = first({ ...daily, friday: true }, facts);
  assert.deepEqual(both.keys, ordinary.keys);
  assert.ok(both.body.includes(event.body));
  assert.equal(first({ ...daily, friday: true }, []).id, event.id);
  assert.equal(first(friday, [release], null).body, event.body);
});

test('opt-in and consecutive cutoffs bound delayed unlocks, old backfill and missed weeks', () => {
  const since = Date.parse('2027-02-04T15:00Z');
  const late = { ...release, day: '2027-02-03', onSaleAt: since, releasedAt: since };
  const facts = [
    late, { ...late, key: 'a:2', releasedAt: since - 1 }, { ...release, key: 'a:3', day: '2025-01-03' },
    { ...announcement, key: 'a:4', announcedAt: since - 1 },
    { ...late, key: 'a:6', onSaleAt: since - 1, releasedAt: checked },
  ];
  assert.deepEqual(first({ ...daily, since }, facts).keys, ['a:1']);
  const next = new Date('2027-02-06T09:30Z');
  assert.deepEqual(first(daily, [...facts, { ...release, key: 'a:5', releasedAt: fire }], next.getTime(), next).keys, ['a:5']);
  const later = new Date('2027-03-19T09:30Z');
  const weekly = { ...daily, frequency: 'weekly' } as const;
  assert.equal(first(weekly, facts, later.getTime(), later).at, Date.parse('2027-03-26T10:00Z'));
  // Friday goes off after the combined 10:00 send, then after 18:00 while the digest still waits for 19:00.
  const week = new Date('2027-02-12T17:30Z');
  const prior = Date.parse('2027-01-29T18:00Z');
  const around = [prior - 1, prior, checked, fire].map((at, i) => ({ ...release, key: `a:${i}`, day: new Date(at).toISOString().slice(0, 10), releasedAt: at }));
  for (const [fridayMinute, edited, keys] of [[600, fire + HOUR_MS, ['a:3']], [1140, fire + 8.5 * HOUR_MS, ['a:1', 'a:2', 'a:3']]] as const) {
    const prefs = { ...weekly, minute: 1080 };
    const settled = settledDigest({ ...prefs, friday: true, fridayMinute }, edited);
    assert.deepEqual(first({ ...prefs, settled }, around, week.getTime(), week).keys, keys);
  }
});

test('overlapping digests merge at the event time, with one union and including only for a subset', () => {
  const prior = { ...release, key: 'a:2', day: '2027-02-04', releasedAt: checked - 12 * HOUR_MS };
  const facts = [release, prior, { ...announcement, key: 'a:3' }];
  const prefs = { ...daily, friday: true };
  const both = first(prefs, facts);
  assert.match(both.body, /^2 new releases from pages you follow, including 1 on Friday/);
  assert.deepEqual(both.keys, ['a:1', 'a:2', 'a:3']);
  const distinct = first({ ...prefs, since: checked - HOUR_MS, fridaySince: checked - 3 * HOUR_MS }, [
    { ...prior, releasedAt: checked }, { ...release, releasedAt: checked - 2 * HOUR_MS }, { ...announcement, key: 'a:3' },
  ]);
  assert.doesNotMatch(distinct.body, /including/);
  assert.deepEqual(distinct.keys, ['a:1', 'a:2', 'a:3']);
});

test('Friday keeps its support reminder without music from before opt-in or reconnection', () => {
  const after = checked + 1;
  const [support] = planRoundups(friday, [], now, checked);
  assert.ok(support);
  for (const [fridaySince, baseline] of [[after, 0], [1, after]] as const) {
    const [event] = planRoundups({ ...friday, fridaySince }, [release], now, checked, checked, { baseline });
    assert.deepEqual(event, support);
  }
});

test('Saturday morning in Tokyo uses the named Friday and leaves Saturday releases out', () => {
  process.env.TZ = 'Asia/Tokyo';
  const saturday = new Date(2027, 1, 6, 9, 30);
  const event = first({ ...friday, fridayDay: 6, fridayMinute: 600 }, [
    release, { ...release, key: 'a:2', day: '2027-02-06', releasedAt: saturday.getTime() },
  ], saturday.getTime(), saturday);
  const date = (day: number) => new Date(2027, 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  assert.equal(event.label, `Bandcamp Friday · ${date(5)}`);
  assert.equal(event.title, "It's Bandcamp Friday");
  assert.equal(first(daily, [release], saturday.getTime(), saturday).label, `Daily digest · ${date(6)}`);
  assert.match(event.body, /1 new release from pages you follow on Friday so far/);
  assert.deepEqual(event.keys, ['a:1']);
});

test('a later poll can report finds even with an old or missing catalog, but cannot infer a zero', () => {
  for (const oldest of [checked, checked - 1, null]) {
    const plan = (facts: ReleaseFact[]) => planRoundups(daily, facts, now, oldest, now.getTime())[0];
    const notice = plan([{ ...release, releasedAt: checked + 1 }]);
    assert.ok(notice?.target.kind === 'releases');
    assert.deepEqual(notice.target.keys, ['a:1']);
    assert.equal(notice.at, fire);
    assert.equal(notice.body.startsWith('Found 1 new release'), oldest !== checked);
    assert.equal(plan([])?.at, oldest === checked ? fire + 24 * HOUR_MS : fire);
  }
});
