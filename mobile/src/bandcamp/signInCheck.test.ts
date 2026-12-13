/// <reference types="node" />
/** Navigation, foreground and manual checks share one probe. A closed sheet gets no late result (ADR-0020). */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';

import { signInCheck } from './signInCheck';
import type { BandcampAnswer, Identity } from './wire';

type Answer = BandcampAnswer<Identity>;
const fan: Answer = { kind: 'ok', value: { fanId: 42, username: 'night' } };

test('only an actual trip away checks again, even if the form has not navigated', async () => {
  const seen: Answer[] = [];
  const checks = signInCheck(async () => fan, async (answer) => { seen.push(answer); }, assert.fail);
  for (const state of ['inactive', 'active', 'active'] as const) checks.changed(state);
  await setImmediate();
  assert.deepEqual(seen, []);
  for (const state of ['background', 'inactive', 'active', 'active'] as const) checks.changed(state);
  await setImmediate();
  assert.deepEqual(seen, [fan]);
});

test('overlapping returns and landings prompt one follow-up only for a missed sign-in or a lost connection', async () => {
  for (const first of [fan, { kind: 'logged_out' }, { kind: 'unreachable' }, { kind: 'error', status: 429 }] as const) {
    const held = Promise.withResolvers<Answer>();
    let calls = 0;
    const seen: Answer[] = [];
    const checks = signInCheck(async () => (++calls === 1 ? held.promise : fan), async (answer) => { seen.push(answer); }, assert.fail);
    const flight = checks.check();
    checks.changed('background');
    checks.changed('active');
    void checks.check();
    assert.equal(calls, 1);
    held.resolve(first);
    await flight;
    const retry = first.kind === 'logged_out' || first.kind === 'unreachable';
    assert.deepEqual([calls, ...seen], retry ? [2, fan] : [1, first]);
  }
});

test('cancel aborts a check and ignores a late Fan, queued callbacks and later returns', async () => {
  const held = Promise.withResolvers<Answer>();
  const signals: AbortSignal[] = [];
  const checks = signInCheck(async (signal) => { signals.push(signal); return held.promise; }, async () => assert.fail(), assert.fail);
  const flight = checks.check();
  void checks.check();
  checks.cancel();
  held.resolve(fan);
  await flight;
  await checks.check();
  assert.deepEqual(signals.map((s) => s.aborted), [true]);
});

test('a failed save can be checked again without a fresh page', async () => {
  const seen: string[] = [];
  const checks = signInCheck(async () => fan, async (answer) => {
    if (!seen.length) throw new Error('store unavailable');
    seen.push(answer.kind);
  }, () => seen.push('failed'));
  await checks.check();
  await checks.check();
  assert.deepEqual(seen, ['failed', 'ok']);
});
