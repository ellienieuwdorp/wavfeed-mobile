/** Exercise the header in the sample without touching the store or Bandcamp (ADR-0030). */
import { useSyncExternalStore } from 'react';

import type { GatherState } from '@/fetcher/sink';
import { listeners } from '@/lib/listeners';

const changes = listeners();
const stages = ['idle', 'probing', 'walking', 'lists', 'dating', 'sweeping'] as const;
let preview: { phase: GatherState['phase']; finishedAt: number | null; recent?: 'feed' | 'dates' } | null = null;

export const sampleCheckingRecent = () => preview?.recent !== undefined;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export const useSampleRefresh = () => useSyncExternalStore(changes.subscribe, () => preview);

export async function playSampleRefresh() {
  if (preview?.finishedAt === null) {
    if (sampleCheckingRecent()) return;
    const held = preview;
    for (const recent of ['feed', 'dates'] as const) {
      preview = { ...held, recent };
      changes.notify();
      await wait(1100);
    }
    preview = held;
    changes.notify();
    return;
  }
  for (const phase of stages) {
    preview = { phase, finishedAt: null };
    changes.notify();
    await wait(phase === 'idle' ? 350 : 950);
    while (sampleCheckingRecent()) await wait(100);
  }
  preview = { phase: 'idle', finishedAt: Date.now() };
  changes.notify();
}
