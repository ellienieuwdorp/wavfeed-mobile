/**
 * One gather for a wake the Fan did not ask for, with or without screens mounted. It asks Bandcamp nothing while the
 * Projection is due a rebuild, no turn is due, or the store holds no turn. Its Tallies go
 * to the outbox, which the app sends when it is next open (ADR-0021).
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { GatherState } from '@/fetcher/sink';
import { digestWindow } from '@/notifications/calendar';
import { readPreferences } from '@/notifications/preferences';
import { reconcile } from '@/notifications/runtime';
import { readKv } from '@/store/kv';
import { rebuildDue } from '@/store/projection';
import type { Tally } from '@/tally/catalogue';
import { enqueueTally } from '@/tally/outbox';

import { BUDGET_MS, holdsNoTurn, readDue, runner } from './gather';
import { GATHER_KEY } from './gatherSink';
import { runnerDeps } from './mountedScreens';
import { openSharedStore, replayOnce } from './storeHandle';

/** `failed`: the store would not open or answer. A turn Bandcamp refused still `ran`; the gather state says how it went. */
export type BackgroundGather = 'ran' | 'skipped' | 'failed';

/** The whole run's ceiling, a request on the wire included, inside the 30 s iOS gives. */
const RUN_MS = 25_000;

/** `signal` aborts when the operating system takes the time back: the turn keeps its cursor and this resolves. */
export async function gatherInBackground(signal?: AbortSignal): Promise<BackgroundGather> {
  const cut = new AbortController();
  const network = new AbortController();
  const stop = (): void => {
    network.abort();
    cut.abort();
  };
  // Include opening the store and an in-flight request in the network budget. Keep time for the OS queue.
  const networkEnd = Date.now() + BUDGET_MS.background;
  let networkTimer: ReturnType<typeof setTimeout> | undefined;
  const stopped = new Promise<null>((resolve) => {
    cut.signal.addEventListener('abort', () => resolve(null));
  });
  const timer = setTimeout(stop, RUN_MS);
  signal?.addEventListener('abort', stop);
  if (signal?.aborted === true) stop();
  try {
    const db = await Promise.race([stopped, storeWithTurnDue()]);
    if (db === null) return 'skipped';
    const prefs = await readPreferences(db);
    const window = digestWindow(prefs, new Date());
    const reserve = RUN_MS - BUDGET_MS.background;
    const until = window ? Math.min(networkEnd, window.at - reserve) : networkEnd;
    const remaining = until - Date.now();
    if (remaining <= 0 || cut.signal.aborted) {
      await reconcile(db, cut.signal);
      return 'skipped';
    }
    networkTimer = setTimeout(() => network.abort(), remaining);
    const tallies: Tally[] = [];
    await runner('background', {
      ...runnerDeps(db),
      track: (tally) => tallies.push(tally),
      networkSignal: network.signal,
      digestPriority: window?.priority,
    }, cut.signal);
    const walkDone = (await readKv<GatherState>(db, GATHER_KEY))?.initialWalkDone === true;
    for (const tally of tallies) await enqueueTally(db, tally, { t: Date.now(), signedIn: true, walkDone });
    return tallies.length === 0 ? 'skipped' : 'ran';
  } catch (error) {
    console.warn('background gather stopped on the store:', error instanceof Error ? error.message : String(error));
    return 'failed';
  } finally {
    clearTimeout(networkTimer);
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

async function storeWithTurnDue(): Promise<SQLiteDatabase | null> {
  const db = await openSharedStore();
  if (await rebuildDue(db)) return null;
  // Before any write: the replay has the main connection to itself, and screens mounting mid-run find it done.
  await replayOnce(db);
  const state = await readKv<Partial<GatherState>>(db, GATHER_KEY);
  if (!state?.identity || state.pausedReason != null || (await holdsNoTurn(db))) return null;
  return (await readDue(db, Date.now(), 'background')) === 'no' ? null : db;
}
