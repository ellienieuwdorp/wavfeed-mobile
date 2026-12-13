/// <reference types="node" />
/** Only a completed follow walk may invite a listener to find Pages (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEMO_FAN_ID } from '@/demo/fan';
import { FAN, followBands, ok, resetRig, rig, stories, turn } from '../../../test/gatherRig';
import { checkAgain, guidance, readDiscovery } from './guidance';

test('no Pages needs a complete current read, a connected Fan and a finished walk', async (t) => {
  await resetRig(t);
  await turn();
  const gather = { ...rig.gather, stopped: false };
  assert.equal(guidance(gather, await readDiscovery(rig.db), true, false), 'partial');
  await followBands([]);
  const facts = await readDiscovery(rig.db);
  const empty = (patch: Partial<typeof gather>) => guidance({ ...gather, ...patch }, facts, true, false);
  assert.equal(empty({}), 'none');
  assert.equal(guidance(gather, false, true, false), 'partial');
  assert.equal(empty({ identity: { ...FAN, username: null } }), 'partial');
  for (const followsStatus of ['pending', 'failed', 'incomplete', 'complete'] as const) {
    assert.equal(empty({ followsStatus }), 'partial');
  }
  assert.equal(empty({ followsAskedAt: rig.clock + 1 }), 'partial');
  assert.equal(empty({ lastError: 'bandcamp_error' }), 'partial');
  assert.equal(empty({ unreachedAt: rig.clock + 1 }), 'offline');
  assert.equal(empty({ initialWalkDone: false }), null);
  assert.equal(empty({ pausedReason: 'logged_out' }), null);
  assert.equal(empty({ identity: { ...FAN, fanId: DEMO_FAN_ID } }), null);
  assert.equal(guidance(gather, facts, true, true), 'checking');
  assert.equal(guidance(gather, facts, false, false), 'hint');
  await rig.db.runAsync('update projection_snapshots set invalid = 1');
  assert.equal(guidance(gather, await readDiscovery(rig.db), true, false), 'partial');
});

test('wishlist and purchases survive an empty follow list, and one explicit recheck can find a new Page immediately', async (t) => {
  await resetRig(t);
  rig.wishlisted = [222];
  await turn();
  await followBands([]);
  const state = async () => guidance({ ...rig.gather, stopped: false }, await readDiscovery(rig.db), true, false);
  assert.equal(await state(), 'wishlist');
  rig.feed = stories(1, 202);
  rig.followed = [123];
  rig.bandDetails = ok({ kind: 'gone', status: 404 });
  await turn(undefined, 'refresh');
  assert.equal(await state(), 'people');
  const app = {
    db: rig.db, gather: { ...rig.gather, stopped: false }, invalidate() {},
    setGather: (state: typeof rig.gather) => { rig.gather = state; },
    runGather: async () => { await turn(undefined, 'refresh'); },
  };
  rig.asked = [];
  await checkAgain(app, () => true);
  assert.equal(rig.asked.length, 0);
  await Promise.all([checkAgain(app, () => false), checkAgain(app, () => false)]);
  assert.equal(rig.asked.filter((step) => step === 'follows').length, 1);
  assert.equal(await state(), 'quiet');
});
