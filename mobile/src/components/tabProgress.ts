/** The separator follows the gather across tab switches, including a tab first mounted mid-gather. */
import { createContext, useCallback, useEffect, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import {
  Easing, useDerivedValue, useFrameCallback, useSharedValue, withDelay, withSequence, withTiming, type FrameInfo,
} from 'react-native-reanimated';

import { useReduceMotion } from '@/player/motion';

import { waveform } from './waveform';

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
  const level = useSharedValue(0);
  // Keep the crest moving on the UI thread even while the next batch is being processed.
  // Speed changes in place so a new estimate never restarts a pass mid-stroke.
  const advance = useCallback(({ timeSincePreviousFrame }: FrameInfo) => {
    'worklet';
    const dt = Math.min(timeSincePreviousFrame ?? 0, 50);
    const speed = 0.055 + (0.46 + 0.21 * emphasis.get()) * level.get();
    phase.set((phase.get() + dt * speed / 1000) % 1);
  }, [emphasis, level, phase]);
  const clock = useFrameCallback(advance, false);
  const band = !reduce && fraction !== null && fraction < 1 ? Math.floor(fraction * 40) : null;
  const moving = band !== null;
  useEffect(() => {
    if (!moving) return;
    phase.set(RELEASE_PHASE);
    clock.setActive(true);
    return () => clock.setActive(false);
  }, [clock, moving, phase]);

  const wasRecent = useRef(false);
  // Small history updates share a band. Let long waits settle into a lower, slower wave.
  useEffect(() => {
    const resuming = wasRecent.current && !recent;
    wasRecent.current = recent;
    if (band === null) {
      level.set(reduce ? 0 : withTiming(0, { duration: 230 }));
      return;
    }
    if (resuming) return;
    level.set(withSequence(
      withTiming(1, { duration: 220 }),
      withDelay(recent ? 1800 : 850, withTiming(0.38, { duration: 1900 })),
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
  const signal = useDerivedValue(() => {
    const active = !reduce && visible.get() > 0;
    return waveform(width, 0, 0.5, 0, 0, fill.get(), phase.get(), active ? level.get() : 0, active ? emphasis.get() : 0);
  });
  return { fill, visible, phase, level, emphasis, signal };
}

export const Progress = createContext<ReturnType<typeof useProgress> | null>(null);
