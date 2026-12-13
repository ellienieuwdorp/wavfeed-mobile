/**
 * The process's one open store and one Bandcamp session, which paces its requests per instance (ADR-0001), for the
 * screens and for a gather with none mounted. An open that fails is forgotten, so the next caller tries again, and one
 * that arrives while the store is being removed waits for the fresh file.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { BandcampSession } from '@/bandcamp/session';
import { removeReminders } from '@/notifications/runtime';
import type { ReplayProgress } from '@/store/projection';
import { deleteStoreFile, emptyStore, openStore } from '@/store/schema';
import { errorReports } from '@/tally/errors';

import { replayAtLaunch } from './gatherSink';

export const bandcampSession = new BandcampSession();

let opened: Promise<SQLiteDatabase> | null = null;
let removal: Promise<unknown> = Promise.resolve();

export function openSharedStore(): Promise<SQLiteDatabase> {
  if (opened !== null) return opened;
  const opening = removal.then(async () => {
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

/** Closes the store if one is open and deletes its file; rejects when the file can be neither deleted nor emptied. */
export function removeSharedStore(): Promise<void> {
  const closing = opened;
  opened = null;
  const removing = removal.then(async () => {
    await removeReminders().catch(() => undefined);
    const db = await closing?.catch(() => null);
    if (db) {
      errorReports.setSink(null);
      await db.closeAsync().catch(() => undefined);
    }
    try {
      await deleteStoreFile();
    } catch {
      // The file would not go (a connection still open): empty every table of a fresh open instead.
      const { db: fresh } = await openStore();
      await emptyStore(fresh);
      await fresh.closeAsync();
    }
  });
  removal = removing.catch(() => undefined);
  return removing;
}
