/** Continue the native splash over the first screen or the tabs until iOS has drawn its player accessory (ADR-0020). */
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { coverGone, endLaunch, holdLaunch, launchFinished, useLaunchReady } from '@/lib/launch';
import { listeners } from '@/lib/listeners';
import { useReduceMotion } from '@/player/motion';
import { useAppState } from '@/state/appState';
import { light, useTokens } from '@/theme/tokens';

import { launchFrame, launchTarget, launchTiming } from './launchMotion';
import { playerInAccessory } from './MiniPlayer';

holdLaunch();

// The icon path without its tails, punched out of blue. The 96-unit stroke spans 8.57pt
// at launch. Centre the crop on the middle crest so the opening grows about that point.
const WINDOW = require('../../../assets/images/launch-window.png');
const WINDOW_WIDTH = 120;
const WINDOW_HEIGHT = 65;
const WINDOW_FOCUS_TIMEOUT_MS = 450;

const { subscribe, notify } = listeners();
let accessorySized = false;

// UIKit first lays the content out at screen width, then at the accessory's inset width.
export function AccessoryLayout({ children }: { children: ReactNode }) {
  const screen = useWindowDimensions().width;
  return (
    <View
      style={{ flex: 1 }}
      onLayout={(e) => {
        const { width } = e.nativeEvent.layout;
        if (!accessorySized && width > 0 && width < screen) {
          accessorySized = true;
          notify();
        }
      }}
    >
      {children}
    </View>
  );
}

// A native dialog sits above every React view. Mount first-run questions only after the cover is gone.
export function LaunchCover({ children }: { children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const { c } = useTokens();
  const { gather, settingUp } = useAppState();
  const hasFan = gather.identity !== null;
  const [returning] = useState(hasFan);
  const waitForPlayer = returning && !settingUp && playerInAccessory();
  const [gone, setGone] = useState(launchFinished);
  const [displayed, setDisplayed] = useState(false);
  const [laidOut, setLaidOut] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const elapsed = useSharedValue(0);
  const screenReady = useLaunchReady(returning, usePathname());
  const target = launchTarget(width, height);
  const sized = useSyncExternalStore(subscribe, () => accessorySized);
  const reduce = useReduceMotion();

  // onLoad can precede the native image assignment. Keep the splash until the cutout is in place.
  const ready = displayed && laidOut;
  const waiting = !timedOut && (!ready || !screenReady || (waitForPlayer && !sized));
  const frame = useDerivedValue(() => launchFrame(elapsed.get(), target, height, returning));
  const waveform = useAnimatedStyle(() => {
    const { translateY, scaleX, scaleY } = frame.get();
    return { transform: [{ translateY }, { scaleX }, { scaleY }] };
  });
  const backing = useAnimatedStyle(() => ({ opacity: frame.get().backingOpacity }));

  useEffect(() => {
    if (gone || !waiting) return;
    // A missing image or accessory layout must never trap the app behind the splash.
    const timer = setTimeout(() => setTimedOut(true), 900);
    return () => clearTimeout(timer);
  }, [gone, waiting]);

  useEffect(() => {
    if (gone || waiting) return;
    endLaunch();
    const { delay, duration } = launchTiming(returning, waitForPlayer && !timedOut, !reduce && ready);
    if (!duration) {
      const timer = setTimeout(() => setGone(true), delay);
      return () => clearTimeout(timer);
    }
    // A single UI-thread clock keeps the backing fade in step with the crest.
    const start = () => {
      elapsed.set(withDelay(delay, withTiming(duration, { duration, easing: Easing.linear }, (finished) => {
        if (finished) scheduleOnRN(setGone, true);
      })));
    };
    // On Android 12+ the system still owns the splash after hide() lets the activity draw.
    // Wait for the activity to take focus, with a bound for a window that already has it.
    if (Platform.OS === 'android' && Platform.Version >= 31) {
      const focused = () => {
        subscription.remove();
        clearTimeout(timer);
        start();
      };
      const subscription = AppState.addEventListener('focus', focused);
      const timer = setTimeout(focused, WINDOW_FOCUS_TIMEOUT_MS);
      return () => {
        subscription.remove();
        clearTimeout(timer);
        cancelAnimation(elapsed);
      };
    }
    start();
    return () => cancelAnimation(elapsed);
  }, [elapsed, gone, ready, reduce, returning, timedOut, waitForPlayer, waiting]);

  useEffect(() => {
    if (gone) coverGone();
  }, [gone]);

  if (gone) return children;
  if (timedOut && !ready) return null;
  const extent = Math.ceil(Math.max(width, height) * 0.65);
  return (
    <View
      aria-hidden
      onLayout={() => setLaidOut(true)}
      style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }]}
    >
      <StatusBar style="light" />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }, backing]} />
      <Animated.View
        style={[{
          borderWidth: extent, borderColor: light.accent, justifyContent: 'center', alignItems: 'center',
          // Overlap by one point so pixel rounding cannot open a seam at large scales.
          width: WINDOW_WIDTH + 2 * (extent - 1), height: WINDOW_HEIGHT + 2 * (extent - 1),
        }, waveform]}
      >
        <Image source={WINDOW} priority="high" allowDownscaling={false} style={{ width: WINDOW_WIDTH, height: WINDOW_HEIGHT }} onDisplay={() => setDisplayed(true)} />
      </Animated.View>
      {/* Expo Go can show the first commit before the cutout decodes. Draw the
          splash mark directly so the rectangular image bounds are never visible. */}
      {!displayed ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: light.accent, justifyContent: 'center', alignItems: 'center' }]}>
          <Svg width={100} height={46} viewBox="-48 252 1120 516">
            <Path d="M0 300C176 300 160 720 288 720C408 720 408 448 512 448C616 448 616 720 736 720C864 720 848 300 1024 300"
              fill="none" stroke={c.bg} strokeWidth={96} strokeLinecap="round" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}
