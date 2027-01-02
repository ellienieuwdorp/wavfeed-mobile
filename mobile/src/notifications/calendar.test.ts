/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HOUR_MS } from '@/lib/time';
import { afterQuietHours, digestWindow, fridayChoices, roundupTimes } from './calendar';
import { changed, type Selection } from './preferences';
import { NO_REMINDERS, type Preferences } from './types';

const before = new Date('2027-02-04T20:00Z');
const weekly = { ...NO_REMINDERS, frequency: 'weekly', friday: true } as const;

test('the event splits into bounded local days and defaults to Friday even when it starts late', () => {
  for (const [tz, hours, defaultHour] of [
    ['Europe/Amsterdam', [[5, 540, 1439], [6, 0, 539]], 10],
    ['America/Los_Angeles', [[5, 0, 1439]], 10],
    ['Pacific/Honolulu', [[4, 1320, 1439], [5, 0, 1319]], 10],
    ['Asia/Kathmandu', [[5, 825, 1439], [6, 0, 824]], 14],
    ['Asia/Tokyo', [[5, 1020, 1439], [6, 0, 1019]], 18],
    ['Pacific/Kiritimati', [[5, 1320, 1439], [6, 0, 1319]], 22],
  ] as const) {
    process.env.TZ = tz;
    const event = fridayChoices(before, weekly);
    assert.ok(event);
    assert.deepEqual(event.ranges.map(({ day, first, last }) => [day, first, last]), hours, tz);
    assert.deepEqual(event.at, new Date(2027, 1, 5, defaultHour), tz);
  }
});

test('Tokyo combines the weekly digest with Friday evening under one identity across travel', () => {
  process.env.TZ = 'Asia/Tokyo';
  const first = roundupTimes(weekly, before);
  assert.deepEqual(first.map((s) => new Date(s.at)), [new Date(2027, 1, 5, 18), new Date(2027, 1, 12, 10)]);
  assert.equal(first[0]?.friday, '2027-02-05');
  process.env.TZ = 'Pacific/Honolulu';
  assert.deepEqual(roundupTimes(weekly, before).map((s) => s.id), first.map((s) => s.id));
  const sent = { ...weekly, reminded: { day: '2027-02-05', at: first[0].at } };
  for (const [prefs, hour] of [[sent, 9], [{ ...weekly, fridaySince: 1 }, 20]] as const) {
    assert.equal(fridayChoices(new Date(Date.UTC(2027, 1, 5, hour)), prefs)?.day, '2027-03-05');
  }
  const [next] = roundupTimes(sent, new Date(first[0].at + 1));
  assert.deepEqual([next?.id, next?.from], ['roundup:2027-02-12', first[0].at]);
});

test('every announced window opens at Los Angeles midnight, skips unannounced months and stops', () => {
  process.env.TZ = 'America/Los_Angeles';
  let now = new Date(2026, 11, 13);
  for (const [month, day] of [[2, 5], [3, 5], [5, 7], [8, 6], [9, 3], [10, 1], [11, 5], [12, 3]] as const) {
    const start = new Date(2027, month - 1, day);
    assert.deepEqual(fridayChoices(now, { ...weekly, fridayMinute: 0 })?.at, start);
    assert.deepEqual(fridayChoices(start, { ...weekly, fridayMinute: 1439 })?.at, new Date(2027, month - 1, day, 23, 59));
    now = new Date(2027, month - 1, day + 1);
  }
  assert.equal(fridayChoices(now, weekly), undefined);
  assert.equal(roundupTimes(weekly, now).length, 2);
});

