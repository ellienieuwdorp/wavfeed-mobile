/// <reference types="node" />
/** When a caught-up feed is due: every fifteen minutes by the app's own timer, and on a clock that was set back. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dueFrom, GATHER_INTERVAL_MS } from './cadence';

const AT = Date.UTC(2026, 8, 25, 12);

test('the tick a whole interval after the one that started the last turn finds the next turn due', () => {
  const stampedAt = AT + 300;
  assert.equal(dueFrom(false, stampedAt, AT + GATHER_INTERVAL_MS), 'due');
  assert.equal(dueFrom(false, stampedAt, AT + GATHER_INTERVAL_MS / 2), 'no');
});

test('a turn stamped a day ahead, before the clock was set back, does not hold the next one off', () => {
  assert.equal(dueFrom(false, AT + 86_400_000, AT), 'due');
  assert.equal(dueFrom(false, AT + 300, AT), 'no', 'a turn that has only just started');
});
