/** Exercise the header in the sample without touching the store or Bandcamp (ADR-0030). */
import { useSyncExternalStore } from 'react';

import type { GatherState } from '@/fetcher/sink';
import { listeners } from '@/lib/listeners';

const changes = listeners();
const stages = ['idle', 'probing', 'walking', 'lists', 'dating', 'sweeping'] as const;
let preview: { phase: GatherState['phase']; finishedAt: number | null } | null = null;

export const sampleRunning = () => preview?.finishedAt === null;
export const useSampleRefresh = () => useSyncExternalStore(changes.subscribe, () => preview);

export async function playSampleRefresh() {
  for (const phase of stages) {
    preview = { phase, finishedAt: null };
    changes.notify();
    await new Promise((resolve) => setTimeout(resolve, phase === 'idle' ? 350 : 770));
  }
  preview = { phase: 'idle', finishedAt: Date.now() };
  changes.notify();
}
