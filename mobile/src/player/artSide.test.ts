/// <reference types="node" />
/** How the player sheet sizes its art (artSide). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ART_FLOOR, artSide } from './artSide';

// The iOS sheet over its first Track row (app/player.tsx): 264pt that holds, 64pt of title, subtitle and facts lines
// and the 22pt "Tracks" line.
const above = { fixed: 264, rowLines: 64, headLines: 22 };

test('the art keeps the content width while the first Track row shows, then shrinks to its floor', () => {
  // An iPhone 17 Pro: 402pt less two 24pt sides, 874pt less the 62pt status bar, the 10pt sheet drop and the 34pt home
  // indicator. An iPhone SE: 375pt less the sides, 667pt less its 20pt status bar and the drop.
  const cases: [content: number, visible: number, fontScale: number, side: number][] = [
    [354, 768, 1, 354],
    [327, 637, 1, 287], // 637 - 264 - 64 - 22 = 287
    [327, 637, 1.353, 257], // 637 - 264 - 64 x 1.353 - 22 x 1.3 = 257.8
    [327, 560, 1.353, ART_FLOOR], // a shorter window: 560 - 264 - 86.6 - 28.6 = 180.8
    [354, 650, 0.823, 303], // the Type lines hold their 64pt below the default size: 650 - 264 - 64 - 22 x 0.823 = 303.9
  ];
  for (const [content, visible, fontScale, side] of cases) assert.equal(artSide(content, visible, fontScale, above), side, `${visible} at ${fontScale}`);
});

test('the "Tracks" line stops growing at the head cap, so the art gives up nothing past it', () => {
  // AX3: the row lines at 64 x 1.6 = 102.4 and the head at 22 x 1.3 = 28.6, not 22 x 2.143 = 47.1.
  assert.equal(artSide(327, 637, 2.143, above), 242); // 637 - 264 - 102.4 - 28.6 = 242
});
