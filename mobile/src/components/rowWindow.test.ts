/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { rowMetrics } from './rowMetrics';
import { rowWindow, type RowWindow } from './rowWindow';

const keys = ['header', 'shelf', ...Array.from({ length: 15_000 }, (_, i) =>
  i % 100 ? 'item:a:' + i : 'week:' + i)];
const rows = (view: RowWindow) => view.cells.filter(c => c.slot !== undefined);

test('a long jump keeps the pinned week, next collision and exact measured list extent in either direction', () => {
  const metrics = rowMetrics(68);
  metrics.measure('shelf', 300);
  metrics.measure('week:7000', 62);
  const height = 900;
  const boundary = metrics.layout(keys, 7102).offset;
  const middle = rowWindow(keys, metrics, boundary - 300, height);
  assert.deepEqual(middle.cells.filter(c => c.sticky).map(c => c.key), ['week:7000', 'week:7100']);
  const end = rowWindow(keys, metrics, middle.total + height, height, middle);
  assert.equal(Math.max(...end.cells.map(c => c.index)), keys.length - 1);
  const start = rowWindow(keys, metrics, -200, height, end);
  for (const window of [middle, end, start]) {
    assert.ok(window.cells.length < 50);
    assert.deepEqual(window.cells.slice(0, 2).map(c => c.key), ['header', 'shelf']);
    const visible = new Set(window.cells.map(c => c.index));
    for (let i = 0; i < keys.length; i++) {
      const { offset, length } = metrics.layout(keys, i);
      if (offset < window.y + height && offset + length > window.y) assert.ok(visible.has(i));
      if (i === keys.length - 1) assert.equal(offset + length, window.total);
    }
    for (const cell of window.cells) assert.equal(cell.top, metrics.layout(keys, cell.index).offset);
    assert.equal(new Set(rows(window).map(c => c.slot)).size, rows(window).length);
  }
  assert.equal(rowWindow([], metrics, 1000, height, end).total, 0);
});

test('overlap keeps identity, untouched slots recycle and an active press never transfers to a different Release', () => {
  const metrics = rowMetrics(68);
  const previous = rowWindow(keys, metrics, 5000, 800);
  const first = rows(previous).sort((a, b) => a.index - b.index);
  const pressed = first[0]?.slot;
  assert.ok(pressed !== undefined);
  const next = rowWindow(keys, metrics, 5500, 800, previous, new Set([pressed]));
  assert.ok(!rows(next).some(c => c.slot === pressed));
  const held = first.filter(a => rows(next).some(b => a.key === b.key));
  assert.ok(held.length > 10);
  for (const row of held) assert.equal(rows(next).find(c => row.key === c.key)?.slot, row.slot);
  assert.ok(rows(next).some(a => first.some(b => a.slot === b.slot && a.key !== b.key)));
  const filtered = rowWindow(['header', 'week:new', 'drop:3', 'bought:1', 'upcoming:4'], metrics, 5500, 800, next);
  assert.equal(filtered.y, 0);
  assert.equal(rows(filtered).length, 3);
  assert.ok(rows(filtered).every(a => !rows(next).some(b => a.slot === b.slot)));
});

test('scrolling across week boundaries retains spare slots instead of allocating fresh ones', () => {
  const metrics = rowMetrics(68);
  let view = rowWindow(keys, metrics, 4000, 800);
  const peak = view.next;
  for (let y = 4200; y <= 12_000; y += 220) view = rowWindow(keys, metrics, y, 800, view);
  assert.equal(view.next, peak);
});
