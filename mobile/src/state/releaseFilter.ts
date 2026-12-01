/**
 * The New releases filter as one store the screen, its button and the Filters sheet share: the settings read once per store from `kv` and written back on every change, and the view the screen last read,
 * so the sheet counts the list's own Releases without reading the store a second time. The sheet is its
 * own route, so the screen publishes its view and the sheet filters it in the same render as the tapped control; the
 * list behind follows as a deferred render. Feed's people link lays its people setting over the saved settings for one
 * visit to the tab and writes nothing; leaving the tab or a change in the sheet ends it.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import type { NewReleasesView } from '@/domain/newReleases';
import { listeners } from '@/lib/listeners';
import { reportCode } from '@/tally/errors';

import { useAppState } from './appState';
import { NOTHING_CHOSEN, readFilterSettings, withPeopleLink, writeFilterSettings, type FilterSettings } from './filterSettings';

type Snapshot = {
  readonly db: SQLiteDatabase | null;
  readonly loaded: boolean;
  /** What `kv` holds. */
  readonly saved: FilterSettings | null;
  /** What every reader sees: `saved`, or a link's settings while the visit lasts. */
  readonly settings: FilterSettings | null;
  readonly view: NewReleasesView | null;
};

const EMPTY = { loaded: false, saved: null, settings: null, view: null } as const;
let snapshot: Snapshot = { db: null, ...EMPTY };
const { subscribe, notify } = listeners();

function publish(next: Snapshot): void {
  snapshot = next;
  notify();
}

/** A store opened afresh, after "Remove everything gathered" or the Demo, starts from what its own `kv` holds. */
function loadFor(db: SQLiteDatabase): void {
  if (snapshot.db === db) return;
  publish({ db, ...EMPTY });
  readFilterSettings(db).then(
    (settings) => {
      if (snapshot.db === db) publish({ ...snapshot, loaded: true, saved: settings, settings });
    },
    (error: unknown) => {
      reportCode('query_failed', error);
      if (snapshot.db === db) publish({ ...snapshot, loaded: true });
    },
  );
}

export type ReleaseFilterState = {
  /** False until the saved settings have been read, so a link that sets them waits for what is saved. */
  readonly loaded: boolean;
  /** The saved settings, or a link's while its visit lasts. */
  readonly settings: FilterSettings | null;
  /** The view New releases last read, unfiltered; null before it has. */
  readonly view: NewReleasesView | null;
  /**
   * Applied to the settings shown, a link's included, then shown everywhere and written to `kv`; a write that fails
   * reaches the rejection tracker. A function sees the settings held now, so taps closer together than a render each land.
   */
  readonly update: (next: FilterSettings | ((held: FilterSettings) => FilterSettings)) => void;
};

export function useReleaseFilter(): ReleaseFilterState {
  const { db } = useAppState();
  useEffect(() => loadFor(db), [db]);
  const held = useSyncExternalStore(subscribe, () => snapshot);
  const current = held.db === db ? held : { db, ...EMPTY };
  // One function per store, so the sheet's memoised tag rows keep theirs across renders.
  const update = useCallback<ReleaseFilterState['update']>(
    (change) => {
      if (snapshot.db !== db) return;
      const next = typeof change === 'function' ? change(snapshot.settings ?? NOTHING_CHOSEN) : change;
      publish({ ...snapshot, saved: next, settings: next });
      void writeFilterSettings(db, next);
    },
    [db],
  );
  return { loaded: current.loaded, settings: current.settings, view: current.view, update };
}

/** The screen hands over each view it reads; the sheet filters it. */
export function publishView(db: SQLiteDatabase, view: NewReleasesView): void {
  if (snapshot.db === db && snapshot.view !== view) publish({ ...snapshot, view });
}

/** Feed's `?people=N`, once the saved settings are read: shown over them until `endLink`, never written. */
export function followLink(db: SQLiteDatabase, people: string): void {
  if (snapshot.db !== db || !snapshot.loaded) return;
  const linked = withPeopleLink(snapshot.saved, people);
  if (linked !== null && linked !== snapshot.saved) publish({ ...snapshot, settings: linked });
}

/** The Fan left the tab: the saved settings show again. */
export function endLink(db: SQLiteDatabase): void {
  if (snapshot.db === db && snapshot.settings !== snapshot.saved) publish({ ...snapshot, settings: snapshot.saved });
}
