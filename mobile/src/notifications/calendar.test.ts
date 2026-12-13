/// <reference types="node" />
import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { afterQuietHours, fridayOptions, nextFriday, roundupTimes } from './calendar';
import { NO_REMINDERS } from './types';

const zone = process.env.TZ;
after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
const before = new Date('2027-02-04T20:00Z');
const weekly = { ...NO_REMINDERS, frequency: 'weekly', friday: true } as const;

test('presets in event order include the local date, time and weekday on either side of midnight', () => {
  for (const [tz, hours] of [
    ['Europe/Amsterdam', [10, 14, 18]],
    ['America/Los_Angeles', [10, 14, 18]],
    ['Pacific/Honolulu', [10, 14, 18]],
    ['Asia/Kathmandu', [14, 18, 34]],
    ['Asia/Tokyo', [18, 34, 38]],
    ['Pacific/Kiritimati', [34, 38, 42]],
  ] as const) {
    process.env.TZ = tz;
    const options = fridayOptions(before);
    assert.deepEqual(options.map((s) => s.at), hours.map((h) => new Date(2027, 1, 5, h)), tz);
    for (const { at, label, minute } of options) {
      assert.equal(minute, at.getHours() * 60);
      assert.equal(label, at.toLocaleString(undefined, {
        weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      }));
    }
  }
});

test('Tokyo keeps Friday morning weekly, suggests Friday evening and accepts Saturday morning', () => {
  process.env.TZ = 'Asia/Tokyo';
  const first = roundupTimes(weekly, before);
  assert.deepEqual(first.map((s) => new Date(s.at)), [new Date(2027, 1, 5, 10), new Date(2027, 1, 5, 18), new Date(2027, 1, 12, 10)]);
  assert.equal(first[0]?.friday, null);
  assert.deepEqual(nextFriday(before, 600, 600), new Date(2027, 1, 6, 10));
  assert.deepEqual(nextFriday(before, 17 * 60, null), new Date(2027, 1, 5, 17));
  assert.deepEqual(nextFriday(before, 17 * 60 + 15, null), new Date(2027, 1, 5, 17, 15));
  process.env.TZ = 'Pacific/Honolulu';
  assert.equal(roundupTimes(weekly, before)[0]?.id, first[1]?.id);
  assert.equal(roundupTimes(weekly, before).length, 2);
});

test('every announced window opens at Los Angeles midnight, skips unannounced months and stops', () => {
  process.env.TZ = 'America/Los_Angeles';
  let now = new Date(2026, 11, 13);
  for (const [month, day] of [[2, 5], [3, 5], [5, 7], [8, 6], [9, 3], [10, 1], [11, 5], [12, 3]] as const) {
    const start = new Date(2027, month - 1, day);
    assert.deepEqual(nextFriday(now, 0, null), start);
    assert.deepEqual(nextFriday(start, 1439, null), new Date(2027, month - 1, day, 23, 59));
    now = new Date(2027, month - 1, day + 1);
  }
  assert.equal(nextFriday(now, 600, null), null);
  assert.deepEqual(fridayOptions(now), []);
  assert.equal(roundupTimes(weekly, now).length, 2);
});

test('opt-in during an event may pick a remaining slot, a normal wake never resends', () => {
  process.env.TZ = 'America/Los_Angeles';
  const midday = new Date(2027, 1, 5, 12);
  const prefs = { ...NO_REMINDERS, friday: true };
  assert.deepEqual(fridayOptions(midday).map((s) => s.minute), [840, 1080]);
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
