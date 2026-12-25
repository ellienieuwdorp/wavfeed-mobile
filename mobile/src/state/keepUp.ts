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
/** Saved with every answer since release alerts (ADR-0031). A no without it is older. */
const ALERTS_ERA_KEY = 'keepUpSinceAlerts';

export function keepsUp(answer: boolean | null): boolean {
  return answer ?? Platform.OS === 'ios';
}

export function readKeepUp(db: SQLiteDatabase): Promise<boolean | null> {
  return readKv<boolean>(db, KEEP_UP_KEY);
}

/** An Android no from before release alerts loads as no answer, so the question comes once more. Updates stay off until a yes. */
export async function loadKeepUp(db: SQLiteDatabase): Promise<{ answer: boolean | null; again: boolean }> {
  const held = await readKeepUp(db);
  const again = Platform.OS === 'android' && held === false && (await readKv(db, ALERTS_ERA_KEY)) === null;
  return { answer: again ? null : held, again };
}

/** One statement, so no new answer can be taken for an old one. */
export async function saveKeepUp(db: SQLiteDatabase, on: boolean): Promise<void> {
  await db.runAsync(
    "insert into kv (key, value) values (?, ?), (?, 'true') on conflict (key) do update set value = excluded.value",
    [KEEP_UP_KEY, JSON.stringify(on), ALERTS_ERA_KEY],
  );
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
