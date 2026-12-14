/** Continue the native splash over the first screen or the tabs until iOS has drawn its player accessory (ADR-0020). */
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, AppState, Easing, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { coverGone, endLaunch, holdLaunch, launchFinished } from '@/lib/launch';
import { listeners } from '@/lib/listeners';
import { useReduceMotion } from '@/player/motion';
import { useAppState } from '@/state/appState';
import { light, useTokens } from '@/theme/tokens';

import { playerInAccessory } from './MiniPlayer';

holdLaunch();

// The icon path without its tails, punched out of blue. The 96-unit stroke spans 8.57pt
// at launch. Centre the crop on the middle crest so the opening grows about that point.
const WINDOW = require('../../../assets/images/launch-window.png');
const CREST_Y = (448 - 510) / 11.2;
const WINDOW_WIDTH = 120;
const WINDOW_HEIGHT = 65;
const ACCESSORY_FADE_MS = 280;
const WINDOW_FOCUS_TIMEOUT_MS = 450;
const PULLBACK_MS = 135;
const DURATION_MS = 550;
const MIN_SCALE = 0.8;
const PULLBACK = Easing.bezier(0.42, 0, 0.58, 1);
const RELEASE = Easing.inOut((t) => Easing.sin(t));

// Both curves meet at rest. From there the W grows continuously in log space.
function launchScale(ms: number, target: number): number {
  if (ms < PULLBACK_MS) return 1 - (1 - MIN_SCALE) * PULLBACK(ms / PULLBACK_MS);
  const t = (ms - PULLBACK_MS) / (DURATION_MS - PULLBACK_MS);
  return MIN_SCALE * (target / MIN_SCALE) ** RELEASE(t);
}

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
  const hasFan = useAppState().gather.identity !== null;
  const [waitForPlayer] = useState(() => hasFan && playerInAccessory());
  const [gone, setGone] = useState(launchFinished);
  const [displayed, setDisplayed] = useState(false);
  const [laidOut, setLaidOut] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [scale] = useState(() => new Animated.Value(1));
  // The disc inside the crest must clear every corner before removing the cover.
  const target = Math.hypot(width, height + 2 * Math.abs(CREST_Y)) / 8;
  const sized = useSyncExternalStore(subscribe, () => accessorySized);
  const reduce = useReduceMotion();

  // onLoad can precede the native image assignment. Keep the splash until the cutout is in place.
  const ready = displayed && laidOut;
  const waiting = !ready || (waitForPlayer && !sized);
  useEffect(() => {
    if (gone || !waiting) return;
    // A missing image or accessory layout must never trap the app behind the splash.
    const timer = setTimeout(() => setTimedOut(true), 900);
    return () => clearTimeout(timer);
  }, [gone, waiting]);

  useEffect(() => {
    if (gone || (waiting && !timedOut)) return;
    endLaunch();
    const delay = waitForPlayer && !timedOut ? ACCESSORY_FADE_MS : 0;
    if (reduce || !ready) {
      const timer = setTimeout(() => setGone(true), delay);
      return () => clearTimeout(timer);
    }
    // The backing stays closed through the pullback and the first part of the zoom.
    // Let the accessory finish appearing underneath those frames.
    const animation = Animated.timing(scale, {
      toValue: target, delay: Math.max(0, delay - 200), duration: DURATION_MS, useNativeDriver: true,
      easing: (t) => (launchScale(t * DURATION_MS, target) - 1) / (target - 1),
    });
    const start = () => {
      animation.start(({ finished }) => {
        if (finished) setGone(true);
      });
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
        animation.stop();
      };
    }
    start();
    return () => animation.stop();
  }, [gone, ready, reduce, scale, target, timedOut, waitForPlayer, waiting]);

  useEffect(() => {
    if (gone) coverGone();
  }, [gone]);

  if (gone) return children;
  if (timedOut && !ready) return null;
  const extent = Math.ceil(Math.max(width, height) * 0.65);
  // Mount the backing in the page colour so hiding the splash never races a colour change.
  const opening = scale.interpolate({ inputRange: [2, 9], outputRange: [0, width / 2 + 1], extrapolate: 'clamp' });
  return (
    <View
      aria-hidden
      onLayout={() => setLaidOut(true)}
      style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }]}
    >
      <StatusBar style="light" />
      {[-1, 1].map((side) => (
        <Animated.View
          key={side}
          style={{
            position: 'absolute', top: 0, bottom: 0, width: width / 2 + 1, backgroundColor: c.bg,
            left: side < 0 ? 0 : width / 2 - 1, transform: [{ translateX: Animated.multiply(opening, side) }],
          }}
        />
      ))}
      <Animated.View
        style={{
          borderWidth: extent, borderColor: light.accent, justifyContent: 'center', alignItems: 'center',
          // Overlap by one point so pixel rounding cannot open a seam at large scales.
          width: WINDOW_WIDTH + 2 * (extent - 1), height: WINDOW_HEIGHT + 2 * (extent - 1),
          transform: [{ translateY: CREST_Y }, { scale }],
        }}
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
