/**
 * The gather turn's sink over the phone's store: responses go verbatim into raw_documents
 * (ADR-0004), the walk and the gather state live in the kv table, and every change to the gather state is published to
 * the screen. The store books the band details sweep by tier from the discography it was handed (ADR-0017): the sink
 * keeps the last band details payload per Page from `putRaw` and hands it to the store's `markSwept`. A failed fold
 * is a coded Error Report (`foldReported`). The launch's replay runs here too, since it changes what the gather
 * state should fetch next (review finding ARCH-3).
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { Identity } from '@/bandcamp/wire';
import { isDemoFan } from '@/demo/fan';
import { BAND_DETAILS_ENDPOINT } from '@/domain/endpoints';
import type { SkippedCounts } from '@/domain/types';
import { asRecord } from '@/domain/wire';
import { type Backoff, type BackoffFamily, NO_BACKOFF } from '@/fetcher/backoff';
import { EMPTY_GATHER_STATE, ForeignFanError, type GatherSink, type GatherState, type WalkState } from '@/fetcher/sink';
import { DEPTH_PROBE_MAX } from '@/fetcher/turn';
import { devLog } from '@/lib/devLog';
import { fanAvatarUrl } from '@/lib/format';
import { installFan } from '@/notifications/ui/firstRun';
import { deleteKv, GATHER_KEY, IDENTITY_KEY, readKv, type StoredIdentity, WALK_KEY, writeKv } from '@/store/kv';
import { feedAnswerSpans, insertRawDocument } from '@/store/rawDocuments';
import { markSwept, readSweepDue } from '@/store/queries';
import {
  markReleasePageAttempt,
  readHeadChecks,
  readOwedTrackPages,
  readReleaseDateCounts,
  readUndatedReleases,
  readUpcomingDue,
} from '@/store/enrichment';
import { PROJECTION_REBUILDING_KEY, PROJECTION_VERSION, ensureProjectionVersion, type ReplayProgress } from '@/store/projection';
import { emptyStore } from '@/store/schema';
import { readReminderChecks } from '@/store/wishlistChecks';
import { reportCode } from '@/tally/errors';
import { APPEARANCE_KEY } from '@/theme/appearance';

import { foldReported } from './land';

export { GATHER_KEY, WALK_KEY };

export type SinkDeps = {
  readonly db: SQLiteDatabase;
  readonly setGather: (state: GatherState) => void;
  readonly invalidate: () => void;
  /** Refresh the header after a saved cursor or Page visit, before the next fold. */
  readonly onProgress?: () => void;
  /** Hears each fold's skipped counts, for `projection_skipped`. */
  readonly onFold?: (skipped: SkippedCounts) => void;
};

let tail: Promise<unknown> = Promise.resolve();

/** Gather state writes queue behind each other, so a Settings press and a running turn never interleave a read and a write. */
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => undefined);
  return next;
}

type StoredGather = Partial<GatherState> & { historyBefore?: number | null };

function repairFrom(identity: Identity, olderThan: number): WalkState {
  return {
    ...identity, olderThan, kind: 'feed_walk', startedAt: Date.now(), poked: true, probed: false,
    pagesDone: 0, dedupedRun: 0, sinceTs: null, newestSeen: null, floor: null, probeOldest: [], samples: [],
  };
}

export async function readStoredGather(db: SQLiteDatabase): Promise<GatherState> {
  const { historyBefore, ...state } = (await readKv<StoredGather>(db, GATHER_KEY)) ?? {};
  const legacy = state.identity && historyBefore != null ? repairFrom(state.identity, historyBefore) : null;
  return { ...EMPTY_GATHER_STATE, repair: legacy, ...state };
}

/** The phase this process last gave each store: one stored by a turn killed with the app is not running. */
const phases = new WeakMap<SQLiteDatabase, GatherState['phase']>();

/** The stored gather state for screens that just mounted, queued with the writes so a turn's newer state lands after it. */
export function loadGatherState({ db, setGather }: SinkDeps): Promise<GatherState> {
  return serial(async () => {
    const state = { ...(await readStoredGather(db)), phase: phases.get(db) ?? 'idle' };
    setGather(state);
    return state;
  });
}

export function patchGather({ db, setGather }: SinkDeps, patch: Partial<GatherState>, source: 'app' | 'turn' = 'app'): Promise<GatherState> {
  return serial(async () => {
    if (patch.phase !== undefined) phases.set(db, patch.phase);
    const held = await readStoredGather(db);
    const next = { ...held, ...patch };
    // A probe that started before sign-out can still report success. Only Connect can resume a held Fan.
    if (held.pausedReason === 'not_connected' && (patch.pausedReason === 'logged_out' || (source === 'turn' && held.identity))) {
      next.pausedReason = 'not_connected';
    }
    await writeKv(db, GATHER_KEY, next);
    setGather(next);
    return next;
  });
}

