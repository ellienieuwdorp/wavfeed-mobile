/// <reference types="node" />
/** The sign-in handoff through the real store and gather state (ADR-0020). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openTestStore } from '../../test/nodeDb';
import { loadDemo } from '../demo/demo';
import type { GatherState } from '../fetcher/sink';
import { countRawDocuments } from '../store/rawDocuments';
import { patchGather, readStoredGather, readStoredIdentity } from './gatherSink';
import { saveSignIn } from './signIn';

const fan = { fanId: 42, username: 'night' };

test('the first Fan owns the store, a different Fan is refused, and the same Fan can reconnect', async (t) => {
  const { db, close } = await openTestStore();
  t.after(close);
  const seen: GatherState[] = [];
  const deps = { db, setGather: (next: GatherState) => seen.push(next), invalidate: () => undefined };
  const { signal } = new AbortController();
  assert.deepEqual(await saveSignIn(deps, fan, signal), { kind: 'saved' });
  assert.equal((await readStoredIdentity(db))?.fanId, fan.fanId);
  assert.deepEqual(seen[0], await readStoredGather(db));
  await patchGather(deps, { pausedReason: 'logged_out', initialWalkDone: true });
  assert.deepEqual(await saveSignIn(deps, { fanId: 43, username: null }, signal), { kind: 'refused', owner: 'night' });
  assert.equal((await readStoredIdentity(db))?.fanId, fan.fanId);
  assert.equal((await readStoredGather(db)).pausedReason, 'logged_out');
  assert.equal(seen.length, 2);
  await saveSignIn(deps, fan, signal);
  assert.equal(seen[2]?.pausedReason, null);
  assert.equal(seen[2].initialWalkDone, true);
});

test('only a confirmed sign-in replaces the Demo and starts fresh history', async (t) => {
  const { db, close } = await openTestStore();
  t.after(close);
  await loadDemo(db);
  const deps = { db, setGather: () => undefined, invalidate: () => undefined };
  const cancelled = new AbortController();
  const attempt = saveSignIn(deps, fan, cancelled.signal);
  cancelled.abort();
  assert.equal((await attempt).kind, 'cancelled');
  assert.ok(await countRawDocuments(db));
  await saveSignIn(deps, fan, new AbortController().signal);
  assert.equal(await countRawDocuments(db), 0);
  const state = await readStoredGather(db);
  assert.deepEqual(state.identity, fan);
  assert.equal(state.initialWalkDone, false);
});
