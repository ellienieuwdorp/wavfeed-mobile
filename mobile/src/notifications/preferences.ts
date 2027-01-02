/** Per-Fan choices survive a Projection rebuild. Each subscription starts at the press that enabled it (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { complete, type GatherState } from '@/fetcher/sink';
import { listeners } from '@/lib/listeners';
import { standingOf } from '@/state/standing';
import { GATHER_KEY, readKv, writeKv } from '@/store/kv';

import { settledDigest } from './calendar';
import { NO_REMINDERS, type Preferences } from './types';

export const SETTINGS = 'reminders';
export const changes = listeners();
export type Selection = {
  owner: number;
  prefs: Preferences;
  pagesSince: Record<string, number>;
  watchesSince: Record<string, number>;
  alwaysSince: number;
  baseline?: number;
  /** Null while the first walk is pending. Older completed walks share the digest baseline. */
  individualSince?: number | null;
  /** `lastSuccessAt` when Bandcamp answered signed out. The next baseline waits for a later complete poll. */
  signedOutAfter?: number | null;
};

let tail = Promise.resolve();

/** One writer across screens, wishlist changes and headless wakes. */
export function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = tail.then(work);
  tail = result.then(() => undefined, () => undefined);
  return result;
}

/** A signed-out answer keeps the owner of the saved choices. The app's own sign-out and the Demo have none. */
export async function choicesOwner(db: SQLiteDatabase) {
  const state = await readKv<GatherState>(db, GATHER_KEY);
  const standing = standingOf(state?.identity ?? null, state?.pausedReason ?? null);
  const connected = standing === 'connected';
  return { state, connected, owner: connected || standing === 'signedOut' ? state?.identity?.fanId ?? null : null };
}

export async function activeFan(db: SQLiteDatabase) {
  const { connected, owner } = await choicesOwner(db);
  return connected ? owner : null;
}

export async function selection(db: SQLiteDatabase, owner: number): Promise<Selection> {
  const saved = await readKv<Selection>(db, SETTINGS);
  if (saved?.owner === owner) return saved;
  return { owner, prefs: NO_REMINDERS, pagesSince: {}, watchesSince: {}, alwaysSince: 0 };
}

export async function readPreferences(db: SQLiteDatabase) {
  const owner = await activeFan(db);
  return owner === null ? NO_REMINDERS : (await selection(db, owner)).prefs;
}

function starts<T>(before: Readonly<Record<string, T>>, after: Readonly<Record<string, T>>, times: Record<string, number>, now: number) {
  return Object.fromEntries(Object.keys(after).map((key) => [key, before[key] === after[key] ? times[key] ?? now : now]));
}

export function changed(old: Selection, patch: Partial<Preferences>, now: number): Selection {
  const before = old.prefs;
  const next = { ...before, ...patch };
  const resumed = before.paused && !next.paused;
  const rescheduled = next.frequency !== before.frequency || next.minute !== before.minute || next.weekday !== before.weekday;
  const moved = next.friday !== before.friday || next.fridayDay !== before.fridayDay || next.fridayMinute !== before.fridayMinute;
  const fridaySince = next.friday && (resumed || moved) ? now : before.fridaySince ?? 0;
  const since = resumed || rescheduled || !before.since ? now : before.since;
  // Nothing goes out during a pause, so only the cutoffs before it can have passed.
  const passed = !before.paused && (moved || next.paused);
  const settled = rescheduled ? null : passed ? settledDigest(before, now) : before.settled ?? null;
  const watches = patch.wishlist === 'off' ? {} : next.watches;
  return {
    ...old,
    ...(resumed && old.baseline !== undefined ? { baseline: now } : {}),
    prefs: { ...next, since, fridaySince, settled, watches },
    pagesSince: starts(before.pages, next.pages, old.pagesSince, now),
    watchesSince: starts(before.watches, watches, old.watchesSince, now),
    alwaysSince: next.wishlist !== before.wishlist ? now : old.alwaysSince,
  };
}

export async function save(db: SQLiteDatabase, value: Selection) {
  await writeKv(db, SETTINGS, value);
  changes.notify();
}

export function forgetWatch(db: SQLiteDatabase, key: string) {
  return serial(async () => {
    const saved = await readKv<Selection>(db, SETTINGS);
    if (!saved || saved.prefs.watches[key] === undefined) return;
    const watches = { ...saved.prefs.watches };
    delete watches[key];
    await save(db, changed(saved, { watches }, Date.now()));
  });
}

/** Only completed list folds remove memberships from these tables. Partial lists can only add to them. */
export async function prune(db: SQLiteDatabase, saved: Selection, state: GatherState) {
  const pages = { ...saved.prefs.pages };
  const watches = { ...saved.prefs.watches };
  const names = new Map<string, string>();
  if (Object.keys(pages).length) {
    const rows = await db.getAllAsync<{ id: string; name: string }>(
      'select cast(f.band_id as text) id, p.name from follows f join pages p using(band_id)',
    );
    for (const row of rows) names.set(row.id, row.name);
    if (complete(state.followsStatus) && state.followsFetchedAt !== null) {
      for (const id of Object.keys(pages)) if (!names.has(id)) delete pages[id];
    }
  }
  if (Object.keys(watches).length && complete(state.wishlistStatus) && state.wishlistFetchedAt !== null) {
    const rows = await db.getAllAsync<{ key: string }>(
      "select item_type || ':' || item_id as key from wishlist_items where item_type = 'a'",
    );
    const present = new Set(rows.map(({ key }) => key));
    for (const key of Object.keys(watches)) if (!present.has(key)) delete watches[key];
  }
  if (Object.keys(watches).length === Object.keys(saved.prefs.watches).length &&
      Object.keys(pages).length === Object.keys(saved.prefs.pages).length) return { saved, names };
  const value = changed(saved, { pages, watches }, Date.now());
  await save(db, value);
  return { saved: value, names };
}
