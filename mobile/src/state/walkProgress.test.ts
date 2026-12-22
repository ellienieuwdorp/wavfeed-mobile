/// <reference types="node" />
/** The first walk's fill as the catch-up reads it from the stored walk and the count so far. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EMPTY_GATHER_STATE, type StorySample, type WalkState } from '../fetcher/sink';
import { gatherStatus } from './status';
import { forwardOnly, walkProgress } from './walkProgress';

const DAY = 24 * 60 * 60;
const utc = (y: number, m: number, d: number) => Date.UTC(y, m, d) / 1000;

// The author's first walk as the simulator's store held it (the amendment).
const STARTED_AT = 1790701174376;
const START = Math.floor(STARTED_AT / 1000);
const FLOOR = 1281827215;
const AT_520 = 1789013813;
const PROBE: StorySample[] = [
  { newest: utc(2026, 8, 20), oldest: utc(2026, 8, 19), count: 20 },
  { newest: utc(2017, 4, 20), oldest: utc(2017, 4, 16), count: 20 },
  { newest: utc(2012, 5, 1), oldest: utc(2012, 5, 1) - 293 * DAY, count: 20 },
  { newest: FLOOR, oldest: FLOOR, count: 1 },
];

/** Five pages of twenty Stories, each `daysEach` long, ending at `cursor`. */
function pagesTo(cursor: number, daysEach: number): StorySample[] {
  return Array.from({ length: 5 }, (_, i) => ({ newest: cursor + (5 - i) * daysEach * DAY, oldest: cursor + (4 - i) * daysEach * DAY, count: 20 }));
}

function walk(overrides: Partial<WalkState>): WalkState {
  return {
    kind: 'feed_walk',
    fanId: 1,
    username: 'diggerfan',
    olderThan: AT_520,
    pagesDone: 26,
    dedupedRun: 0,
    poked: true,
    startedAt: STARTED_AT,
    sinceTs: null,
    newestSeen: null,
    probed: true,
    floor: FLOOR,
    probeOldest: [],
    samples: PROBE,
    recent: pagesTo(AT_520, 0.75),
    ...overrides,
  };
}

const near = (actual: number | null, expected: number, name: string) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 0.005, `${name}: ${actual} is not near ${expected}`);

test("the author's walk fills by Stories, at 520 and at about 3,000, where a share of time stayed under 1 percent", () => {
  const timeShare = (START - AT_520) / (START - FLOOR);
  assert.ok(timeShare < 0.004);
  const fraction = walkProgress(walk({}), 520).fraction;
  // About 46,000 Stories still to come: the rate grows from under 0.1 a day in 2012 to 5 in 2017 and 27 at the cursor.
  assert.ok(fraction !== null && fraction > 0.009 && fraction < 0.014, `fraction ${fraction}`);
  assert.ok(fraction > 3 * ((START - AT_520) / (START - FLOOR)), 'far ahead of the share of time');
  const june = utc(2026, 5, 15);
  const at3000 = walkProgress(walk({ olderThan: june, pagesDone: 150, recent: pagesTo(june, 0.8) }), 3000);
  assert.ok(at3000.fraction !== null && at3000.fraction > 0.05 && at3000.fraction < 0.08, `fraction ${at3000.fraction}`);
  assert.equal(at3000.reachedAt, june);
});

test('the estimate integrates the rate between the samples', () => {
  // A flat rate: 20 Stories a day, 100 days down to the floor, 2,000 still to come.
  const flat = [{ newest: AT_520 - 40 * DAY, oldest: AT_520 - 41 * DAY, count: 20 }];
  const even = walk({ floor: AT_520 - 100 * DAY, samples: flat, recent: pagesTo(AT_520, 1) });
  near(walkProgress(even, 2000).fraction, 0.5, 'a flat rate');
});

test('a Burst in the last pages moves the fill by half its size, on the scale the rates are read on', () => {
  // 100 days to the floor at 20 Stories a day, where a Burst takes the last five pages at 16 times that.
  const steady = [{ newest: AT_520 + 2 * DAY, oldest: AT_520 + DAY, count: 20 }];
  const burst = walk({ floor: AT_520 - 100 * DAY, samples: steady, recent: pagesTo(AT_520, 1 / 16) });
  near(walkProgress(burst, 2000).fraction, 2000 / (2000 + 4 * 2000), 'four times the rate, not sixteen');
});

