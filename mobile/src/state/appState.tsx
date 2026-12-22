/**
 * The state every screen reads: the open store, the Bandcamp session, the gather state and a version that moves
 * at most every two seconds when the Projection folds, so a screen re-reads its query. `putRaw` and `putRawFoldLater`
 * are the only ways a response outside a gather turn enters the phone (ADR-0004, `land.ts`). `removeStore` opens a
 * fresh store, remounting everything below. A store that will not open shows the failure screen (REL-4); a long replay
 * shows its progress in place of the app (ARCH-1). A screen's query that throws is rethrown for the tab's boundary (ARCH-2).
 */
import { useIsFocused } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { createContext, startTransition, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';

import type { BandcampSession } from '@/bandcamp/session';
import type { BandcampDocument } from '@/bandcamp/wire';
import { StoreFailed } from '@/components/Failed';
import { Replaying } from '@/components/Replaying';
import { historyDelay, yieldHistory } from '@/lib/historyIdle';
import { EMPTY_GATHER_STATE, type GatherState } from '@/fetcher/sink';
import type { GatherReason } from '@/fetcher/turn';
import type { Tally } from '@/tally/catalogue';
import { reportCode } from '@/tally/errors';
import { appearance } from '@/theme/tokens';
import { loadSetup, useSetupFan } from '@/notifications/ui/firstRun';
import { beginWishlist, loadMembership, retireWishlist } from '@/wishlist/membership';

import { loadGatherState } from './gatherSink';
import { historyReads } from './historyReads';
import * as land from './land';
import { bindScreens, runnerDeps, type RunnerDeps, type TallyTrack } from './mountedScreens';
import { standingOf, type Standing } from './standing';
import { bandcampSession, openSharedStore, removeSharedStore, replayOnce } from './storeHandle';

type Detail = GatherState & { readonly stopped: boolean };
const DetailContext = createContext<Detail | null>(null);

/** Only the header and wake lock need each step through a batch (ADR-0030). */
export function useGatherDetail(): Detail {
  const state = useContext(DetailContext);
  if (!state) throw new Error('useGatherDetail needs an AppStateProvider above it');
  return state;
}

// A stored read reconstructs the identity too. Keep the screen snapshot stable
// across progress writes, including a pull interrupting and resuming a walk.
function useScreenGather(state: GatherState, stopped: boolean) {
  const { pausedReason, lastError, lastSuccessAt, unreachedAt, initialWalkDone,
    followsStatus, followsFetchedAt, followsAskedAt } = state;
  const fanId = state.identity?.fanId;
  const username = state.identity?.username ?? null;
  return useMemo(() => ({
    identity: fanId === undefined ? null : { fanId, username },
    pausedReason, lastError, lastSuccessAt, unreachedAt, initialWalkDone,
    followsStatus, followsFetchedAt, followsAskedAt, stopped,
  }), [fanId, username, pausedReason, lastError, lastSuccessAt, unreachedAt, initialWalkDone,
    followsStatus, followsFetchedAt, followsAskedAt, stopped]);
}

export type AppState = {
  readonly db: SQLiteDatabase;
  readonly session: BandcampSession;
  readonly gather: ReturnType<typeof useScreenGather>;
  /** The signed-in Fan has first-run setup to finish, and the tabs stay closed until then (ADR-0031). */
  readonly settingUp: boolean;
  readonly setGather: (state: GatherState) => void;
  readonly invalidate: () => void;
  readonly putRaw: (doc: BandcampDocument) => Promise<{ deduped: boolean }>;
  readonly putRawFoldLater: (doc: BandcampDocument) => Promise<{ deduped: boolean }>;
  readonly runGather: (reason: GatherReason) => Promise<void>;
  readonly removeStore: () => Promise<void>;
  /** The sharing provider's `track`, bound while it is mounted; null unbinds. */
  readonly bindTally: (track: TallyTrack | null) => void;
};

/** Only live queries and notification fact readers follow Projection folds; other consumers stay quiet across sync ticks. */
const VersionContext = createContext(0);
export function useStoreVersion(): number {
  return useContext(VersionContext);
}

/** A progress tick or an unrelated fold must not wake every menu, swipe and heart on every mounted tab. */
type RowState = Pick<AppState, 'db' | 'session' | 'putRaw' | 'invalidate'> & {
  readonly standing: Standing;
  readonly asked: boolean;
};

const RowContext = createContext<RowState | null>(null);
export function useRowState(): RowState {
  const state = useContext(RowContext);
  if (!state) throw new Error('useRowState needs an AppStateProvider above it');
  return state;
}

const AppStateContext = createContext<AppState | null>(null);

/** Stores "Remove everything gathered" has closed, whose reads still racing it fail with nothing to report (ARCH-2). */
const removed = new WeakSet<SQLiteDatabase>();

/** The fastest the version moves, so a long first walk re-reads each screen every two seconds, not every fold. */
export const INVALIDATE_EVERY_MS = 2_000;
/** A screen out of view follows the version once it has held still this long, or at once when it comes back into view. */
export const UNFOCUSED_SETTLE_MS = 10_000;

type Runner = (reason: GatherReason, app: RunnerDeps) => Promise<void>;

export function AppStateProvider({ children, runner }: { children: ReactNode; runner?: Runner }) {
  const [db, setDb] = useState<SQLiteDatabase | null>(null);
  const [gather, setGather] = useState<GatherState>(EMPTY_GATHER_STATE);
  const [stopped, setStopped] = useState(false);
  const screen = useScreenGather(gather, stopped);
  const shown = useMemo(() => ({ ...gather, stopped }), [gather, stopped]);
  const [version, setVersion] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [failed, setFailed] = useState<{ readonly error: unknown } | null>(null);
  const [replaying, setReplaying] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let alive = true;
    void openSharedStore().then(
      async (store) => {
        await appearance.restore(store);
        await replayOnce(store, (done, total) => alive && setReplaying({ done, total }));
        await loadSetup(store);
        await loadGatherState({ db: store, setGather, invalidate: () => undefined }).catch(() => undefined);
        if (!alive) return;
        setReplaying(null);
        setDb(store);
      },
    ).catch((error: unknown) => alive && setFailed({ error }));
    return () => {
      alive = false;
    };
  }, [generation]);

  const lastBump = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (trailing.current !== null) clearTimeout(trailing.current);
    },
    [],
  );
  // A walk folds every five pages; screens re-read at most once per window, and once more after the last fold.
  const invalidate = useCallback(() => {
    if (trailing.current !== null) return;
    const bump = () => {
      trailing.current = null;
      lastBump.current = Date.now();
      setVersion((v) => v + 1);
    };
    const wait = lastBump.current + INVALIDATE_EVERY_MS - Date.now();
    if (wait <= 0) bump();
    else trailing.current = setTimeout(bump, wait);
  }, []);

  const putRaw = useCallback(
    async (doc: BandcampDocument) => {
      if (!db) throw new Error('store not open');
      return land.putRaw({ db, invalidate }, doc);
    },
    [db, invalidate],
  );

  const putRawFoldLater = useCallback(
    async (doc: BandcampDocument) => {
      if (!db) throw new Error('store not open');
      return land.putRawFoldLater({ db, invalidate }, doc);
    },
    [db, invalidate],
  );

  const tallyTo = useRef<TallyTrack | null>(null);
  const bindTally = useCallback((track: TallyTrack | null) => {
    tallyTo.current = track;
  }, []);
  const track = useCallback((tally: Tally) => tallyTo.current?.(tally), []);

  useEffect(() => bindScreens({ setGather, invalidate, setStopped, track }), [invalidate, track]);

  const runGather = useCallback(
    async (reason: GatherReason) => {
      if (runner && db) await runner(reason, runnerDeps(db));
    },
    [runner, db],
  );

  const removeStore = useCallback(async () => {
    if (!db) return;
    await retireWishlist(db);
    try {
      await removeSharedStore(() => {
        removed.add(db);
        setDb(null);
      });
    } catch (error) {
      if (removed.has(db)) setFailed({ error });
      else {
        // The reminders would not clear. The store stays open under the account screen, which offers the retry.
        beginWishlist(db);
        invalidate();
      }
      throw error;
    }
    setGather(EMPTY_GATHER_STATE);
    setStopped(false);
    setGeneration((g) => g + 1);
  }, [db, invalidate]);

  const standing = standingOf(gather.identity, gather.pausedReason);
  const settingUp = useSetupFan() === gather.identity?.fanId && standing === 'connected';
  const asked = gather.wishlistFetchedAt !== null || gather.wishlistAskedAt !== null;
  const rows = useMemo(() => db && ({
    db, session: bandcampSession, putRaw, invalidate, standing, asked,
  }), [db, putRaw, invalidate, standing, asked]);
  useEffect(() => {
    if (db && asked) loadMembership(db, version);
  }, [db, asked, version]);

  const value = useMemo(() => db && ({
    db, session: bandcampSession, gather: screen, settingUp, setGather, invalidate, putRaw, putRawFoldLater, runGather, removeStore, bindTally,
  }), [db, screen, settingUp, invalidate, putRaw, putRawFoldLater, runGather, removeStore, bindTally]);

  if (failed) {
    const reopen = () => {
      setFailed(null);
      setGeneration((g) => g + 1);
    };
    // A store that fails the same way on every open is deleted and opened empty (review REL-4).
    const startOver = async () => {
      await removeSharedStore();
      reopen();
    };
    return <StoreFailed error={failed.error} onRetry={reopen} onStartOver={startOver} />;
  }
  if (!db) return replaying === null ? null : <Replaying done={replaying.done} total={replaying.total} />;
  return (
    <AppStateContext value={value}>
      <VersionContext value={version}>
        <DetailContext value={shown}><RowContext value={rows}>{children}</RowContext></DetailContext>
      </VersionContext>
    </AppStateContext>
  );
}