test('opt-in during an event may pick a remaining slot, a normal wake never resends', () => {
  process.env.TZ = 'America/Los_Angeles';
  const midday = new Date(2027, 1, 5, 12);
  const prefs = { ...NO_REMINDERS, friday: true };
  assert.deepEqual(fridayChoices(midday, prefs)?.at, new Date(2027, 1, 5, 14));
  assert.equal(roundupTimes({ ...prefs, since: midday.getTime() }, midday)[0]?.at, new Date(2027, 1, 5, 14).getTime());
  const both = roundupTimes({ ...weekly, fridaySince: midday.getTime() }, midday);
  assert.equal(both[0]?.at, new Date(2027, 1, 5, 14).getTime());
  assert.equal(both[1]?.from, new Date(2027, 1, 5, 10).getTime());
  assert.equal(roundupTimes(prefs, midday)[0]?.friday, '2027-03-05');
});

test('ordinary custom cutoffs cross DST gaps and repeats once and recover their wall time', () => {
  process.env.TZ = 'America/Los_Angeles';
  const daily = { ...NO_REMINDERS, frequency: 'daily', minute: 150 } as const;
  const gap = roundupTimes(daily, new Date(2027, 2, 14));
  assert.equal(gap.length, 14);
  assert.equal(gap[0]?.at, Date.parse('2027-03-14T10:30Z'));
  assert.equal(gap[1]?.at, Date.parse('2027-03-15T09:30Z'));
  assert.equal(gap[1].from, gap[0].at);
  const repeat = { ...daily, minute: 90 };
  assert.equal(roundupTimes(repeat, new Date(2027, 10, 7))[0]?.at, Date.parse('2027-11-07T08:30Z'));
  assert.equal(roundupTimes(repeat, new Date('2027-11-07T09:00Z'))[0]?.at, Date.parse('2027-11-08T09:30Z'));
  process.env.TZ = 'Europe/Amsterdam';
  const sundays = roundupTimes({ ...weekly, friday: false, weekday: 0 }, new Date(2027, 2, 19));
  assert.deepEqual(sundays.map((s) => s.at), [Date.parse('2027-03-21T09:00Z'), Date.parse('2027-03-28T08:00Z')]);
});

test('only individual alerts wait from 23:00 through 07:59, including the spring change', () => {
  process.env.TZ = 'Europe/Amsterdam';
  for (const hour of [8, 22]) {
    const date = new Date(2027, 2, 27, hour, hour === 8 ? 0 : 59);
    assert.deepEqual(afterQuietHours(date), date);
  }
  for (const date of [new Date(2027, 2, 27, 23), new Date(2027, 2, 28, 7, 59)]) {
    assert.deepEqual(afterQuietHours(date), new Date(2027, 2, 28, 8));
  }
});

test('every selectable minute stays inside the Pacific event and on the chosen weekday', () => {
  for (const tz of ['Europe/Amsterdam', 'Pacific/Honolulu', 'Pacific/Kiritimati', 'Asia/Tokyo', 'Asia/Kathmandu']) {
    process.env.TZ = tz;
    const event = fridayChoices(before, weekly);
    assert.ok(event);
    let minutes = 0;
    for (const { day, first, last } of event.ranges) {
      for (let minute = first; minute <= last; minute++) {
        const chosen = { ...weekly, fridayDay: day, fridayMinute: minute };
        const at = fridayChoices(before, chosen)?.at;
        assert.ok(at && at >= new Date('2027-02-05T08:00Z') && at < new Date('2027-02-06T08:00Z'), tz);
        assert.equal(at.getDay(), day);
        assert.equal(at.getHours() * 60 + at.getMinutes(), minute);
        assert.equal(roundupTimes(chosen, before)[0]?.at, at.getTime());
        minutes++;
      }
    }
    assert.equal(minutes, 1440);
  }
});

test('a changing offset keeps the chosen weekday, then restores the preferred minute', () => {
  process.env.TZ = 'Asia/Tokyo';
  const summer = new Date(2027, 4, 1);
  const winter = new Date(2027, 11, 1);
  const early = { ...weekly, fridayDay: 5, fridayMinute: 975 };
  const late = { ...weekly, fridayDay: 6, fridayMinute: 975 };
  assert.deepEqual(fridayChoices(summer, early)?.at, new Date(2027, 4, 7, 16, 15));
  assert.deepEqual(fridayChoices(winter, early)?.at, new Date(2027, 11, 3, 17));
  assert.deepEqual(fridayChoices(summer, late)?.at, new Date(2027, 4, 8, 15, 59));
  assert.deepEqual(fridayChoices(winter, late)?.at, new Date(2027, 11, 4, 16, 15));
  process.env.TZ = 'America/Los_Angeles';
  assert.deepEqual(fridayChoices(summer, late)?.at, new Date(2027, 4, 7, 16, 15));
});

