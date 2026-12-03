/// <reference types="node" />
/** A held Fan is signed in only while no pause says otherwise (ADR-0016 amendment 2026-10-02). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEMO_FAN_ID } from '../demo/fan';
import { EMPTY_GATHER_STATE } from '../fetcher/sink';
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
