/// <reference types="node" />
/** Who takes the store, and the setup that comes with them, through the real store and gather state (ADR-0020, ADR-0031). */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { testDb } from '../../test/nodeDb';
import { loadDemo } from '../demo/demo';
import type { GatherState } from '../fetcher/sink';
import { finishSetup, loadSetup, needsInvitation, setupFan } from '../notifications/ui/firstRun';
import { readKv, writeKv } from '../store/kv';
import { countRawDocuments } from '../store/rawDocuments';
import { createGatherSink, patchGather, readStoredGather, readStoredIdentity } from './gatherSink';
import { saveSignIn } from './signIn';

const fan = { fanId: 42, username: 'night' };
const other = { fanId: 43, username: null };

async function store(t: TestContext) {
  const db = await testDb(t);
  await loadSetup(db);
  const seen: GatherState[] = [];
  const deps = { db, setGather: (next: GatherState) => seen.push(next), invalidate: () => undefined };
  return {
    db, deps, seen,
    connect: (who = fan, signal = new AbortController().signal) => saveSignIn(deps, who, signal),
    /** A turn that finds a session Connect never confirmed. */
    discover: (who: typeof fan | typeof other = fan) => createGatherSink(deps).patchGatherState({ identity: who, pausedReason: null }),
    /** The stored Fan, the one the screens hold and the one with setup to come, the last as the next launch reads it. */
    fans: async () => { await loadSetup(db); return [(await readStoredIdentity(db))?.fanId, (await readStoredGather(db)).identity?.fanId, setupFan()]; },
  };
}

test('the first Fan owns the store, a different Fan is refused, and the same Fan reconnects without a second setup', async (t) => {
  for (const by of ['connect', 'discover'] as const) {
    const at = await store(t);
    await at[by]();
    assert.equal(setupFan(), 42);
    assert.deepEqual(await at.fans(), [42, 42, 42]);
    assert.deepEqual(at.seen[0], await readStoredGather(at.db));
    await finishSetup(at.db);
    assert.equal(setupFan(), null);
    await patchGather(at.deps, { pausedReason: 'logged_out', initialWalkDone: true });
    const published = at.seen.length;
    assert.deepEqual(await saveSignIn(at.deps, other, new AbortController().signal), { kind: 'refused', owner: 'night' });
    assert.equal(at.seen.length, published);
    assert.equal((await readStoredGather(at.db)).pausedReason, 'logged_out');
    await at[by]();
    assert.deepEqual(await at.fans(), [42, 42, null]);
    assert.deepEqual([at.seen.at(-1)?.pausedReason, at.seen.at(-1)?.initialWalkDone], [null, true]);
    assert.equal(await needsInvitation(at.db, 42), false);
  }
});

test('a Fan whose setup cannot be written is not kept, and the next claim installs both', async (t) => {
  const at = await store(t);
  await at.db.execAsync("create trigger full before insert on kv when new.key = 'notificationSetup' begin select raise(abort, 'disk full'); end");
  for (const claim of [at.connect, at.discover]) await assert.rejects(claim(), /disk full/);
  assert.deepEqual([await at.fans(), at.seen], [[undefined, undefined, null], []]);
  await at.db.execAsync('drop trigger full');
  await at.discover();
  assert.deepEqual(await at.fans(), [42, 42, 42]);
});

test('claims that race leave one Fan, never the Demo or another Fan over them', async (t) => {
  for (const connectFirst of [true, false]) {
    const at = await store(t);
    const claims = [at.connect, () => at.discover(other)];
    await Promise.allSettled((connectFirst ? claims : claims.toReversed()).map((claim) => claim()));
    const [owner, ...rest] = await at.fans();
    assert.ok(owner === 42 || owner === 43);
    assert.deepEqual(rest, [owner, owner]);
  }
  const at = await store(t);
  await Promise.all([at.discover(), loadDemo(at.db)]);
  assert.deepEqual([await at.fans(), await countRawDocuments(at.db)], [[42, 42, 42], 0]);
});

test('only a confirmed sign-in replaces the Demo, starting fresh history in the theme chosen there', async (t) => {
  const { db, connect, fans } = await store(t);
  await loadDemo(db);
  assert.equal((await fans())[2], null);
  for (const key of ['appearance', 'releaseFilter']) await writeKv(db, key, 'dark');
  const cancelled = new AbortController();
  const attempt = connect(fan, cancelled.signal);
  cancelled.abort();
  assert.equal((await attempt).kind, 'cancelled');
  assert.ok(await countRawDocuments(db));
  await connect();
  assert.equal(await countRawDocuments(db), 0);
  assert.deepEqual([await readKv(db, 'appearance'), await readKv(db, 'releaseFilter')], ['dark', null]);
  assert.deepEqual(await fans(), [42, 42, 42]);
  assert.equal((await readStoredGather(db)).initialWalkDone, false);
});
