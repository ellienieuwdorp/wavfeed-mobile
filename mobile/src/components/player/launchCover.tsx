/** Continue the native splash over the first screen or the tabs until iOS has drawn its player accessory (ADR-0020). */
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, AppState, Easing, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { endLaunch, holdLaunch, launchFinished } from '@/lib/launch';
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
const TURN = Easing.bezier(0.42, 0, 0.58, 1);
const RELEASE = Easing.bezier(0.38, 0, 0.13, 1);
const DURATION = 650;

// Keep the rebound inside the logo. Once the page shows, the blue only moves outwards.
// Each reversal has zero velocity. Ease the final zoom in log space across screen sizes.
function launchScale(ms: number, target: number): number {
  if (ms < 135) return 1 - 0.2 * TURN(ms / 135);
  if (ms < 250) return 0.8 + 0.43 * TURN((ms - 135) / 115);
  if (ms < 320) return 1.23 - 0.13 * TURN((ms - 250) / 70);
  return 1.1 * (target / 1.1) ** RELEASE((ms - 320) / (DURATION - 320));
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
    // Send one continuous curve to the native driver, including the pullback.
    const animation = Animated.timing(scale, {
      toValue: target, delay, duration: DURATION, useNativeDriver: true,
      easing: (t) => (launchScale(t * DURATION, target) - 1) / (target - 1),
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
        <Image source={WINDOW} allowDownscaling={false} style={{ width: WINDOW_WIDTH, height: WINDOW_HEIGHT }} onDisplay={() => setDisplayed(true)} />
      </Animated.View>
    </View>
  );
}
