/// <reference types="node" />
/** Native tabs can appear before React delivers focus, and a released wave turns into the progress line. Exercise the strokes across both. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hooks, load, native } from '../../test/compile';
import * as wave from './waveform';

type Timing = { duration: number; easing: (t: number) => number };
type Frame = (frame: { timeSincePreviousFrame: number }) => void;
type Pull = { bounces: boolean } & Record<'handoff' | 'drag', { set: (next: number) => void }>;
type PullWave = {
  Separator: (props: unknown) => void; usePullWave: (refresh: object) => Pull; usePullTranslation: () => () => { transform: { translateY: number }[] };
  FixedPullTitle: (props: { children: string }) => { value: unknown }; PullSpace: () => { style: () => { height: number } };
};
const cell = <T>(value: T) => ({ get: () => value, set: (next: T) => { value = next; } });

/** A module on an iPhone 17 with no safe area. Timers run at once and an animated value takes its first target. */
function rig<T>(file: string, OS: string, context?: () => unknown) {
  const own = hooks();
  const seen = {
    styles: [] as (() => { height?: number })[], strokes: [] as (() => { d: string })[], scroll: {} as Record<string, ((event: object) => void) | undefined>,
    react: () => undefined as void, tick: (() => assert.fail('inactive clock')) as Frame, timing: {} as Timing, focused: true,
  };
  const imports: Record<string, unknown> = {
    react: { ...own, useMemo: (make: () => unknown) => make(), useCallback: (f: unknown) => f, createContext: native, useContext: context },
    'react/jsx-runtime': { jsx: (_type: unknown, props: unknown) => props, jsxs: () => null }, 'react-native': { Platform: { OS }, useWindowDimensions: () => ({ width: 402, height: 874 }) },
    'react-native-reanimated': {
      __esModule: true, default: native, createAnimatedComponent: native, useDerivedValue: (get: () => string) => ({ get }),
      useAnimatedProps: (props: () => { d: string }) => seen.strokes.push(props),
      useAnimatedStyle: (style: () => { height?: number }) => { seen.styles.push(style); return style; },
      useSharedValue: (value: unknown) => own.useState(() => cell(value))[0],
      useAnimatedReaction: (read: () => boolean, react: (now: boolean, before: boolean) => void) => { seen.react = () => react(read(), false); },
      useAnimatedScrollHandler: (handlers: typeof seen.scroll) => { seen.scroll = handlers; },
      useFrameCallback: (step: Frame) => ({ setActive: () => { seen.tick = step; } }),
      Easing: { out: () => null, quad: (t: number) => t * t, inOut: (f: Timing['easing']) => (t: number) => t < 0.5 ? f(t * 2) / 2 : 1 - f(2 - t * 2) / 2 },
      withTiming: (to: number, config: Timing) => { seen.timing = config; return to; },
      withSpring: (to: number) => to, withSequence: (first: number) => first, withDelay: (_ms: number, next: number) => next,
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0 }) }, 'react-native-worklets': { scheduleOnRN: (run: (value: unknown) => void, value: unknown) => run(value) },
    'expo-router': { useIsFocused: () => seen.focused }, '@/player/motion': { useReduceMotion: () => false },
    './tabProgress': { RELEASE_PHASE: 0.1 }, './waveform': wave,
  };
  return { ...load<T>(new URL(file, import.meta.url), (id) => imports[id] ?? native, { setTimeout: (run: () => void) => run(), clearTimeout: native }), own, seen };
}

