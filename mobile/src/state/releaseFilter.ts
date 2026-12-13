/** New releases, Upcoming and Filters share one view from the tab stack. Filter edits update the sheet immediately
 * and the lists a beat later. Feed links override the saved settings until a filter edit or a tab change. */
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import type { NewReleasesView } from '@/domain/newReleases';
import { listeners } from '@/lib/listeners';
import { selectVisit, type Visit } from '@/notifications/visit/selection';
import { reportCode } from '@/tally/errors';

import { useAppState } from './appState';
import { NOTHING_CHOSEN, readFilterSettings, withPeopleLink, writeFilterSettings, type FilterSettings } from './filterSettings';

type Snapshot = {
  readonly db: SQLiteDatabase | null;
  readonly visit: Visit | null;
  readonly selection: ReturnType<typeof selectVisit> | null;
  readonly loaded: boolean;
  /** What `kv` holds. */
  readonly saved: FilterSettings | null;
  /** What every reader sees: `saved`, or a link's settings while the visit lasts. */
  readonly settings: FilterSettings | null;
  readonly view: NewReleasesView | null;
};

const EMPTY = { visit: null, selection: null, loaded: false, saved: null, settings: null, view: null } as const;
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
      if (snapshot.db === db) publish({ ...snapshot, loaded: true, saved: settings, settings: snapshot.visit ? NOTHING_CHOSEN : settings });
    },
    (error: unknown) => {
      reportCode('query_failed', error);
      if (snapshot.db === db) publish({ ...snapshot, loaded: true });
    },
  );
}

export type ReleaseFilterState = Pick<Snapshot, 'visit' | 'selection' | 'saved'> & {
  /** False until the saved settings have been read, so a link that sets them waits for what is saved. */
  readonly loaded: boolean;
  /** The saved settings, or a link's while its visit lasts. */
  readonly settings: FilterSettings | null;
  /** The unfiltered view from the tab stack, null until its first read. */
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
      publish({ ...snapshot, saved: next, settings: next, visit: null, selection: null });
      void writeFilterSettings(db, next);
    },
    [db],
  );
  return { loaded: current.loaded, saved: current.saved, settings: current.settings, view: current.view, visit: current.visit, selection: current.selection, update };
}

/** The tab stack publishes each view to both lists and the sheet. */
export function publishView(db: SQLiteDatabase, view: NewReleasesView, visit: Visit | null): void {
  if (snapshot.db !== db || snapshot.visit !== visit || snapshot.view === view) return;
  publish({ ...snapshot, view, selection: visit && selectVisit(view, visit) });
}

/** A cold tap can precede both the tab and the saved settings read (ADR-0031). */
export function startVisit(db: SQLiteDatabase, visit: Visit): void {
  loadFor(db);
  const held = snapshot.view && selectVisit(snapshot.view, visit);
  // A far-off announcement may still be outside the held shelf. Wait for the expanded read before declaring it missing.
  const selection = held?.explanation ? null : held;
  publish({ ...snapshot, visit, selection, settings: NOTHING_CHOSEN });
}

/** Feed's `?people=N`, once the saved settings are read: shown over them until `endLink`, never written. */
export function followLink(db: SQLiteDatabase, people: string): void {
  if (snapshot.db !== db || !snapshot.loaded) return;
  const linked = withPeopleLink(snapshot.saved, people);
  if (linked !== null && linked !== snapshot.saved) publish({ ...snapshot, settings: linked, visit: null, selection: null });
}

/** The Fan left the tab: the saved settings show again. */
export function endLink(db: SQLiteDatabase): void {
  if (snapshot.db === db && (snapshot.visit !== null || snapshot.settings !== snapshot.saved)) {
    publish({ ...snapshot, settings: snapshot.saved, visit: null, selection: null });
  }
}
