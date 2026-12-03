/**
 * Android's wakes: WorkManager starts the JavaScript with no activity, on a network and fifteen minutes or more after
 * the last one, and stops it after ten.
 */
import { BackgroundTaskResult, registerTaskAsync, unregisterTaskAsync } from 'expo-background-task';
import { defineTask } from 'expo-task-manager';

import { MINUTE_MS } from '@/lib/time';

import type { WakeRun } from './wakes';

const TASK = 'wavfeed-wake';
const WAKE_MS = 9 * MINUTE_MS;

export function onWake(run: WakeRun): void {
  defineTask(TASK, async () => {
    const time = new AbortController();
    const timer = setTimeout(() => time.abort(), WAKE_MS);
    try {
      await run(time.signal);
    } finally {
      clearTimeout(timer);
    }
    return BackgroundTaskResult.Success;
  });
}

export async function startWakes(): Promise<void> {
  await registerTaskAsync(TASK, { minimumInterval: 15 });
}

export async function stopWakes(): Promise<void> {
  await unregisterTaskAsync(TASK);
}

export async function wakesAllowed(): Promise<boolean> {
  return true;
}
