/// <reference types="node" />
/** Native tabs can appear before React delivers focus. Exercise both SVG strokes across that interval. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compile } from '../../test/compile';
import * as wave from './waveform';

test('a tab waiting for focus follows the same live waveform as the focused tab', () => {
  let focused = true;
  let phase = 0;
  const fixed = (value: number) => ({ get: () => value });
  const path = () => wave.waveform(402, 0, 0.5, 0, 0, 0.4, phase, 1, 0);
  const progress = {
    visible: fixed(1), fill: fixed(0.4), phase: { get: () => phase },
    level: fixed(1), emphasis: fixed(0), signal: { get: path },
  };
  const styles: (() => { height?: number })[] = [];
  const surfaces = () => styles.map((style) => style().height).filter((height) => height !== undefined);
  const strokes: (() => { d: string })[] = [];
  const imports: Record<string, unknown> = {
    react: { createContext: () => null, useContext: () => progress },
    'react/jsx-runtime': { jsx: () => null, jsxs: () => null },
    'react-native': { Platform: { OS: 'ios' }, useWindowDimensions: () => ({ width: 402, height: 874 }) },
    'react-native-reanimated': {
      createAnimatedComponent: () => null,
      useDerivedValue: (get: () => string) => ({ get }),
      useAnimatedProps: (props: () => { d: string }) => strokes.push(props),
      useAnimatedStyle: (style: () => { height?: number }) => styles.push(style),
    },
    'expo-router': { useIsFocused: () => focused },
    '@/theme/tokens': { useTokens: () => ({ c: {} }) },
    './waveform': wave,
  };
  const exports = {} as { Separator: (props: unknown) => void };
  compile(new URL('./PullWave.tsx', import.meta.url)).runInNewContext({ exports, require: (name: string) => imports[name] ?? {} });
  const pull = { drag: fixed(0), finger: fixed(0), armed: fixed(0), handoff: fixed(0), reduce: false };
  let distance = 0;
  exports.Separator({ pull: { ...pull, drag: { get: () => distance } } });
  focused = false;
  exports.Separator({ pull });
  assert.equal(strokes.length, 4);
  for (phase of [0, 0.25, 0.5]) {
    for (const [i, stroke] of strokes.entries()) assert.equal(stroke().d, i % 2 ? path().ink : path().track);
  }
  assert.deepEqual(surfaces(), [20, 20]);
  distance = 50;
  assert.deepEqual(surfaces(), [168, 20]);
  for (const [i, stroke] of strokes.slice(0, 2).entries()) assert.notEqual(stroke().d, i ? path().ink : path().track);
  for (const [i, stroke] of strokes.slice(2).entries()) assert.equal(stroke().d, i ? path().ink : path().track);
  distance = 320;
  assert.deepEqual(surfaces(), [504, 20]);
  distance = 0;
  assert.deepEqual(surfaces(), [20, 20]);
});

test('waiting on a manual refresh keeps the full pulse at a fixed history fraction', () => {
  type Frame = (frame: { timeSincePreviousFrame: number }) => void;
  let tick: Frame = () => assert.fail('inactive clock');
  const imports: Record<string, unknown> = {
    react: {
      createContext: () => null, useMemo: (make: () => unknown) => make(),
      useCallback: (f: Frame) => f, useRef: (current: number) => ({ current }),
      useEffect: (run: () => void) => run(),
    },
    'react-native': { Platform: { OS: 'ios' }, useWindowDimensions: () => ({ width: 402 }) },
    'react-native-reanimated': {
      Easing: { out: () => null },
      useSharedValue: (value: number) => ({ get: () => value, set: (next: number) => { value = next; } }),
      useFrameCallback: (step: Frame) => ({ setActive: () => { tick = step; } }),
      useDerivedValue: (get: () => unknown) => ({ get }), withTiming: (value: number) => value,
      withDelay: (_ms: number, last: number) => last, withSequence: (...values: number[]) => values.at(-1),
    },
    '@/player/motion': { useReduceMotion: () => false },
    './waveform': wave,
  };
  for (const platform of ['android', 'ios']) {
    imports['react-native'] = { Platform: { OS: platform }, useWindowDimensions: () => ({ width: 402 }) };
    const exports = {} as typeof import('./tabProgress');
    compile(new URL('./tabProgress.ts', import.meta.url)).runInNewContext({ exports, require: (name: string) => imports[name] });
    for (const recent of [true, false]) {
      const progress = exports.useProgress(0.37, recent);
      if (recent) assert.equal(progress.level.get(), 1);
      const start = progress.phase.get();
      const before = progress.signal.get().track;
      tick({ timeSincePreviousFrame: 1000 / 60 });
      assert.equal(progress.signal.get().track === before, platform === 'android' && !recent);
      tick({ timeSincePreviousFrame: 1000 / 60 });
      assert.notEqual(progress.signal.get().track, before);
      for (let frame = 2; frame < 60; frame++) tick({ timeSincePreviousFrame: 1000 / 60 });
      assert.ok(progress.phase.get() - start > (recent ? 0.65 : 0.45));
      assert.equal(progress.fill.get(), 0.37);
    }
  }
});

test('Android moves pooled rows through the pull and rebound without resizing the title', () => {
  let drag = 0;
  let pull: unknown = { drag: { get: () => drag } };
  const imports: Record<string, unknown> = {
    react: { createContext: () => null, useContext: () => pull },
    'react/jsx-runtime': { jsx: (_type: unknown, props: unknown) => props },
    'react-native': { Platform: { OS: 'android' } },
    'react-native-reanimated': { createAnimatedComponent: () => null, useAnimatedStyle: (read: unknown) => read },
  };
  const exports = {} as {
    usePullTranslation: () => () => { transform: { translateY: number }[] };
    FixedPullTitle: (props: { children: string }) => { value: unknown };
    PullSpace: () => { style: () => { height: number } };
  };
  compile(new URL('./PullWave.tsx', import.meta.url)).runInNewContext({ exports, require: (name: string) => imports[name] ?? {} });
  const shift = exports.usePullTranslation();
  const ordinary = exports.PullSpace().style;
  pull = exports.FixedPullTitle({ children: 'title' }).value;
  const title = exports.PullSpace().style;
  for (drag of [0, 35, 91, 47, 0]) {
    assert.equal(shift().transform[0]?.translateY, drag);
    assert.equal(ordinary().height, drag);
    assert.equal(title().height, 0);
  }
});