test('the fill has nothing to say, or says almost done, at the edges', () => {
  const cases: [string, WalkState | null, number, { reachedAt: number | null; fraction: number | null }][] = [
    ['no walk stored', null, 0, { reachedAt: null, fraction: null }],
    ['a poll', walk({ kind: 'feed_poll' }), 520, { reachedAt: null, fraction: null }],
    ['a first walk before its first page', walk({ pagesDone: 0 }), 0, { reachedAt: null, fraction: null }],
    ['no floor', walk({ floor: null }), 520, { reachedAt: AT_520, fraction: null }],
    ['a floor at the start', walk({ floor: START }), 520, { reachedAt: AT_520, fraction: null }],
    ['no sample at all', walk({ samples: undefined, recent: undefined }), 520, { reachedAt: AT_520, fraction: null }],
    ['only samples with no span', walk({ samples: [PROBE[3] as StorySample], recent: [] }), 520, { reachedAt: AT_520, fraction: null }],
    ['at the floor', walk({ olderThan: FLOOR }), 9000, { reachedAt: FLOOR, fraction: 0.99 }],
    ['just past the floor, by less than the probe errs', walk({ olderThan: FLOOR - DAY }), 9000, { reachedAt: FLOOR - DAY, fraction: 0.99 }],
    ['well past a floor set too high', walk({ olderThan: FLOOR - 31 * DAY }), 9000, { reachedAt: FLOOR - 31 * DAY, fraction: null }],
  ];
  for (const [name, stored, soFar, expected] of cases) assert.deepEqual(walkProgress(stored, soFar), expected, name);

  // A page landed but its count was never written, as when a turn dies between the two: no count, no fill, never 0.99.
  const uncounted = walk({ pagesDone: 1, samples: [{ newest: utc(2015, 4, 20), oldest: utc(2015, 4, 10), count: 20 }], recent: pagesTo(AT_520, 0.75).slice(-1) });
  assert.deepEqual(walkProgress(uncounted, 0), { reachedAt: AT_520, fraction: null }, 'a page with no count yet');

  const probeOnly = walkProgress(walk({ recent: [] }), 520).fraction;
  const cursorOnly = walkProgress(walk({ samples: [] }), 520).fraction;
  assert.ok(probeOnly !== null && probeOnly > 0 && probeOnly < 0.99, 'the probe alone estimates');
  assert.ok(cursorOnly !== null && cursorOnly > 0 && cursorOnly < 0.99, "the walk's own pages alone estimate");
});

test('the fill never moves back for the same walk, and starts over for a new one', () => {
  assert.equal(forwardOnly(1, 0.3), 0.3);
  assert.equal(forwardOnly(1, 0.25), 0.3);
  assert.equal(forwardOnly(1, 0.4), 0.4);
  assert.equal(forwardOnly(2, 0.05), 0.05);
});

test('finding the start advances on empty answers, then the repair shows its date range and reserves room to finish', () => {
  const stage = (repair: WalkState) => gatherStatus({ ...EMPTY_GATHER_STATE, initialWalkDone: true, stopped: false, repair }, true, null, null, new Date());
  const finding = (probeChecks: number) => stage(walk({ probed: false, probeChecks, floor: null }));
  assert.equal(finding(2)?.label, 'Finding start 3/8');
  assert.ok((finding(2)?.fraction ?? 0) > (finding(1)?.fraction ?? 0));
  const loaded = stage(walk({ recovered: 520, startedAt: STARTED_AT + 1 }));
  assert.match(loaded?.label ?? '', /2026 → .*2010/);
  assert.equal(loaded?.compact, 'Sep 2026');
  assert.match(loaded.spoken, /September 2026.*Estimated start August 2010/);
  assert.equal(stage(walk({ floor: null }))?.compact, 'Sep 2026');
  assert.ok(loaded.fraction && loaded.fraction > 0.2 && loaded.fraction < 0.8);
});

test('history is loading before its first page only while a gather runs, and at rest the feed is incomplete', () => {
  const at = (running: boolean, first: WalkState | null, patch: Partial<typeof EMPTY_GATHER_STATE> = {}) =>
    gatherStatus({ ...EMPTY_GATHER_STATE, identity: { fanId: 1, username: null }, stopped: false, phase: running ? 'walking' : 'idle', ...patch }, running, first, null, new Date());
  const fresh = walk({ pagesDone: 0, probed: false, floor: null, samples: [] });
  const repair = { initialWalkDone: true, repair: fresh };
  for (const status of [at(true, null), at(true, fresh), at(true, null, repair)]) assert.equal(status?.label, 'Loading history');
  for (const status of [at(false, null), at(false, fresh), at(false, null, repair)]) {
    assert.deepEqual([status?.label, status?.kind, status?.fraction], ['Feed incomplete', 'pending', null]);
  }
  assert.equal(at(false, fresh, { lastError: 'bandcamp_error' })?.label, 'Update paused');
  assert.equal(at(false, fresh, { pausedReason: 'logged_out' })?.label, 'Signed out');
  assert.equal(at(true, walk({ pagesDone: 1, probed: false, floor: null }))?.label, 'Finding start 1/8');
  assert.equal(at(false, walk({}))?.compact, 'Sep 2026');
});