export function useAppState(): AppState {
  const state = useContext(AppStateContext);
  if (!state) throw new Error('useAppState needs an AppStateProvider above it');
  return state;
}

/** The version a screen reads at: the live one while it is in view, else the live one once it settles or the screen returns. */
function useFollowedVersion(version: number, visibleBehindSheet: boolean): number {
  const visible = useIsFocused() || visibleBehindSheet;
  const [followed, setFollowed] = useState(version);
  // In view it follows at once, set during render so the screen never paints the old version first.
  if (visible && followed !== version) setFollowed(version);
  useEffect(() => {
    if (visible || followed === version) return;
    const timer = setTimeout(() => setFollowed(version), UNFOCUSED_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [version, visible, followed]);
  return followed;
}

type Live<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ok'; readonly value: T }
  | { readonly status: 'error'; readonly error: unknown };

/**
 * Re-runs `read` when `key` changes and, outside key-only mode, on Projection folds; `null` until the first answer. A
 * rejection from a removed store is dropped; any other is reported as `query_failed`, wrapped if not an object, and
 * thrown while drawing unless a newer read replaced it, for the tab's boundary (ARCH-2). `key` is one value so the
 * effect's dependencies stay static for the React Compiler (TECH-12).
 */
export function useLiveQuery<T>(
  read: (db: SQLiteDatabase) => Promise<T>,
  key: string | number | null = null,
  visibleBehindSheet = false,
  mode: 'live' | 'history' | 'key' = 'live',
): T | null {
  const { db } = useAppState();
  const live = useStoreVersion();
  const version = useFollowedVersion(mode === 'key' ? 0 : live, visibleBehindSheet);
  const [answer, setAnswer] = useState<Live<T>>({ status: 'loading' });
  const readNow = useEffectEvent(read);
  // A new visit, store or release day bypasses any old history read.
  const immediate = mode === 'live' ? version : null;
  const history = useRef<ReturnType<typeof historyReads> | null>(null);
  useEffect(() => {
    let alive = true;
    let hasAnswer = false;
    const still = () => alive;
    const run = () => readNow(db).then(
      async (value) => {
        if (!still()) return;
        if (mode === 'history' && hasAnswer) {
          if (historyDelay() > 0) await yieldHistory(true);
          if (!still()) return;
          startTransition(() => setAnswer({ status: 'ok', value }));
          return;
        }
        hasAnswer = true;
        setAnswer({ status: 'ok', value });
      },
      (thrown: unknown) => {
        if (removed.has(db)) return;
        const error = typeof thrown === 'object' && thrown !== null ? thrown : new Error(String(thrown));
        reportCode('query_failed', error);
        if (still()) setAnswer({ status: 'error', error });
      },
    );
    if (mode === 'history') history.current = historyReads(run);
    else void run();
    return () => {
      alive = false;
      history.current?.stop();
      history.current = null;
    };
  }, [db, immediate, key, mode]);
  useEffect(() => history.current?.request(), [db, key, mode, version]);
  if (answer.status === 'error') throw answer.error;
  return answer.status === 'ok' ? answer.value : null;
}
