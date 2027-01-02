/// <reference types="node" />
/**
 * The background gather through the real runner, turn, sink and store, against test/gatherRig.ts's Bandcamp put in the
 * process's one session. The app state's hooks module is stood in, since Node cannot load its TSX.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { FAN, resetRig, rig, session, START, stories } from '../../test/gatherRig';
import { nativeStore } from '../../test/nodeDb';
import { runner } from '../../test/runner';
import { loadDemo } from '../demo/demo';
import { EMPTY_GATHER_STATE, type GatherState } from '../fetcher/sink';
import { IDENTITY_KEY, readKv, writeKv } from '../store/kv';
import { PROJECTION_VERSION, PROJECTION_VERSION_KEY } from '../store/projection';
import { emptyStore } from '../store/schema';
import type { Tally } from '../tally/catalogue';
import { turnSharingOn } from '../tally/outbox';
import { GATHER_KEY, loadGatherState } from './gatherSink';
import { bindScreens, runnerDeps } from './mountedScreens';
import { bandcampSession, openSharedStore, removeSharedStore, replayOnce } from './storeHandle';

// Loaded after test/runner.ts has stood in the app state's hooks module.
const { gatherInBackground } = await import('./backgroundGather');
const { AppState: foreground } = (await import('react-native')) as { AppState: { currentState: string } };

const caughtUp: GatherState = { ...EMPTY_GATHER_STATE, identity: FAN, initialWalkDone: true };
let db: SQLiteDatabase;

beforeEach(async (t) => {
  await resetRig(t);
  rig.feed = stories(3, 1001);
  Object.assign(bandcampSession, session);
  mock.timers.enable({ apis: ['Date'], now: START });
  foreground.currentState = 'background';
  nativeStore();
  db = await openSharedStore();
  await replayOnce(db);
  await writeKv(db, IDENTITY_KEY, { fanId: FAN.fanId, username: FAN.username, name: null, avatarUrl: null });
  await writeKv(db, GATHER_KEY, caughtUp);
});

afterEach(async () => {
  await removeSharedStore();
  mock.reset();
  mock.timers.reset();
  foreground.currentState = 'active';
});

const landed = async () => (await db.getFirstAsync<{ n: number }>('select count(*) as n from stories'))?.n;

test('a run with no screens mounted lands the new Stories in the store, and the next wake is too soon', async () => {
  assert.equal(await gatherInBackground(), 'ran');
  assert.equal(await landed(), 3);
  const { probes } = rig;
  assert.equal(await gatherInBackground(), 'skipped');
  assert.equal(rig.probes, probes);
});

test('a background head keeps up during initial history without finishing it or bypassing the interval', async () => {
  await writeKv(db, GATHER_KEY, { ...caughtUp, initialWalkDone: false });
  assert.equal(await gatherInBackground(), 'ran');
  assert.equal(await landed(), 3);
  const state = await readKv<GatherState>(db, GATHER_KEY);
  assert.deepEqual([state?.initialWalkDone, state?.recentHeadAt, state?.newestStoryDate], [false, START, null]);
  assert.equal(await gatherInBackground(), 'skipped');
});

const skips: Record<string, () => Promise<unknown>> = {
  'a Projection rebuild is due': () => writeKv(db, PROJECTION_VERSION_KEY, PROJECTION_VERSION - 1),
  'the first walk just ran': () => writeKv(db, GATHER_KEY, { ...caughtUp, initialWalkDone: false, lastTurnAt: START }),
  'history is pending but the last turn is recent': () => writeKv(db, GATHER_KEY, { ...caughtUp, historyBefore: START / 1000, lastTurnAt: START - 60_000 }),
  'the last turn is recent': () => writeKv(db, GATHER_KEY, { ...caughtUp, lastTurnAt: START - 60_000 }),
  'the Fan signed out from Settings': () => writeKv(db, GATHER_KEY, { ...caughtUp, pausedReason: 'not_connected' }),
  'the store holds the Demo': () => emptyStore(db).then(() => loadDemo(db, START)),
};
for (const [when, arrange] of Object.entries(skips)) {
  test(`no request goes out when ${when}`, async () => {
    await arrange();
    const version = await readKv(db, PROJECTION_VERSION_KEY);
    assert.equal(await gatherInBackground(), 'skipped');
    assert.deepEqual([rig.probes, rig.asked], [0, []]);
    assert.equal(await readKv(db, PROJECTION_VERSION_KEY), version, 'no rebuild starts');
  });
}

test('a back-off Bandcamp asked for is kept in the store, and only a press goes before it ends', async () => {
  rig.refuseFeed = () => ({ kind: 'error', status: 429, retryAfterMs: 2 * 3_600_000 });
  assert.equal(await gatherInBackground(), 'ran');
  rig.refuseFeed = () => null;
  mock.timers.tick(90 * 60_000);
  const { probes } = rig;
  assert.equal(await gatherInBackground(), 'skipped');
  assert.equal(rig.probes, probes);
  await runner('refresh', runnerDeps(db));
  assert.equal(await landed(), 3);

  mock.timers.tick(20 * 60_000);
  assert.equal(await gatherInBackground(), 'skipped', 'an answered press does not end it');
  await db.execAsync("delete from kv where key like 'backoff%'");
  assert.equal(await gatherInBackground(), 'ran', 'nothing but the store holds it');
});

test('a run the system cuts short keeps its cursor, and an open that came meanwhile walks on from there', async () => {
  rig.feed = stories(25, 1001);
  const system = new AbortController();
  const opened: Promise<void>[] = [];
  rig.refuseFeed = (asked) => {
    if (asked !== 2) return null;
    foreground.currentState = 'active';
    opened.push(runner('open', runnerDeps(db)));
    system.abort();
    return { kind: 'unreachable' };
  };
  assert.equal(await gatherInBackground(system.signal), 'ran');
  assert.equal((await readKv<GatherState>(db, GATHER_KEY))?.lastError, null);
  await Promise.all(opened);
  assert.equal(rig.cursors[3], rig.cursors[2]);
  assert.equal(await landed(), 25);
});

test('a wake with no answer leaves the next open due', async () => {
  rig.probe = { kind: 'unreachable' };
  assert.equal(await gatherInBackground(), 'ran');
  rig.probe = { kind: 'ok', value: FAN };
  assert.equal(await gatherInBackground(), 'ran');
  assert.equal(await landed(), 3);
});

test('its Tally waits in the outbox with no screens mounted', async () => {
  await turnSharingOn(db, '3b9f0c52-8a0e-4c2f-9a41-6f1d2b7e9c10', START);
  await gatherInBackground();
  const queued = await db.getAllAsync<{ body: string }>('select body from tally_outbox');
  const [, name, flags, props] = JSON.parse(queued[0]?.body ?? '[]') as [number, string, number, { reason: string }];
  assert.deepEqual([queued.length, name, flags, props.reason], [1, 'gather_finished', 3, 'background']);
});

test('a store emptied for a sign-in over the Demo is due no rebuild', async () => {
  await emptyStore(db);
  await loadDemo(db, START);
  await emptyStore(db);
  await writeKv(db, GATHER_KEY, caughtUp);
  assert.equal(await gatherInBackground(), 'ran');
});

test('a store that will not open fails the run without throwing', async (t) => {
  const warning = t.mock.method(console, 'warn', () => undefined);
  await removeSharedStore();
  nativeStore(() => Promise.reject(new Error('disk I/O error')));
  assert.equal(await gatherInBackground(), 'failed');
  assert.deepEqual(warning.mock.calls.map((call) => call.arguments), [['background gather stopped on the store:', 'disk I/O error']]);
});

test('screens that mount mid-run load the running phase, then hear the rest of the run until they unmount', async () => {
  const states: GatherState[] = [];
  const tallies: Tally[] = [];
  let invalidated = 0;
  let unbind = () => undefined as void;
  let loading: Promise<GatherState> | null = null;
  rig.refuseFeed = () => {
    if (loading !== null) return null;
    const setGather = (state: GatherState) => { states.push(state); };
    const invalidate = () => { invalidated += 1; };
    unbind = bindScreens({ setGather, invalidate, setStopped: () => undefined, track: (tally) => tallies.push(tally) });
    loading = loadGatherState({ db, setGather, invalidate });
    return null;
  };
  assert.equal(await gatherInBackground(), 'ran');
  assert.notEqual(states[0]?.phase, 'idle');
  assert.deepEqual(states.at(-1), await readKv(db, GATHER_KEY));
  assert.equal(states.at(-1)?.phase, 'idle');
  assert.ok(invalidated > 0);
  assert.deepEqual(tallies, [], 'the outbox takes them');

  unbind();
  const heard = states.length;
  mock.timers.tick(3_600_000);
  assert.equal(await gatherInBackground(), 'ran');
  assert.equal(states.length, heard);
});
