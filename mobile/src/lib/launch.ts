/** Keep the native mark until its replacement is ready. A replay or a startup error ends launch itself (ADR-0020). */
import { isRunningInExpoGo } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { useSyncExternalStore } from 'react';

import { listeners } from './listeners';

let finished = false;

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

export function feedRead(): void {
  if (finished || feedReady) return;
  feedReady = true;
  notify();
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

export function endLaunch(): void {
  finished = true;
  notify();
  SplashScreen.hide();
}
