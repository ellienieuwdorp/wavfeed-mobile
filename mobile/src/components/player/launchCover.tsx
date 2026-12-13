/** Continue the native splash over the first screen or the tabs until iOS has drawn its player accessory (ADR-0020). */
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, AppState, Easing, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { endLaunch, holdLaunch, launchFinished } from '@/lib/launch';
import { listeners } from '@/lib/listeners';
import { useReduceMotion } from '@/player/motion';
import { useAppState } from '@/state/appState';
import { light } from '@/theme/palette';

import { playerInAccessory } from './MiniPlayer';

holdLaunch();

const MARK = require('../../../assets/images/splash-icon.png');
const WIDTH = 100;
const ACCESSORY_FADE_MS = 280;
const WINDOW_FOCUS_TIMEOUT_MS = 450;
const ZOOM = 12;
const ease = Easing.bezier(0.35, 0, 0.44, 1);

// Ease the distance travelled in zoom stops so the mark grows smoothly even at the largest scales.
function zoom(t: number): number {
  return (ZOOM ** ease(t) - 1) / (ZOOM - 1);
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
  const hasFan = useAppState().gather.identity !== null;
  const [waitForPlayer] = useState(() => hasFan && playerInAccessory());
  const [gone, setGone] = useState(launchFinished);
  const [loaded, setLoaded] = useState(false);
  const [laidOut, setLaidOut] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const sized = useSyncExternalStore(subscribe, () => accessorySized);
  const reduce = useReduceMotion();

  const ready = loaded && laidOut;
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
    const animation = Animated.timing(progress, {
      toValue: 1,
      delay,
      duration: 620,
      easing: zoom,
      useNativeDriver: true,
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
  }, [gone, progress, ready, reduce, timedOut, waitForPlayer, waiting]);

  if (gone) return children;
  // The crest is at y=448 in the mark's 1120-wide crop centred at y=510. Keep it still as the shoulders exit.
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [1, ZOOM] });
  const translateY = Animated.multiply(progress, (ZOOM - 1) * WIDTH * 62 / 1120);
  const opacity = progress.interpolate({ inputRange: [0, 0.16, 0.65, 1], outputRange: [1, 0.94, 0.22, 0] });
  return (
    <Animated.View
      aria-hidden
      needsOffscreenAlphaCompositing
      onLayout={() => setLaidOut(true)}
      style={[StyleSheet.absoluteFill, { backgroundColor: light.accent, justifyContent: 'center', alignItems: 'center', opacity }]}
    >
      <StatusBar style="light" />
      <Animated.View style={{ transform: [{ translateY }, { scale }] }}>
        <Image source={MARK} style={{ width: WIDTH, height: 46 }} onLoad={() => setLoaded(true)} />
      </Animated.View>
    </Animated.View>
  );
}
