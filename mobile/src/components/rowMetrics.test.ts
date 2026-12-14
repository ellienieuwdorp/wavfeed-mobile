/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { rowMetrics } from './rowMetrics';

test('a fold shifting previously measured Releases leaves no holes in the list window', () => {
  const { measure, layout } = rowMetrics(68);
  const keys = ['header', 'shelf', 'week:1', 'a:1', 'a:2', 'gap:0', 'week:0', 'drop:3'];
  measure('shelf', 277);
  measure('week:1', 52);
  measure('a:1', 80);
  const start = layout(keys, 3);
  assert.equal(start.offset, 64 + 277 + 52);
  assert.equal(layout(keys, 4).length, 80);
  const shifted = ['header', 'week:2', 'a:5', ...keys.slice(2)];
  measure('header', 130);
  assert.equal(layout(shifted, 4).offset, 130 + 31 + 80 + 52);
  measure('week:2', 48);
  for (const list of [shifted, keys, shifted]) {
    let edge = 0;
    for (let i = 0; i < list.length; i++) {
      const row = layout(list, i);
      assert.equal(row.offset, edge);
      edge += row.length;
    }
  }
});

test('filter messages and rounding do not resize every release when a filter clears', () => {
  const { measure, layout } = rowMetrics(68);
  const keys = ['header', 'a:1', 'a:2'];
  measure('nomatch', 127);
  assert.equal(layout(['header', 'nomatch'], 1).length, 127);
  assert.equal(layout(keys, 2).length, 68);
  measure('a:1', 90);
  measure('a:2', 90.33);
  assert.equal(layout(keys, 2).offset, 64 + 90);
  measure('a:2', 68);
  assert.equal(layout(keys, 2).offset, 64 + 68);
});
