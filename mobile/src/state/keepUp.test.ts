/// <reference types="node" />
/** What a wake does with the stored switch, against test/gatherRig.ts's Bandcamp. The app state's hooks module is stood in. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { FAN, resetRig, rig, session } from '../../test/gatherRig';
import { EMPTY_GATHER_STATE, type GatherState } from '../fetcher/sink';
import { writeKv } from '../store/kv';
import { GATHER_KEY } from './gatherSink';
import { bandcampSession, openSharedStore, removeSharedStore, replayOnce } from './storeHandle';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './appState') return { url: 'data:text/javascript,export function useAppState() {} export function useGatherDetail() {}', shortCircuit: true };
    return next(specifier, context);
  },
});
const { KEEP_UP_KEY, keepUp } = await import('./keepUp');

const native = globalThis as { __openDatabaseAsync?: () => Promise<SQLiteDatabase>; __deleteDatabaseAsync?: () => Promise<void> };
const caughtUp: GatherState = { ...EMPTY_GATHER_STATE, identity: FAN, initialWalkDone: true };

beforeEach(async (t) => {
  await resetRig(t);
  Object.assign(bandcampSession, session);
  native.__openDatabaseAsync = async () => Object.assign(rig.db, { closeAsync: async () => undefined });
  native.__deleteDatabaseAsync = async () => undefined;
});
afterEach(removeSharedStore);

const cases: readonly [string, boolean | null, GatherState, boolean][] = [
  ['gathers while the switch is on', true, caughtUp, true],
  ['asks Bandcamp nothing while it is off', false, caughtUp, false],
  ['asks Bandcamp nothing once it signed the Fan out', true, { ...caughtUp, pausedReason: 'logged_out' }, false],
];
for (const [what, answer, gather, asks] of cases) {
  test(`a wake ${what}`, async () => {
    const db = await openSharedStore();
    await replayOnce(db);
    await writeKv(db, GATHER_KEY, gather);
    await writeKv(db, KEEP_UP_KEY, answer);
    await keepUp(new AbortController().signal);
    assert.equal(rig.probes > 0, asks);
  });
}
