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
    for (const stroke of strokes) assert.equal(stroke().d, path());
  }
  assert.deepEqual(surfaces(), [20, 20]);
  distance = 50;
  assert.deepEqual(surfaces(), [437, 20]);
  for (const stroke of strokes.slice(0, 2)) assert.notEqual(stroke().d, path());
  for (const stroke of strokes.slice(2)) assert.equal(stroke().d, path());
  distance = 0;
  assert.deepEqual(surfaces(), [20, 20]);
});
