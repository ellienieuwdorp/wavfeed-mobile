/// <reference types="node" />
/** Repeated folds while a history read is running or cooling down share one trailing read. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { historyReads } from './historyReads';

test('a busy release list finishes its view, reads the latest version once and cancels on exit', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  let version = 0;
  let finish: () => void = () => assert.fail('no read running');
  const seen: number[] = [];
  const reads = historyReads(() => {
    seen.push(version);
    return new Promise<void>((resolve) => { finish = resolve; });
  });
  const fold = () => { version += 1; reads.request(); };
  reads.request();
  fold();
  t.mock.timers.tick(2500);
  fold();
  assert.deepEqual(seen, [0]);
  finish();
  await Promise.resolve();
  t.mock.timers.tick(2499);
  fold();
  assert.deepEqual(seen, [0]);
  t.mock.timers.tick(1);
  assert.deepEqual(seen, [0, 3]);
  t.mock.timers.tick(100);
  finish();
  await Promise.resolve();
  fold();
  reads.stop();
  t.mock.timers.tick(5000);
  assert.deepEqual(seen, [0, 3]);
});

test('a long read cannot put off its successor indefinitely or outlive a change of visit', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  let runs = 0;
  const reads = historyReads(async () => { runs++; });
  reads.request();
  t.mock.timers.tick(12_000);
  reads.request();
  await Promise.resolve();
  t.mock.timers.tick(4000);
  assert.equal(runs, 2);
  reads.request();
  reads.stop();
  await Promise.resolve();
  t.mock.timers.tick(4000);
  assert.equal(runs, 2);
});
