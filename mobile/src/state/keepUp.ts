/**
 * Background updates use the switch stored in `kv` until local history is deleted. iOS defaults to on.
 * Android waits for an explicit yes after sign-in or in Settings (ADR-0029).
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { SAMPLE_MODE } from '@/dev/sampleMode';
import type { GatherState } from '@/fetcher/sink';
import { readKv } from '@/store/kv';
import { installErrorCapture } from '@/tally/errors';

import { gatherInBackground } from './backgroundGather';
import { loadGatherState } from './gatherSink';
import { standingOf } from './standing';
import { openSharedStore } from './storeHandle';
import { stopWakes, type WakeRun } from './wakes';

export const KEEP_UP_KEY = 'keepUp';

export function keepsUp(answer: boolean | null): boolean {
  return answer ?? Platform.OS === 'ios';
}

export function readKeepUp(db: SQLiteDatabase): Promise<boolean | null> {
  return readKv<boolean>(db, KEEP_UP_KEY);
}

/** While the switch is on and a Fan that is not the Demo is signed in. */
export function wakesWanted(answer: boolean | null, gather: Pick<GatherState, 'identity' | 'pausedReason'>): boolean {
  return keepsUp(answer) && standingOf(gather.identity, gather.pausedReason) === 'connected';
}

async function storeWantsWakes(): Promise<boolean> {
  const db = await openSharedStore();
  return wakesWanted(await readKeepUp(db), await loadGatherState({ db, setGather: () => undefined, invalidate: () => undefined }));
}

export const keepUp: WakeRun = async (signal) => {
  // The root layout installs it too, and has not loaded when a wake started the process.
  installErrorCapture();
  if (SAMPLE_MODE) return;
  const wanted = await storeWantsWakes().catch(() => null);
  if (wanted === true) await gatherInBackground(signal);
  // A closed run can find Bandcamp signed the Fan out, with no screen to stop the wakes.
  if (wanted === false) await stopWakes();
};
