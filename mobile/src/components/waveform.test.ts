/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BASE, INK_WIDTH, SIGNAL_ROOM, waveform } from './waveform';

// A quadratic segment stays inside the bounds of its control point and endpoints.
function heights(d: string) {
  return Array.from(d.matchAll(/Q[\d.]+ ([-\d.]+) [\d.]+ ([-\d.]+)/g), ([, control, end]) =>
    [Number(control) - BASE, Number(end) - BASE]).flat();
}

test('the stroke fits between the title and week during a pull, release and sync', () => {
  for (const width of [320, 402, 768]) {
    for (const distance of [0, 3, 18, 54, 80, 175]) {
      for (const progress of [0, 0.3, 0.5, 0.97]) {
        for (const wide of [0, 0.5, 1]) {
          const values = heights(waveform(width, distance, progress, 1, 0, progress, 0.24, 1, wide).track);
          assert.ok(values.length > 0);
          assert.ok(Math.min(...values) - INK_WIDTH / 2 >= -SIGNAL_ROOM);
          assert.ok(Math.max(...values) + INK_WIDTH / 2 <= distance + SIGNAL_ROOM);
          assert.equal(values.at(-1), 0);
        }
      }
    }
  }
});

test('release keeps oscillating through the final points before progress arrives', () => {
  for (const distance of [12, 6, 3, 2, 1, 0]) {
    const values = heights(waveform(402, distance, 0.5, 0, 0.8, 0, 0.1, 0, 0).track);
    assert.ok(Math.max(...values) - Math.min(...values) > 5);
  }
  assert.equal(waveform(402, 0, 0.5, 0, 0, 0, 0, 0, 0).track, `M0 ${BASE}H402`);
});

test('quiet progress moves at a fixed fraction and joins across clock cycles', () => {
  const quiet = (phase: number) => waveform(402, 0, 0.5, 0, 0, 0.35, phase, 0.38, 0).track;
  assert.notEqual(quiet(0), quiet(0.25));
  assert.equal(quiet(0), quiet(1));
  assert.ok(heights(quiet(0)).every((y) => Math.abs(y) < 3));
});

test('the progress stroke ends at the fill edge through a pull and a quiet sync', () => {
  for (const distance of [0, 65]) {
    for (const edge of [0, 1, 4.5, 120.5, 400, 402]) {
      const { track, ink } = waveform(402, distance, 0.5, 1, 0, edge / 402, 0.2, 1, 0);
      if (!edge) assert.equal(ink, '');
      else if (edge === 402) assert.equal(ink, track);
      else {
        assert.doesNotMatch(ink, /NaN|Infinity/);
        const end = ink.split('Q').at(-1)?.split(' ').at(-2);
        assert.equal(Number(end), edge);
      }
    }
  }
});
