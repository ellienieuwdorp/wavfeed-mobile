/// <reference types="node" />
/** A held Fan is signed in only while no pause says otherwise (ADR-0016 amendment 2026-10-02). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEMO_FAN_ID } from '../demo/fan';
import { EMPTY_GATHER_STATE } from '../fetcher/sink';
import { gatherStatus } from './status';
import { standingOf, unreached } from './standing';

const FAN = { fanId: 2214537 };

test('a Fan signed out from Settings, or paused by Bandcamp, is not connected though the store still holds them', () => {
  assert.equal(standingOf(FAN, null), 'connected');
  assert.equal(standingOf(FAN, 'not_connected'), 'notConnected');
  assert.equal(standingOf(FAN, 'logged_out'), 'signedOut');
  assert.equal(standingOf(null, null), 'notConnected');
  assert.equal(standingOf({ fanId: DEMO_FAN_ID }, null), 'demo');
});

test('a turn that could not reach Bandcamp shows until the feed lands, and a sign-out hides it', () => {
  const failed = { ...EMPTY_GATHER_STATE, lastSuccessAt: 1_000, unreachedAt: 2_000 };
  assert.equal(unreached(failed), true);
  assert.equal(unreached({ ...failed, lastSuccessAt: 3_000 }), false);
  assert.equal(unreached({ ...failed, pausedReason: 'logged_out' }), false);
  assert.equal(unreached({ ...failed, pausedReason: 'not_connected' }), false);
});

test('the header follows the whole chain, including work after the feed and paused or partial updates', () => {
  const now = new Date();
  const ready = { ...EMPTY_GATHER_STATE, identity: { ...FAN, username: null }, initialWalkDone: true, stopped: false, lastSuccessAt: now.getTime() };
  const label = (patch: Partial<typeof EMPTY_GATHER_STATE>, busy = false) => gatherStatus({ ...ready, ...patch }, busy, null, null, now)?.label;
  const phases = ['idle', 'probing', 'walking', 'lists', 'dating', 'sweeping'] as const;
  const fractions = phases.map((phase) => gatherStatus({ ...ready, phase }, true, null, null, now)?.fraction ?? 0);
  assert.ok(fractions.every((n, i) => n > (fractions[i - 1] ?? 0) && n < 1));
  assert.equal(new Set(phases.map((phase) => label({ phase }, true))).size, phases.length);
  assert.equal(label({}), 'Updated just now');
  assert.equal(label({ followsAskedAt: 1 }), 'Feed incomplete');
  assert.equal(label({ pausedReason: 'logged_out' }), 'Signed out');
  assert.equal(label({ lastError: 'bandcamp_unreachable' }), 'No response');
  assert.equal(label({ lastError: 'store_error' }), 'Update paused');
  const pages = { total: 130, remaining: 100, failed: 4 };
  assert.equal(gatherStatus(ready, true, null, pages, now)?.fraction, 0.1 + 0.88 * 26 / 130);
  assert.equal(gatherStatus(ready, false, null, pages, now)?.label, 'Feed incomplete');
  assert.equal(gatherStatus(ready, false, null, undefined, now), null, 'not up to date before the store says so');
  const batch = { phase: 'sweeping', done: 5, total: 10 } as const;
  assert.equal(gatherStatus({ ...ready, phase: batch.phase }, true, null, null, now, false, batch)?.fraction, 0.89);
});
