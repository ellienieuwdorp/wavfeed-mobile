/// <reference types="node" />
/** Run the actual tab heading graphs with Animated's JS implementation. Stand in
 * for native layout and the two ways ScrollView reports the next sticky header. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { compile } from '../../test/compile';
import * as shared from '@/lib/sharedValues';
import * as geometry from './sectionGeometry';
import { SIGNAL_ROOM } from './waveform';

type Node = { __getValue: () => number };
const { Animated } = createRequire(import.meta.url)('react-native-web') as {
  Animated: { Value: new (initial: number) => Node & { setValue: (n: number) => void; interpolate: (config: ReturnType<typeof geometry.titleGeometry>['scale']) => Node } };
};

test('the iOS indicator follows the waveform through a pull, a filtered title and collapse', () => {
  const cover = 44 + SIGNAL_ROOM;
  for (const safe of [0, 59]) {
    const inset = (offset: number, height = 66) => geometry.indicatorInset(cover, height - 44, offset, safe);
    assert.equal(inset(-safe - 50), 66 + SIGNAL_ROOM);
    assert.equal(inset(-safe + 12), 54 + SIGNAL_ROOM);
    assert.equal(inset(-safe + 30, 138), 108 + SIGNAL_ROOM);
    assert.equal(inset(-safe + 30), cover);
    assert.equal(inset(2000), cover);
  }
});

test('a fitted large title and its baseline follow a pull, collapse and reversal', () => {
  const layout = { start: -59, run: 34, top: 14, height: 52, baseline: 41, center: 22, ratio: 0.5, slot: 210, width: 280, reduce: false };
  const scroll = new Animated.Value(layout.start);
  const { scale, shift } = geometry.titleGeometry(layout);
  const size = scroll.interpolate(scale);
  const row = scroll.interpolate(shift);
  const reduced = scroll.interpolate(geometry.titleGeometry({ ...layout, reduce: true }).scale);
  const at = (distance: number) => {
    scroll.setValue(layout.start + distance);
    return [size.__getValue(), row.__getValue(), reduced.__getValue()];
  };
  assert.deepEqual([-50, 0, 17, 34, 900, 17].map(at), [
    [0.75, -3.75, 0.75], [0.75, -3.75, 0.75], [0.625, -14.625, 0.5],
    [0.5, -25.5, 0.5], [0.5, -25.5, 0.5], [0.625, -14.625, 0.5],
  ]);
});

function week() {
  let i = 0;
  let nativeY = 0;
  const slots: unknown[] = [];
  const ref = { current: { setNextHeaderY: (y: number) => { nativeY = y; } } };
  const make = (factory: () => unknown) => factory();
  const imports: Record<string, unknown> = {
    react: {
      createContext: () => 'opacity', useMemo: make, useEffect: () => undefined, useLayoutEffect: make,
      useState: (factory: () => unknown) => [slots[i++] ??= factory()], useRef: () => ref,
      useImperativeHandle: (handle: { current: unknown }, factory: () => unknown) => { handle.current = factory(); },
    },
    'react/jsx-runtime': { jsx: (element: unknown, props: unknown) => typeof element === 'function' ? element(props) : props },
    'react-native': { Platform: { OS: 'android' }, Animated },
    'expo-router': { useNavigation: () => null },
    '@/components/TabStack': { useBarCover: () => new Animated.Value(96) },
    '@/lib/sharedValues': shared, './sectionGeometry': geometry,
  };
  type Band = { value: Node; children: { onLayout: (event: unknown) => void } };
  const exports = {} as { useWeekBands: (items: []) => { bands: { StickyHeaderComponent: (props: unknown) => Band } } };
  compile(new URL('./WeekHead.tsx', import.meta.url)).runInNewContext({ exports, require: (name: string) => imports[name] ?? {} });
  const { StickyHeaderComponent } = exports.useWeekBands([]).bands;
  const firstSlot = i;
  const scroll = new Animated.Value(0);
  const handle = { current: { setNextHeaderY: (_y: number) => assert.fail() } };
  const render = (nextHeaderLayoutY?: number) => {
    i = firstSlot;
    const band = StickyHeaderComponent({ ref: handle, scrollAnimatedValue: scroll, nextHeaderLayoutY, onLayout: () => undefined });
    band.children.onLayout({ nativeEvent: { layout: { height: 31, y: 120 } } });
    return (at: number) => { scroll.setValue(at); return band.value.__getValue(); };
  };
  return { render, next: (y: number) => handle.current.setNextHeaderY(y), nativeY: () => nativeY };
}

test('the last week stays readable beyond a million points of history', () => {
  const opacity = week().render();
  assert.equal(opacity(1_067_003), 1);
});

test('filtering out the next week releases both the native collision and the outgoing fade', () => {
  const band = week();
  const opacity = band.render();
  band.next(500);
  assert.equal(band.nativeY(), 500);
  assert.deepEqual([374, 378, 382, 378].map(opacity), [1, 0.5, 0, 0.5]);
  assert.equal(band.render()(382), 1);
  assert.equal(band.nativeY(), 0);
  assert.equal(band.render(600)(478), 0.5);
  assert.equal(band.nativeY(), 600);
});

test('the compact rule meets the successor and leaves space for wrapped words and an enlarged link', () => {
  for (const target of [44, 48]) {
    const { lift, travel } = geometry.sectionGeometry(250, target, target, 20);
    assert.equal(target - lift, 31);
    assert.equal(travel + target - lift, 250);
    const wrapped = geometry.sectionGeometry(382, 118, target, 32);
    assert.ok(118 - wrapped.lift >= 70 * 0.75 + 32 + 8);
    assert.equal(wrapped.travel + 118 - wrapped.lift, 382);
  }
});
