/// <reference types="node" />
/**
 * The background gather through the real runner, turn, sink and store, against test/gatherRig.ts's Bandcamp put in the
 * process's one session. The app state's hooks module is stood in, since Node cannot load its TSX.
 */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { FAN, resetRig, rig, session, START, stories } from '../../test/gatherRig';
import { loadDemo } from '../demo/demo';
import { EMPTY_GATHER_STATE, type GatherState } from '../fetcher/sink';
import { IDENTITY_KEY, readKv, writeKv } from '../store/kv';
import { PROJECTION_VERSION, PROJECTION_VERSION_KEY } from '../store/projection';
import type { Tally } from '../tally/catalogue';
import { GATHER_KEY, loadGatherState } from './gatherSink';
import { bindScreens } from './mountedScreens';
import { bandcampSession, openSharedStore, removeSharedStore, replayOnce } from './storeHandle';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './appState') return { url: 'data:text/javascript,export function useAppState() {}', shortCircuit: true };
    return next(specifier, context);
  },
});
const { gatherInBackground } = await import('./backgroundGather');
const { AppState: foreground } = (await import('react-native')) as { AppState: { currentState: string } };

const native = globalThis as { __openDatabaseAsync?: () => Promise<SQLiteDatabase>; __deleteDatabaseAsync?: () => Promise<void> };
const caughtUp: GatherState = { ...EMPTY_GATHER_STATE, identity: FAN, initialWalkDone: true };
let db: SQLiteDatabase;

beforeEach(async () => {
  await resetRig();
  rig.feed = stories(3, 1001);
  Object.assign(bandcampSession, session);
  mock.timers.enable({ apis: ['Date'], now: START });
  mock.method(console, 'warn', () => undefined);
  foreground.currentState = 'background';
  native.__openDatabaseAsync = async () => Object.assign(rig.db, { closeAsync: async () => undefined });
  native.__deleteDatabaseAsync = async () => undefined;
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

const skips: Record<string, () => Promise<unknown>> = {
  'a Projection rebuild is due': () => writeKv(db, PROJECTION_VERSION_KEY, PROJECTION_VERSION - 1),
  'the first walk is unfinished': () => writeKv(db, GATHER_KEY, { ...caughtUp, initialWalkDone: false }),
  'the last turn is recent': () => writeKv(db, GATHER_KEY, { ...caughtUp, lastTurnAt: START - 60_000 }),
  'the Fan signed out from Settings': () => writeKv(db, GATHER_KEY, { ...caughtUp, pausedReason: 'not_connected' }),
  'the store holds the Demo': () => loadDemo(db, START),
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

test('a store that will not open fails the run without throwing', async () => {
  await removeSharedStore();
  native.__openDatabaseAsync = () => Promise.reject(new Error('disk I/O error'));
  assert.equal(await gatherInBackground(), 'failed');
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
  assert.deepEqual(tallies.map((tally) => tally.name), ['gather_finished']);

  unbind();
  const heard = states.length;
  mock.timers.tick(3_600_000);
  assert.equal(await gatherInBackground(), 'ran');
  assert.equal(states.length, heard);
});
