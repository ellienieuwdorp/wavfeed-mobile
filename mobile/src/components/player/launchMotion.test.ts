/// <reference types="node" />
/** The cutout opens once, with the page hidden until the middle crest is wide enough. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { launchFrame, launchTarget, launchTiming, LAUNCH_MS } from './launchMotion';

test('the first frame matches the native mark and the pullback keeps the page hidden', () => {
  const target = launchTarget(440, 956);
  const start = launchFrame(0, target, 956);
  assert.equal(start.scaleX, 1);
  assert.equal(start.scaleY, 1);
  assert.equal(start.translateY, (448 - 510) / 11.2);
  assert.equal(start.backingOpacity, 1);
  const frames = Array.from({ length: LAUNCH_MS }, (_, ms) => launchFrame(ms, target, 956));
  const low = frames.reduce((a, b) => a.scaleX < b.scaleX ? a : b);
  assert.ok(low.scaleY < low.scaleX && low.scaleX < 1);
  assert.equal(low.backingOpacity, 1);
});

test('the page emerges through the wide crest and the last frame clears every corner', () => {
  for (const [width, height] of [[320, 568], [440, 956], [411, 924], [768, 1024]] as const) {
    const target = launchTarget(width, height);
    let previous = launchFrame(0, target, height);
    let opening = false;
    let fading = false;
    for (let ms = 1; ms <= LAUNCH_MS; ms++) {
      const frame = launchFrame(ms, target, height);
      if (frame.scaleX > previous.scaleX) opening = true;
      if (opening) assert.ok(frame.scaleX >= previous.scaleX && frame.scaleY >= previous.scaleY);
      assert.ok(frame.backingOpacity >= 0 && frame.backingOpacity <= previous.backingOpacity);
      const stroke = frame.scaleY * 96 / 11.2;
      if (stroke < height / 8) assert.equal(frame.backingOpacity, 1);
      if (frame.backingOpacity < 1 && frame.backingOpacity > 0 && stroke < height / 2) fading = true;
      previous = frame;
    }
    assert.ok(fading);
    assert.equal(previous.backingOpacity, 0);
    const diameter = Math.min(previous.scaleX, previous.scaleY) * 96 / 11.2;
    assert.ok(diameter > Math.hypot(width, height + 2 * Math.abs(previous.translateY)));
  }
});

test('only returning launches shorten the wave and overlap the accessory fade', () => {
  assert.deepEqual(launchTiming(false, false, true), { duration: 435, delay: 0 });
  assert.deepEqual(launchTiming(true, false, true), { duration: 360, delay: 0 });
  assert.deepEqual(launchTiming(true, true, true), { duration: 360, delay: 75 });
  assert.deepEqual(launchTiming(true, true, false), { duration: 0, delay: 280 });
  assert.deepEqual(launchTiming(true, false, false), { duration: 0, delay: 0 });
  assert.deepEqual(launchTiming(false, false, false), { duration: 0, delay: 0 });
});

test('the shorter wave covers the full player fade and keeps the original reveal frame for frame', () => {
  const { delay, duration } = launchTiming(true, true, true);
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [440, 956], [411, 924], [768, 1024]] as const) {
    const target = launchTarget(width, height);
    const frame = (ms: number) => launchFrame(ms, target, height, true);
    assert.deepEqual(frame(0), launchFrame(0, target, height));
    for (let ms = 0; ms <= duration; ms++) {
      if (ms + delay <= 280) assert.equal(frame(ms).backingOpacity, 1);
      if (ms >= 200) assert.deepEqual(frame(ms), launchFrame(ms + LAUNCH_MS - duration, target, height));
    }
  }
});
