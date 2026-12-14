/** Keep the native mark until its replacement is ready. A replay or a startup error ends launch itself (ADR-0020). */
import { isRunningInExpoGo } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { useSyncExternalStore } from 'react';

import { listeners } from './listeners';

let finished = false;
let settled = false;
const { subscribe, notify } = listeners();

// Hiding the native splash starts the zoom. Wait for the cover to clear before warming hidden tabs.
export function useLaunchSettled(): boolean {
  return useSyncExternalStore(subscribe, () => settled);
}

export function coverGone(): void {
  if (settled) return;
  settled = true;
  notify();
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
  SplashScreen.hide();
}
