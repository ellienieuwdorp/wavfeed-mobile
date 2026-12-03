/**
 * One gather for a wake the Fan did not ask for, with or without screens mounted. It asks Bandcamp nothing while the
 * Projection is due a rebuild, the first walk is unfinished, the last turn is recent, or the store holds no turn.
 */
import type { GatherState } from '@/fetcher/sink';
import { readKv } from '@/store/kv';
import { rebuildDue } from '@/store/projection';

import { holdsNoTurn, readDue, runner } from './gather';
import { GATHER_KEY } from './gatherSink';
import { runnerDeps } from './mountedScreens';
import { openSharedStore, replayOnce } from './storeHandle';

/** `failed`: the store would not open or answer. A turn Bandcamp refused still `ran`; the gather state says how it went. */
export type BackgroundGather = 'ran' | 'skipped' | 'failed';

export async function gatherInBackground(): Promise<BackgroundGather> {
  try {
    const db = await openSharedStore();
    if (await rebuildDue(db)) return 'skipped';
    // Before any write: the replay has the main connection to itself, and screens mounting mid-run find it done.
    await replayOnce(db);
    const state = await readKv<Partial<GatherState>>(db, GATHER_KEY);
    if (state?.initialWalkDone !== true || (await holdsNoTurn(db))) return 'skipped';
    if ((await readDue(db, Date.now())) === 'no') return 'skipped';
    await runner('timer', runnerDeps(db));
    return 'ran';
  } catch (error) {
    console.warn('background gather stopped on the store:', error instanceof Error ? error.message : String(error));
    return 'failed';
  }
}
