/// <reference types="node" />
/** One native subscription for any number of holders, and no native set for a value the node already holds. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { setOnChange, sharedBy } from './sharedValues';

/** A stand-in for an Animated value: its listeners by id, and every value set on it. */
function fakeValue() {
  const listeners = new Map<string, (state: { value: number }) => void>();
  const sets: number[] = [];
  let next = 0;
  return {
    listeners,
    sets,
    addListener(callback: (state: { value: number }) => void) {
      const id = String(next++);
      listeners.set(id, callback);
      return id;
    },
    removeListener(id: string) {
      listeners.delete(id);
    },
    setValue(value: number) {
      sets.push(value);
    },
  };
}

type Fake = ReturnType<typeof fakeValue>;

const shared = sharedBy((value: Fake, callback: (state: { value: number }) => void) => {
  const id = value.addListener(callback);
  return () => value.removeListener(id);
});
const listen = (value: Fake) => shared(value, () => undefined);

test('any number of holders share one listener, which goes when the last of them lets go', () => {
  const value = fakeValue();
  const [first, second, third] = [listen(value), listen(value), listen(value)];
  assert.equal(value.listeners.size, 1);
  first();
  third();
  assert.equal(value.listeners.size, 1);
  second();
  assert.equal(value.listeners.size, 0);
  const again = listen(value);
  assert.equal(value.listeners.size, 1);
  again();
  assert.equal(value.listeners.size, 0);
});

test('a new value gets its own listener while the old one keeps its holders', () => {
  const old = fakeValue();
  const fresh = fakeValue();
  const leaving = listen(old);
  const arriving = listen(fresh);
  assert.deepEqual([old.listeners.size, fresh.listeners.size], [1, 1]);
  leaving();
  assert.deepEqual([old.listeners.size, fresh.listeners.size], [0, 1]);
  arriving();
});

test('a set equal to the last one, or to the starting value, never reaches the value', () => {
  const value = fakeValue();
  const set = setOnChange(value, 0);
  for (const next of [0, 4, 4, 4, 2, 2, 4, 0]) set(next);
  assert.deepEqual(value.sets, [4, 2, 4, 0]);
});
