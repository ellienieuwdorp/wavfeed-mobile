/// <reference types="node" />
/** A pull queued during a history page shares the runner, its store and Bandcamp's back-off. */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';

import { feedAnswer, PAGE_SIZE, resetRig, rig, session, START, stories } from '../../test/gatherRig';
import { checkingRecent, gatherOnClock, readDue, runner } from '../../test/runner';
import { patchGather } from './gatherSink';
import type { RunnerDeps } from './mountedScreens';

let app: RunnerDeps;
beforeEach(async (t) => {
  await resetRig(t);
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: START });
  rig.feed = stories(5 * PAGE_SIZE, 1000);
  app = {
    db: rig.db,
    session: session as RunnerDeps['session'],
    setGather: (state) => { rig.gather = state; },
    invalidate: () => undefined,
    setStopped: () => undefined,
    track: () => undefined,
  };
});
afterEach(() => mock.timers.reset());

for (const outcome of ['success', 'depth probe', 'refusal', 'sign-out'] as const) {
  test(`two pulls during a history walk share a fresh page and its dates (${outcome})`, async (t) => {
    const requests: Promise<void>[] = [];
    const dated: number[] = [];
    const probes = t.mock.method(session, 'probeIdentity');
    const fetch = session.fetchFeedUpdates;
    const date = rig.releasePage;
    rig.releasePage = (id, type) => {
      if (checkingRecent()) dated.push(id);
      return date(id, type);
    };
    let polls = 0;
    let resumed = false;
    const recent = stories(2, 9000, 1);
    const probing = outcome === 'depth probe';
    const checkpoint = rig.feed[PAGE_SIZE * (probing ? 1 : 2) - 1]?.at;
    t.mock.method(session, 'fetchFeedUpdates', async (fan: number, cursor: number) => {
      const current = await rig.sink.readWalk();
      if (checkingRecent()) {
        polls++;
        assert.equal(cursor, Math.floor(Date.now() / 1000));
        assert.equal(current?.olderThan, checkpoint);
        if (outcome === 'refusal') return { kind: 'error', status: 429, retryAfterMs: 600_000 };
        return feedAnswer(recent, new Date(Date.now()).toISOString());
      }
      if (polls && !resumed) {
        assert.equal(current?.olderThan, checkpoint);
        if (probing) {
          assert.equal(current?.probeChecks, 1);
          assert.equal(current.probed, false);
          assert.notEqual(cursor, checkpoint);
        } else assert.equal(cursor, checkpoint);
        assert.deepEqual(dated, [9000, 9001]);
        resumed = true;
      }
      if (current?.pagesDone === 1 && current.probed !== probing && requests.length === 0) {
        requests.push(runner('refresh', app), runner('refresh', app));
        if (outcome === 'sign-out') await patchGather(app, { pausedReason: 'not_connected' });
      }
      return fetch(fan, cursor);
    });
    await gatherOnClock(app);
    await Promise.all(requests);
    assert.equal(requests.length, 2);
    assert.equal(checkingRecent(), false);
    assert.equal(polls, outcome === 'sign-out' ? 0 : 1);
    const priority = probes.mock.calls.filter(({ arguments: [request] }) => request?.press);
    assert.equal(priority.length, polls);
    assert.equal(resumed, outcome === 'success' || probing);
    if (outcome === 'success' || probing) {
      assert.equal(rig.gather.initialWalkDone, true);
      assert.equal(rig.gather.newestStoryDate, rig.feed[0]?.at);
    } else {
      assert.equal((await rig.sink.readWalk())?.olderThan, checkpoint);
      if (outcome === 'refusal') assert.equal(await readDue(rig.db, Date.now()), 'no');
      else assert.equal(rig.gather.pausedReason, 'not_connected');
    }
  });
}

test('after a pull during release dates the runner finishes the queue without a second head check', async () => {
  rig.feed = stories(2, 1000);
  const date = rig.releasePage;
  const requests: Promise<void>[] = [];
  let reads = 0;
  rig.releasePage = (id, type) => {
    if (!requests.length) {
      reads = rig.cursors.length;
      rig.feed = stories(1, 9000, 1);
      requests.push(runner('refresh', app));
    }
    return date(id, type);
  };
  await gatherOnClock(app);
  await Promise.all(requests);
  assert.equal(rig.cursors.length, reads + 1);
  assert.deepEqual(rig.releasePages, [1000, 9000, 1001]);
});

test('an unchanged head does not request another library read before history resumes', async (t) => {
  const fetch = session.fetchFeedUpdates;
  // The repeated feed answer has no new dates to publish.
  rig.releasePage = () => ({ kind: 'unreachable' });
  let checking = false;
  let resumed = false;
  let reloads = 0;
  let request: Promise<void> | undefined;
  t.mock.method(session, 'fetchFeedUpdates', async (fan: number, cursor: number) => {
    if (checkingRecent()) checking = true;
    else if (checking) resumed = true;
    else if (!request && (await rig.sink.readWalk())?.pagesDone === 1) request = runner('refresh', app);
    return fetch(fan, cursor);
  });
  const deps = { ...app, invalidate: () => { if (checking && !resumed) reloads++; } };
  await gatherOnClock(deps);
  await request;
  assert.equal(resumed, true);
  assert.equal(reloads, 0);
});
