/** Only a native build owns a notification queue. Expo Go shares its host's permissions and queue (ADR-0031). */
import { Platform } from 'react-native';

import type { Notice, Permission } from './types';

function load(): typeof import('./local') | null {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return null;
  try {
    const { isRunningInExpoGo, requireOptionalNativeModule }: typeof import('expo') = require('expo');
    if (isRunningInExpoGo() || !requireOptionalNativeModule('ExpoNotificationScheduler')) return null;
    return require('./local');
  } catch {
    // Older builds can lack the notification modules.
    return null;
  }
}

const local = load();

export function installHandler(): void {
  local?.suppressForeground();
}

/** `unavailable` is permanent in this build. `unknown` is a check the system failed to answer and may answer next time. */
export async function permission(ask = false): Promise<Permission> {
  if (!local) return 'unavailable';
  try {
    return await local.authorization(ask);
  } catch (error) {
    // Expo throws this code when the binary lacks the native method.
    return error instanceof Error && 'code' in error && error.code === 'ERR_UNAVAILABLE' ? 'unavailable' : 'unknown';
  }
}

export async function pending(): Promise<readonly string[]> {
  return local ? local.scheduledIds() : [];
}

export async function schedule(id: string, notice: Notice): Promise<void> {
  if (!local || await permission() !== 'granted') throw new Error('Notifications unavailable');
  await local.post(id, notice);
}

export async function cancel(id: string): Promise<void> {
  await local?.remove(id);
}

export async function clearAll(): Promise<void> {
  await local?.removeAll();
}

export function listen(onTap: (id: string) => void): () => void {
  return local?.subscribe(onTap) ?? (() => {});
}