/**
 * The launch drains pending observations or replays after a parser change (ADR-0004). A replay, or one that failed partway, leaves `wishlist_items`
 * without the heart presses `wishlist/state.ts` writes straight into it, so the wishlist is due on the next turn
 * (ARCH-3). A failed replay is a coded Error Report and resumes at the next launch; this never throws. Answers
 * whether it replayed.
 */
export async function replayAtLaunch(deps: SinkDeps, onProgress?: ReplayProgress): Promise<boolean> {
  let replayed = true;
  try {
    replayed = await ensureProjectionVersion(deps.db, onProgress);
    const old = await readKv<StoredGather>(deps.db, GATHER_KEY);
    if (old?.identity && old.repair === undefined) {
      if (old.historyBefore !== undefined) await patchGather(deps, {});
      else {
        const cursor = old.initialWalkDone ? await cappedCursor(deps.db) : null;
        const repair = cursor === null ? null : repairFrom(old.identity, cursor);
        await patchGather(deps, { repair, followsAskedAt: null, followsFetchedAt: null, followsStatus: 'pending', lastTurnAt: null });
      }
    }
  } catch (error) {
    // Only the durable rebuild marker means wishlist rows were emptied; a failed drain keeps them.
    replayed = (await readKv<number>(deps.db, PROJECTION_REBUILDING_KEY).catch(() => PROJECTION_VERSION)) !== null;
    console.warn('launch projection failed:', error instanceof Error ? error.message : String(error));
    reportCode('projection_replay_failed', error);
  }
  // A rebuild erased local confirmations, so its next automatic read must bypass the attempt gate too.
  if (replayed) await patchGather(deps, { wishlistFetchedAt: null, wishlistAskedAt: null, wishlistStatus: 'pending' }).catch(() => undefined);
  return replayed;
}

/** The old cap counted 500 pages, including up to eight already stored by the probe. Isolated deep answers are not a cursor. */
async function cappedCursor(db: SQLiteDatabase): Promise<number | null> {
  const minimum = 500 - DEPTH_PROBE_MAX;
  let previous = Infinity;
  let run = 0;
  let cursor: number | null = null;
  for (const { oldest } of await feedAnswerSpans(db, new Date(0))) {
    run = oldest < previous ? run + 1 : 1;
    previous = oldest;
    if (run >= minimum) cursor = Math.min(cursor ?? oldest, oldest);
  }
  return cursor;
}

export function readStoredIdentity(db: SQLiteDatabase): Promise<StoredIdentity | null> {
  return readKv<StoredIdentity>(db, IDENTITY_KEY);
}

/** The probe's answer with the name and face the Projection holds for that Fan, if any; a missing handle keeps the last one. */
async function writeIdentity(db: SQLiteDatabase, identity: Identity, previous: StoredIdentity | null): Promise<boolean> {
  const same = previous !== null && previous.fanId === identity.fanId;
  const fan = await db.getFirstAsync<{ name: string | null; image_id: number | null }>(
    'select name, image_id from fans where fan_id = ?',
    [identity.fanId],
  );
  const stored: StoredIdentity = {
    fanId: identity.fanId,
    username: identity.username ?? (same ? previous.username : ''),
    name: fan?.name ?? (same ? previous.name : null),
    avatarUrl: fan?.image_id != null ? fanAvatarUrl(fan.image_id) : same ? previous.avatarUrl : null,
  };
  if (same && previous.username === stored.username && previous.name === stored.name && previous.avatarUrl === stored.avatarUrl) return false;
  if (previous === null && !isDemoFan(identity.fanId)) await installFan(db, stored);
  else await writeKv(db, IDENTITY_KEY, stored);
  return true;
}

type Claim = { readonly kind: 'held'; readonly changed: boolean } | { readonly kind: 'refused'; readonly owner: StoredIdentity };

/**
 * The one way a Fan or the Demo takes the store: Connect, a turn that finds a session and the first screen all queue
 * here, so two of them never both see it empty. It belongs to the first Fan it held; only Connect may replace the Demo,
 * whose theme choice stays. A failure leaves no Fan, for the next claim to install with setup still to come (ADR-0031).
 */
export function claimStore(db: SQLiteDatabase, identity: Identity, replaceDemo = false): Promise<Claim> {
  return serial(async () => {
    let held = await readStoredIdentity(db);
    if (replaceDemo && isDemoFan(held?.fanId)) {
      await emptyStore(db, [APPEARANCE_KEY]);
      held = null;
    }
    if (held !== null && held.fanId !== identity.fanId) return { kind: 'refused', owner: held };
    return { kind: 'held', changed: await writeIdentity(db, identity, held) };
  });
}