test('a tab waiting for focus follows the same live waveform as the focused tab', () => {
  let phase = 0;
  const path = () => wave.waveform(402, 0, 0.5, 0, 0, 0.4, phase, 1, 0);
  const progress = { visible: cell(1), fill: cell(0.4), phase: { get: () => phase }, level: cell(1), emphasis: cell(0), signal: { get: path } };
  const { Separator, seen, seen: { styles, strokes } } = rig<PullWave>('./PullWave.tsx', 'ios', () => progress);
  const surfaces = () => styles.map((style) => style().height).filter((height) => height !== undefined);
  const pull = { drag: cell(0), finger: cell(0), armed: cell(0), handoff: cell(0), reduce: false };
  let distance = 0;
  Separator({ pull: { ...pull, drag: { get: () => distance } } });
  seen.focused = false;
  Separator({ pull });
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
  for (const platform of ['android', 'ios']) {
    for (const recent of [true, false]) {
      const { useProgress: progressing, seen } = rig<typeof import('./tabProgress')>('./tabProgress.ts', platform);
      const progress = progressing(0.37, recent);
      if (recent) assert.equal(progress.level.get(), 1);
      const start = progress.phase.get();
      const before = progress.signal.get().track;
      seen.tick({ timeSincePreviousFrame: 1000 / 60 });
      assert.equal(progress.signal.get().track === before, platform === 'android' && !recent);
      seen.tick({ timeSincePreviousFrame: 1000 / 60 });
      assert.notEqual(progress.signal.get().track, before);
      for (let frame = 2; frame < 60; frame++) seen.tick({ timeSincePreviousFrame: 1000 / 60 });
      assert.ok(progress.phase.get() - start > (recent ? 0.65 : 0.45));
      assert.equal(progress.fill.get(), 0.37);
    }
  }
});

test('Android moves pooled rows through the pull and rebound without resizing the title', () => {
  let drag = 0;
  let pull: unknown = { drag: { get: () => drag } };
  const { usePullTranslation, PullSpace, FixedPullTitle } = rig<PullWave>('./PullWave.tsx', 'android', () => pull);
  const shift = usePullTranslation();
  const ordinary = PullSpace().style;
  pull = FixedPullTitle({ children: 'title' }).value;
  const title = PullSpace().style;
  for (drag of [0, 35, 91, 47, 0]) {
    assert.equal(shift().transform[0]?.translateY, drag);
    assert.equal(ordinary().height, drag);
    assert.equal(title().height, 0);
  }
});

test('a released wave keeps its shape and its bounce until the rows are home', () => {
  // A finished gather fades out and leaves its full line in `fill`.
  const progress = { visible: cell(0), fill: cell(1), phase: cell(0.1), level: cell(0), emphasis: cell(0) };
  const { usePullWave: pulled, Separator, own, seen } = rig<PullWave>('./PullWave.tsx', 'ios', () => progress);
  const refresh = { enabled: true, onRefresh: () => { refresh.enabled = false; } };
  const render = () => { own.restart(); return pulled(refresh); };
  const scroll = (name: string, y: number) => seen.scroll[name]?.({ contentOffset: { y } });
  const pull = render();
  Separator({ pull });
  const line = () => seen.strokes[0]?.().d ?? '';
  const reach = () => Math.max(0, ...Array.from(line().matchAll(/Q\S+ \S+ ([\d.]+) ([-\d.]+)/g), ([, x, y]) => Math.abs(Number(y) - wave.BASE) > 0.8 ? Number(x) : 0));
  for (const [name, y] of [['onBeginDrag', 0], ['onEndDrag', -62]] as const) scroll(name, y);
  scroll('onMomentumEnd', -6);
  assert.equal(render().bounces, true, 'caught on the way');
  pull.drag.set(1);
  const waiting = line();
  assert.ok(reach() > 201);
  progress.fill.set(0);
  progress.visible.set(0.01);
  assert.equal(line(), waiting, 'the next gather replaces the finished line');
  progress.level.set(1);
  seen.react();
  // UIKit brings 62 points under half a point in about half a second.
  pull.handoff.set(1 - seen.timing.easing(Math.min(1, 500 / seen.timing.duration)));
  assert.ok(reach() > 160, 'still closing on the progress line');
  scroll('onMomentumEnd', 0);
  assert.equal(render().bounces, false);
});
