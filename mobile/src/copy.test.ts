/// <reference types="node" />
/**
 * The catch-up's words for how far back the first walk has reached and its one-line form, the count an
 * Upcoming card and a Drop row state, as words and as the badge, the
 * release day a Drop row and a card name, and the line under the
 * player sheet's title.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { notOutYet } from './domain/newReleases';
import { backTo, boughtThisPhrase, catchUpHeader, copy, countedHeader, onDayPhrase, outOnPhrase, releasedOnPhrase, sheetSubtitle, soFar, tracksOutPhrase, tracksOutBadge } from './copy';

const at = (iso: string): number => Date.parse(iso) / 1000;

test('the reach names the month and year the phone is in, as ADR-0011 reads dates', () => {
  const zone = process.env.TZ;
  try {
    // Node reads TZ again on assignment. The same instant is still September in Pago Pago (UTC-11) and already
    // October in Kiritimati (UTC+14).
    process.env.TZ = 'Pacific/Pago_Pago';
    assert.equal(backTo(at('2021-10-01T05:00:00Z')), 'back to September 2021');
    process.env.TZ = 'Pacific/Kiritimati';
    assert.equal(backTo(at('2021-10-01T05:00:00Z')), 'back to October 2021');
    assert.equal(backTo(at('2021-12-31T12:00:00Z')), 'back to January 2022');
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('while something plays, the catch-up reads as one line under the large title', () => {
  assert.equal(catchUpHeader(soFar(2960), 'back to June 2026'), '2,960 so far, back to June 2026');
  assert.equal(catchUpHeader('getting set up', null), 'Getting set up');
});

test('the count shows once a Track plays and the total is known, plural by the total, the badge when the words do', () => {
  const shown = [[1, 4, '1 of 4 tracks', '1/4'], [2, 4, '2 of 4 tracks', '2/4'], [1, 1, '1 of 1 track', '1/1'], [6, 6, '6 of 6 tracks', '6/6']] as const;
  for (const [out, total, words, badge] of shown) assert.deepEqual([tracksOutPhrase(out, total), tracksOutBadge(out, total)], [words, badge]);
  for (const [out, total] of [[0, 4], [1, null], [null, 4], [3, 2]] as const) assert.deepEqual([tracksOutPhrase(out, total), tracksOutBadge(out, total)], [null, null]);
});

test('an Upcoming card draws the release day with its month and no weekday or year, which only the label says', () => {
  const now = new Date(2026, 9, 5, 12);
  const on = new Date(2026, 9, 13);
  assert.deepEqual([onDayPhrase(on, now), outOnPhrase(on, now)], ['13 Oct', 'out Tue 13 Oct']);
  assert.deepEqual([onDayPhrase(new Date(2026, 9, 5), now), outOnPhrase(new Date(2026, 9, 5), now)], ['Today', 'out today']);
  const nextYear = new Date(2027, 0, 13);
  assert.deepEqual([onDayPhrase(nextYear, now, { year: false }), onDayPhrase(nextYear, now), outOnPhrase(nextYear, now)], ['13 Jan', '13 Jan 2027', 'out Wed 13 Jan 2027']);
});

test('the player names the Release under the Track only when the title line does not (finding VIS-17)', () => {
  assert.equal(sheetSubtitle('Meridian Radio', 'Sun Signals Low', 'Sun Signals Low'), 'Meridian Radio');
  assert.equal(sheetSubtitle('Meridian Radio', 'Sun Signals Low', 'sun signals low '), 'Meridian Radio');
  assert.equal(sheetSubtitle('Meridian Radio', 'Sun Signals Low', null), 'Meridian Radio');
  assert.equal(sheetSubtitle('Meridian Radio', 'Sun Signals Low', 'Tidewater'), 'Meridian Radio\u00a0· Sun Signals Low');
});

test("a Drop out this month still names the month under the last month's week (finding VIS-6)", () => {
  // 1 Oct 2026: the Drop sits under "Last week · Mon 21 – Sun 27 Sep", and its Release is out on Tue 13 Oct.
  const now = new Date(2026, 9, 1, 12);
  assert.equal(outOnPhrase(new Date(2026, 9, 13), now), 'out Tue 13 Oct');
  assert.equal(outOnPhrase(new Date(2027, 0, 8), now), 'out Fri 8 Jan 2027');
});

test("New releases' header counts the view, and the filter's lines name only what is chosen", () => {
  assert.equal(countedHeader(310, 'Updated 12 min ago'), '310 releases\u00a0· updated 12 min ago');
  assert.equal(countedHeader(1, null), '1 release');
  assert.equal(countedHeader(1204, 'Updated just now'), '1,204 releases\u00a0· updated just now');
  const f = copy.filter;
  assert.equal(f.filteredBy(2, ['ambient', 'dub']), 'Filtered by 2+ you follow\u00a0· ambient, dub');
  assert.equal(f.filteredBy(1, []), 'Filtered by 1+ you follow');
  assert.equal(f.filteredBy(null, ['dub']), 'Filtered by dub');
  assert.equal(f.count(14), '14 releases');
  assert.equal(f.search(34), 'Search 34 tags');
  assert.equal(f.showAll(34), 'Show all 34');
  assert.equal(f.minimum(1), 'At least 1 person you follow');
  assert.equal(f.minimum(2), 'At least 2 people you follow');
  assert.deepEqual([f.peopleWord(1), f.peopleWord(2)], ['person', 'people']);
  assert.deepEqual([f.button(true), f.button(false)], ['Filters, active', 'Filters, none active']);
  assert.equal(f.nothingNamed(5, ['idm', 'piano']), 'Nothing tagged idm or piano that 5 people you follow bought.');
  assert.equal(f.nothingNamed(1, []), 'Nothing that someone you follow bought.');
  assert.equal(f.nothingNamed(null, ['ambient', 'dub', 'idm']), 'Nothing tagged ambient, dub or idm.');
});

test("a card's sentence says how recent the purchases are, and names the window's first day when the data is stale", () => {
  const now = new Date(2026, 10, 24, 12);
  const fresh = new Date(2026, 10, 10, 9);
  assert.equal(boughtThisPhrase(new Date(2026, 10, 24, 8), new Date(2026, 10, 24, 8), fresh, now), ' bought this today');
  assert.equal(boughtThisPhrase(new Date(2026, 10, 20), new Date(2026, 10, 20), fresh, now), ' bought this in the past week');
  assert.equal(boughtThisPhrase(new Date(2026, 10, 14), new Date(2026, 10, 14), fresh, now), ' bought this in the past two weeks');
  // On Monday the 23rd: Saturday and Sunday purchases were the weekend; one made today too makes it the past week.
  const monday = new Date(2026, 10, 23, 12);
  assert.equal(boughtThisPhrase(new Date(2026, 10, 21), new Date(2026, 10, 22), fresh, monday), ' bought this over the weekend');
  assert.equal(boughtThisPhrase(new Date(2026, 10, 21), new Date(2026, 10, 23, 9), fresh, monday), ' bought this in the past week');
  // Nothing gathered since the 23rd: the window starts 15 days back, which "the past two weeks" would overstate.
  assert.equal(boughtThisPhrase(new Date(2026, 10, 23), new Date(2026, 10, 23), new Date(2026, 10, 9, 9), now), ' bought this since Mon\u00a09\u00a0Nov');
});

test("a cover's date line wraps only before the day, and names a day only when it has one", () => {
  const now = new Date(2026, 10, 24, 12);
  const cover = (releaseDate: string | null, isPreorder = false) => releasedOnPhrase({ releaseDate, isPreorder, announcedAt: new Date(2026, 10, 23).toISOString() }, now);
  assert.equal(cover('2026-09-26T00:00:00.000Z'), 'released Sat\u00a026\u00a0Sep');
  assert.equal(cover('2026-12-18T00:00:00.000Z'), 'releases Fri\u00a018\u00a0Dec');
  // Undated: the announcement's day, never a later purchase's; an undated pre-order has no day to name.
  assert.equal(cover(null), 'released yesterday');
  assert.equal(cover(null, true), null);
});

test("a cover's date line turns out on the GMT day, as New releases does", () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = 'Europe/Amsterdam';
    const item = { releaseDate: '2026-11-25T00:00:00.000Z', isPreorder: false, announcedAt: '2026-11-20T09:00:00.000Z' };
    // 00:30 on the 25th in Amsterdam is still the 24th in GMT: New releases holds it as Upcoming.
    const beforeGmt = new Date('2026-11-24T23:30:00.000Z');
    assert.equal(notOutYet(item, beforeGmt), true);
    assert.equal(releasedOnPhrase(item, beforeGmt), 'releases today');
    const afterGmt = new Date('2026-11-25T00:30:00.000Z');
    assert.equal(notOutYet(item, afterGmt), false);
    assert.equal(releasedOnPhrase(item, afterGmt), 'released today');
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
