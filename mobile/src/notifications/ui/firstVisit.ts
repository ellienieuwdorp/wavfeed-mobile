/** The launch cover and first-run questions sit above the navigator. Only retire an invitation on a clear Feed (ADR-0031). */
import { useSyncExternalStore } from 'react';

import { listeners } from '@/lib/listeners';

/** The root layout loads this module, so a sync that answers later used the session this launch began with. */
export const launchedAt = Date.now();

const { subscribe, notify } = listeners();
let visibleFan: number | null = null;

export function showFeedFor(fanId: number) {
  visibleFan = fanId;
  notify();
  return () => {
    visibleFan = null;
    notify();
  };
}

export function useVisibleFan() {
  return useSyncExternalStore(subscribe, () => visibleFan);
}
