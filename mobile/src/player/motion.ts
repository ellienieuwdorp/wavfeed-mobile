/**
 * The app's shared motion (DESIGN-UI sections 10 and 11): the system's reduce motion setting as a live value,
 * for every moving mark, the press every playable surface answers with, and the Filters sheet's pressed tone, each a
 * progress from 0 at rest to 1 held on the UI thread.
 */
import { createContext, useCallback } from 'react';
import { AccessibilityInfo, Animated, Easing as NativeEasing, useAnimatedValue } from 'react-native';
import { Easing, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { liveSetting, useLiveSetting } from '@/lib/a11y';

const REDUCE_MOTION = liveSetting(
  () => AccessibilityInfo.isReduceMotionEnabled(),
  (set) => AccessibilityInfo.addEventListener('reduceMotionChanged', set),
);

/**
 * The app's one reduce motion reading (VIS-14): every moving mark, the art's press included, asks here. Until the
 * native read answers it is Reanimated's reading at launch, a synchronous global, so the first frame is already right.
 */
export function useReduceMotion(): boolean {
  return useLiveSetting(REDUCE_MOTION, useReducedMotion());
}

/** A pressed artwork's scale and the black it dims under, at full progress (DESIGN-UI section 11, the art plays). */
export const PRESS_SCALE = 0.96;
export const PRESS_SHADE = 0.18;

// Eased in with no overshoot so the press lands at once; sprung back underdamped (damping ratio about 0.65) for the
// small settle past rest that reads as a release.
// The native driver attaches the press graph when it first runs. Scrolling past a row
// no longer installs and removes three worklets for a press that never happens.
const PRESS_IN = { toValue: 1, duration: 90, easing: NativeEasing.out((t) => NativeEasing.quad(t)), useNativeDriver: true };
const PRESS_OUT = { toValue: 0, mass: 0.6, stiffness: 320, damping: 18, useNativeDriver: true };

export function usePressMotionFor(reduce: boolean) {
  const progress = useAnimatedValue(0);
  const onPressIn = useCallback(() => {
    if (reduce) progress.setValue(1);
    else Animated.timing(progress, PRESS_IN).start();
  }, [progress, reduce]);
  const onPressOut = useCallback(() => {
    if (reduce) progress.setValue(0);
    else Animated.spring(progress, PRESS_OUT).start();
  }, [progress, reduce]);
  return { progress, onPressIn, onPressOut };
}

export function usePressMotion() {
  return usePressMotionFor(useReduceMotion());
}

/** A row's or card's body press progress, which PlayArt adds to its own so a body press moves the art (DESIGN-UI section 11). */
export const BodyPress = createContext<Animated.Value | null>(null);

// Shown at once on finger down, as a grouped list's cell is, and faded from finger up.
const TONE_OUT = { duration: 220, easing: Easing.out(Easing.quad) };

export type PressTone = { tone: SharedValue<number>; onPressIn: () => void; release: () => void };

/**
 * The Filters sheet's pressed grey or dim (the author's request of 2026-10-15). Call `release` from
 * `onPress` as well as `onPressOut`: Pressable holds a short tap's press out for 130 ms on a timer, which waits behind
 * the render of the list the tap changes, while `onPress` runs as the finger lifts.
 */
export function usePressTone(): PressTone {
  const tone = useSharedValue(0);
  const onPressIn = useCallback(() => tone.set(1), [tone]);
  const release = useCallback(() => tone.set(withTiming(0, TONE_OUT)), [tone]);
  return { tone, onPressIn, release };
}
