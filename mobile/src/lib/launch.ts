/** Keep the native mark until its replacement is ready. A replay or a startup error ends launch itself (ADR-0020). */
import { isRunningInExpoGo } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { useSyncExternalStore } from 'react';

import { listeners } from './listeners';

let finished = false;
let settled = false;

const { subscribe, notify } = listeners();
let laidOut = false;
let displayed = false;
let feedReady = false;

export function welcomeLaidOut(): void {
  if (laidOut) return;
  laidOut = true;
  notify();
}

export function welcomeMarkDisplayed(): void {
  if (displayed) return;
  displayed = true;
  notify();
}

/** Holds while the Feed that read stays mounted: its tabs can close and open again (ADR-0031). */
export function feedRead(): () => void {
  const set = (ready: boolean) => {
    feedReady = ready;
    notify();
  };
  set(true);
  return () => set(false);
}

/** Native tabs mount together. The others start their own reads once Feed has its answer and the cover is gone. */
export function useTabsWarm(): boolean {
  return useSyncExternalStore(subscribe, () => settled && feedReady);
}

export function useLaunchFinished(): boolean {
  return useSyncExternalStore(subscribe, launchFinished);
}

// A notification or deep link can open another screen without ever mounting Feed.
export function useLaunchReady(returning: boolean, pathname: string): boolean {
  return useSyncExternalStore(subscribe, () => {
    if (finished) return true;
    return returning ? pathname !== '/' || feedReady : laidOut && displayed;
  });
}

export function holdLaunch(): void {
  if (!isRunningInExpoGo()) SplashScreen.setOptions({ duration: 0, fade: false });
  void SplashScreen.preventAutoHideAsync().catch(() => undefined);
}

export function launchFinished(): boolean {
  return finished;
}

// Hiding the native splash starts the wave. Background tabs can warm once the cover unmounts.
export function useLaunchSettled(): boolean {
  return useSyncExternalStore(subscribe, () => settled);
}

export function coverGone(): void {
  if (settled) return;
  settled = true;
  notify();
}

export function endLaunch(): void {
  finished = true;
  notify();
  SplashScreen.hide();
}