test('one event replaces the ordinary time, and a later Friday edit neither repeats nor drops a digest', () => {
  process.env.TZ = 'UTC';
  // Hours from Friday 5 February. The weekly 18:00 cutoffs around it are -150, 18, 186 and 354.
  const zero = Date.UTC(2027, 1, 5);
  const [pause, resume] = [{ paused: true }, { paused: false }];
  const [off, two, late] = [{ friday: false }, { friday: true, fridayMinute: 840 }, { fridayMinute: 1140 }];
  const cases: [Partial<Preferences>, [number, Partial<Preferences>][], ...[number, number | null][]][] = [
    [{}, [[9, {}]], [10, -150], [186, 10]],
    [late, [[18.5, {}]], [19, -150], [186, 19]],
    [late, [[19.5, {}]], [186, 19], [354, 186]],
    [{ weekday: 1 }, [[9, {}]], [10, null], [90, -78]],
    [{}, [[9, off]], [18, -150], [186, 18]],
    [{}, [[10, off]], [186, 10], [354, 186]],
    [{}, [[11, off], [187, {}]], [354, 186]],
    [{}, [[11, off], [12, { minute: 1140 }]], [19, 12]],
    [{}, [[11, two]], [14, null], [186, 10]],
    [{}, [[11, off], [12, two], [15, off]], [186, 10]],
    [{}, [[11, off], [12, pause], [13, resume]], [186, 13], [354, 186]],
    [{ fridayMinute: 600 }, [[12, pause], [13, resume]], [186, 13]],
    [{}, [[9, pause], [11, off], [13, resume]], [18, 13]],
    [{ frequency: 'daily' }, [[11, off]], [42, 10]],
    [{ ...late, frequency: 'daily' }, [[18.5, {}]], [19, -6], [42, 19]],
    [{ fridayDay: 6, fridayMinute: 360 }, [[29, {}]], [30, -150], [186, 30]],
    [{ fridayDay: 6, fridayMinute: 360 }, [[31, off]], [186, 30]],
    [late, [[18.5, off]], [186, -150], [354, 186]],
    [late, [[18.5, off], [18.75, { friday: true, fridayMinute: 1200 }]], [20, -150], [186, 20]],
  ];
  for (const [choice, edits, ...expected] of cases) {
    let saved: Selection = { owner: 1, prefs: NO_REMINDERS, pagesSince: {}, watchesSince: {}, alwaysSince: 0 };
    let now = 0;
    for (const [hour, patch] of [[-400, { ...weekly, minute: 1080, ...choice }], ...edits] as const) {
      saved = changed(saved, patch, now = zero + hour * HOUR_MS);
    }
    const times = roundupTimes(saved.prefs, new Date(now)).slice(0, expected.length);
    assert.deepEqual(times.map(({ at, from }) => [at, from].map((t) => t && (t - zero) / HOUR_MS)), expected);
  }
});

test('background priorities follow the next local cutoff and expire at delivery', () => {
  const daily = { ...NO_REMINDERS, frequency: 'daily' } as const;
  const at = (minute: number) => new Date(2027, 1, 4, 10, -minute);
  assert.deepEqual([181, 180, 61, 60, 16, 15, 1, 0].map((m) => digestWindow(daily, at(m))?.priority),
    [undefined, 'fresh', 'fresh', 'urgent', 'urgent', 'final', 'final', undefined]);
  assert.equal(digestWindow({ ...daily, paused: true }, at(1)), undefined);
  assert.equal(digestWindow(NO_REMINDERS, at(1)), undefined);
});