/** The stored walk; one stored before the depth probe lacks its fields and reads as not probed, with no floor. */
export async function readStoredWalk(db: SQLiteDatabase): Promise<WalkState | null> {
  const stored = await readKv<Partial<WalkState>>(db, WALK_KEY);
  return stored === null ? null : ({ probed: false, floor: null, probeOldest: [], ...stored } as WalkState);
}

export async function readBackoff(db: SQLiteDatabase, family: BackoffFamily): Promise<Backoff> {
  return (await readKv<Backoff>(db, `backoff_${family}`)) ?? NO_BACKOFF;
}

export function createGatherSink(deps: SinkDeps): GatherSink {
  const { db, invalidate } = deps;
  const details = new Map<number, unknown>();
  let firstProbe = true;
  let moved = false;

  return {
    async putRaw(doc) {
      const { id, deduped } = await insertRawDocument(db, doc);
      if (doc.endpoint === BAND_DETAILS_ENDPOINT) {
        const payload = asRecord(doc.payload);
        if (typeof payload?.bandId === 'number') details.set(payload.bandId, payload.bandDetails);
      }
      return { id, deduped };
    },
    readWalk: () => readStoredWalk(db),
    async readFeedSamples(sinceMs, below) {
      return (await feedAnswerSpans(db, new Date(sinceMs))).filter((span) => span.oldest < below);
    },
    async writeWalk(walk) {
      if (walk === null) await deleteKv(db, WALK_KEY);
      else await writeKv(db, WALK_KEY, walk);
      moved = true;
      if (walk?.kind === 'feed_walk') deps.onProgress?.();
    },
    readGatherState: () => readStoredGather(db),
    async patchGatherState(patch) {
      if (patch.identity) {
        const claim = await claimStore(db, patch.identity);
        // Another Fan gathers nothing here (the refusal line).
        if (claim.kind === 'refused') {
          await patchGather(deps, { pausedReason: 'logged_out' });
          throw new ForeignFanError();
        }
        // The first probe also restores the view of a stopped walk. A pull and its
        // continuation recheck the account without rebuilding an unchanged list.
        if (firstProbe || claim.changed) invalidate();
        firstProbe = false;
      }
      await patchGather(deps, patch, 'turn');
      if (patch.collection) invalidate();
    },
    readBackoff: (family) => readBackoff(db, family),
    writeBackoff: (family, backoff) => writeKv(db, `backoff_${family}`, backoff),
    readSweepDue: (nowMs, limit) => readSweepDue(db, new Date(nowMs), limit),
    async markSwept(bandId, nowMs, ok) {
      const at = new Date(nowMs);
      const bandDetails = details.get(bandId);
      details.delete(bandId);
      if (!ok || (bandDetails !== undefined && !Array.isArray(asRecord(bandDetails)?.discography))) {
        await markSwept(db, { bandId, at, outcome: 'failed' });
      } else if (bandDetails === undefined) {
        await markSwept(db, { bandId, at, outcome: 'gone' });
      } else {
        await markSwept(db, { bandId, at, outcome: 'swept', bandDetails });
      }
      deps.onProgress?.();
    },
    async afterDocuments() {
      const summary = await foldReported(db);
      if (__DEV__) devLog('fold:', summary.documentsProcessed, 'documents,', summary.storiesUpserted, 'stories, skipped', JSON.stringify(summary.skipped));
      deps.onFold?.(summary.skipped);
      // A repeated page can uncover Stories already folded by the depth probe.
      if (moved || summary.documentsProcessed > 0) invalidate();
      moved = false;
    },
    readUndatedReleases: (nowMs, limit, keys) => readUndatedReleases(db, limit, new Date(nowMs), keys),
    readUpcomingDue: (nowMs, limit, only, keys) => readUpcomingDue(db, limit, new Date(nowMs), only, keys),
    readOwedTrackPages: (nowMs, limit, albumId, keys) => readOwedTrackPages(db, limit, new Date(nowMs), albumId, keys),
    markReleasePageAttempt: (key, outcome, nowMs) => markReleasePageAttempt(db, key, outcome, new Date(nowMs)),
    readReminderChecks: (nowMs, only) => readReminderChecks(db, nowMs, only),
    readHeadChecks: (nowMs, limit, keys) => readHeadChecks(db, limit, new Date(nowMs), keys),
    readReleaseDateCounts: () => readReleaseDateCounts(db),
  };
}
