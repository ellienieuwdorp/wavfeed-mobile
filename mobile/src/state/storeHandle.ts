/**
 * The process's one open store and one Bandcamp session, which paces its requests per instance (ADR-0001), for the
 * screens and for a gather with none mounted. An open that fails is forgotten, so the next caller tries again, and one
 * that arrives while the store is being removed waits for the fresh file, or for the same handle if it was kept.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { BandcampSession } from '@/bandcamp/session';
import { serial } from '@/notifications/preferences';
import { removeReminders } from '@/notifications/runtime';
import type { ReplayProgress } from '@/store/projection';
import { deleteStoreFile, emptyStore, openStore } from '@/store/schema';
import { errorReports } from '@/tally/errors';

import { replayAtLaunch } from './gatherSink';

export const bandcampSession = new BandcampSession();

let opened: Promise<SQLiteDatabase> | null = null;
/** Settles with the handle a refused removal kept open. */
let removal: Promise<SQLiteDatabase | null> = Promise.resolve(null);

export function openSharedStore(): Promise<SQLiteDatabase> {
  if (opened !== null) return opened;
  const opening = removal.then(async (kept) => {
    if (kept) return kept;
    const { db } = await openStore();
    errorReports.setSink(db);
    return db;
  });
  opened = opening;
  opening.catch(() => {
    if (opened === opening) opened = null;
  });
  return opening;
}

const replays = new WeakMap<SQLiteDatabase, Promise<unknown>>();
const watching = new Set<ReplayProgress>();

/** The launch replay, run once per opened store; a caller that finds it running hears the rest of its progress. */
export async function replayOnce(db: SQLiteDatabase, onProgress: ReplayProgress = () => undefined): Promise<void> {
  watching.add(onProgress);
  let replay = replays.get(db);
  if (replay === undefined) {
    replay = replayAtLaunch({ db, setGather: () => undefined, invalidate: () => undefined }, (done, total) => {
      for (const hear of watching) hear(done, total);
    });
    replays.set(db, replay);
  }
  await replay;
  watching.delete(onProgress);
}

async function deleteOrEmpty(): Promise<void> {
  try {
    await deleteStoreFile();
  } catch {
    // The file would not go (a connection still open): empty every table of a fresh open instead.
    const { db: fresh } = await openStore();
    await emptyStore(fresh);
    await fresh.closeAsync();
  }
}

/**
 * Clears the phone's reminders, then closes the store if one is open and deletes its file. A failed clear rejects with
 * the store still open and in use, since its ledger is what a later pass retries from (ADR-0031). `leave` runs once the
 * clear has succeeded, before the store closes. After it, a rejection means the file could be neither deleted nor emptied.
 */
export function removeSharedStore(leave: () => void = () => undefined): Promise<void> {
  const closing = opened;
  opened = null;
  let kept: SQLiteDatabase | null = null;
  const removing = removal.then(async (left) => {
    const db = await closing?.catch(() => null) ?? left;
    // Reconciliation queued meanwhile finds the store closed or empty, so it cannot schedule for the deleted history.
    await serial(async () => {
      kept = db;
      await removeReminders(db);
      kept = null;
      leave();
      if (db) {
        errorReports.setSink(null);
        await db.closeAsync().catch(() => undefined);
      }
      await deleteOrEmpty();
    });
  });
  removal = removing.then(() => null, () => kept);
  return removing;
}
