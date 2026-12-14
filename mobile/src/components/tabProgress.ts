/** The separator follows the gather across tab switches, including a tab first mounted mid-gather. */
import { createContext, useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import {
  Easing, useDerivedValue, useFrameCallback, useSharedValue, withDelay, withSequence, withTiming, type FrameInfo,
} from 'react-native-reanimated';

import { useReduceMotion } from '@/player/motion';

import { waveform } from './waveform';

const android = Platform.OS === 'android';
export const RELEASE_PHASE = 0.1;

export function useProgress(fraction: number | null, recent: boolean) {
  const { width } = useWindowDimensions();
  const reduce = useReduceMotion();
  const fill = useSharedValue(fraction ?? 0);
  const visible = useSharedValue(fraction === null ? 0 : 1);
  const emphasis = useSharedValue(0);
  useEffect(() => {
    emphasis.set(reduce ? 0 : withTiming(recent ? 1 : 0, { duration: 280 }));
  }, [emphasis, recent, reduce]);
  const phase = useSharedValue(0);
  const tick = useSharedValue(0);
  const accum = useSharedValue(0);
  const level = useSharedValue(0);
  // Keep the crest moving on the UI thread even while the next batch is being processed.
  // Limit Android bitmap uploads during ambient sync. Pulls and recent checks stay at display cadence.
  const advance = useCallback(({ timeSincePreviousFrame }: FrameInfo) => {
    'worklet';
    const dt = Math.min(timeSincePreviousFrame ?? 0, 50);
    const speed = 0.515 + 0.21 * emphasis.get();
    const next = (phase.get() + dt * speed / 1000) % 1;
    phase.set(next);
    if (!android) return;
    const elapsed = accum.get() + dt;
    if (elapsed >= 32 || emphasis.get() > 0) {
      accum.set(0);
      tick.set(next);
    } else {
      accum.set(elapsed);
    }
  }, [accum, emphasis, phase, tick]);
  const clock = useFrameCallback(advance, false);
  const band = !reduce && fraction !== null && fraction < 1 ? Math.floor(fraction * 40) : null;
  const moving = band !== null;
  useEffect(() => {
    if (!moving) return;
    phase.set(RELEASE_PHASE);
    tick.set(RELEASE_PHASE);
    accum.set(0);
    clock.setActive(true);
    return () => clock.setActive(false);
  }, [accum, clock, moving, phase, tick]);

  // The head check holds history's fraction still. Keep its pulse moving for
  // the entire check, then soften the narrow wave without slowing the clock.
  useEffect(() => {
    if (band === null) {
      level.set(reduce ? 0 : withTiming(0, { duration: 230 }));
      return;
    }
    if (recent) {
      level.set(withTiming(1, { duration: 220 }));
      return;
    }
    level.set(withSequence(
      withTiming(1, { duration: 220 }),
      withDelay(850, withTiming(0.6, { duration: 1900 })),
    ));
  }, [band, level, recent, reduce]);
  const previous = useRef(fraction);
  useEffect(() => {
    const starting = previous.current === null || (previous.current === 1 && fraction !== 1);
    previous.current = fraction;
    if (fraction === null) {
      visible.set(reduce ? 0 : withTiming(0, { duration: 200 }));
      return;
    }
    if (starting) fill.set(0);
    visible.set(reduce ? 1 : withTiming(1, { duration: 150 }));
    const done = fraction === 1;
    fill.set(reduce ? fraction : withTiming(fraction, { duration: done ? 280 : 550, easing: Easing.out(Easing.quad) }));
  }, [fill, fraction, reduce, visible]);
  // Native tabs can appear before their focus event. Compute the sync path once
  // so every mounted header already has the same frame when it comes on screen.
  const ambient = android ? tick : phase;
  const signal = useDerivedValue(() => {
    const active = !reduce && visible.get() > 0;
    return waveform(width, 0, 0.5, 0, 0, fill.get(), ambient.get(), active ? level.get() : 0, active ? emphasis.get() : 0);
  });
  // The pull gesture only needs the handles. A progress tick must not
  // re-render every mounted list through its app bar.
  return useMemo(() => ({ fill, visible, phase, level, emphasis, signal }),
    [fill, visible, phase, level, emphasis, signal]);
}

export const Progress = createContext<ReturnType<typeof useProgress> | null>(null);
