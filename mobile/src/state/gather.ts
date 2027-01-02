/**
 * The gather runner: one chain of turns at a time over the store's sink, and the schedule's answer to whether a turn is
 * due: never while Bandcamp's back-off lasts (ADR-0017), always while the first walk is pending or a cursor is held,
 * else at fifteen minutes. A pending first walk chains turns in the foreground until `STALL_TURNS` in a row leave the
 * stored walk where it was, then shows as stopped until the next chain. A phone signed out from Settings holds
 * `not_connected` and runs no turn until Connect clears it, so a probe cannot turn the person's own sign-out into
 * Bandcamp's; the Demo runs none either. Each chain ends in its gather Tallies.
 */
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { AppState as NativeAppState } from 'react-native';

import { isDemoFan } from '@/demo/fan';
import { backedOff } from '@/fetcher/backoff';
import { dueFrom, elapsed, GATHER_INTERVAL_MS, type Due } from '@/fetcher/cadence';
import { useGatherSchedule } from '@/fetcher/schedule';
import { complete, type GatherSink, type GatherState, type PausedReason, type WalkState } from '@/fetcher/sink';
import { runGatherTurn, type Batch, type GatherReason, type TurnSummary } from '@/fetcher/turn';
import { devLog } from '@/lib/devLog';
import { listeners } from '@/lib/listeners';
import { reconcile } from '@/notifications/runtime';
import { catalogCoverage, readChainCounts } from '@/store/queries';
import { readKv } from '@/store/kv';
import { gatherTallies, projectionSkipped, type ChainFacts } from '@/tally/tally';

import { useAppState, useGatherDetail, type AppState } from './appState';
import { createGatherSink, GATHER_KEY, readBackoff, readStoredIdentity, readStoredWalk, WALK_KEY } from './gatherSink';
import type { RunnerDeps } from './mountedScreens';

/** iOS gives a closed app about 30 s a wake, opening the store included. */
export const BUDGET_MS: Readonly<Record<GatherReason, number>> = { open: 60_000, timer: 60_000, refresh: 120_000, background: 20_000 };

let running: Promise<TurnSummary> | null = null;
const removing = new WeakSet<RunnerDeps['db']>();
let chain: { readonly stop: AbortController; readonly reason: GatherReason; readonly ended: Promise<void>; closing: boolean } | null = null;
let recent: { stage: 'feed' | 'dates'; done: Promise<void>; finish: () => void } | null = null;

const changes = listeners();
export const gatherRunning = () => chain !== null;
export const checkingRecent = () => recent !== null;
export function useRecentStage() {
  return useSyncExternalStore(changes.subscribe, () => recent?.stage ?? null);
}

function finishRecent() {
  recent?.finish();
  recent = null;
  changes.notify();
}

function requestRecent() {
  if (recent === null) {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    recent = { stage: 'feed', done, finish };
    changes.notify();
    return done;
  }
  return recent.done;
}

let progress = { revision: 0, withHistory: false, batch: null as Batch | null };

export function useGatherProgress() {
  return useSyncExternalStore(changes.subscribe, () => progress);
}

export function useSyncRunning(): boolean {
  return useSyncExternalStore(changes.subscribe, gatherRunning);
}

/** Signed out from Settings, or the Demo: either way no probe may run. */
export async function holdsNoTurn(db: RunnerDeps['db']): Promise<boolean> {
  const identity = await readStoredIdentity(db);
  if (isDemoFan(identity?.fanId)) return true;
  const state = await readKv<Partial<GatherState>>(db, GATHER_KEY);
  return state?.pausedReason === 'not_connected' && identity !== null;
}

/** Turns in a row that leave the stored walk as it was, cursor and depth probe alike, after which the chain stops. */
export const STALL_TURNS = 3;
/**
 * A walk turn that failed unanswered or on the store retries twice, in case the first request after a wake fails
 * (unconfirmed). One that Bandcamp failed with a status does not: a 403, 429 or 5xx asks for fewer requests (ADR-0017).
 * A turn that moves the walk gives the retries back.
 */
export const FAILED_RETRIES = 2;
export const RETRY_AFTER_MS = 10_000;

export async function runner(reason: GatherReason, app: RunnerDeps, signal?: AbortSignal): Promise<void> {
  if (removing.has(app.db)) return;
  // A pull can interrupt foreground work at a saved boundary. A background wake owns its bounded turn.
  if (chain !== null) {
    if (reason === 'background') return;
    const joined = chain;
    if (reason === 'refresh' && joined.reason !== 'background' && !joined.closing) return requestRecent();
    const waitForEnd = joined.reason === 'background' || joined.closing;
    await (waitForEnd ? joined.ended : running?.catch(() => undefined));
    if (joined.stop.signal.aborted) return;
    app.invalidate();
    // Once the owner has finished, recheck what it left due.
    if (!waitForEnd) return;
    if (reason === 'refresh' || (await readDue(app.db, Date.now())) !== 'no') await runner(reason, app);
    return;
  }
  const stop = new AbortController();
  const ended = runChain(reason, app, signal ?? stop.signal)
    .catch((error: unknown) => {
      console.warn('gather chain stopped on the store:', error instanceof Error ? error.message : String(error));
    })
    .finally(() => {
      chain = null;
      finishRecent();
    });
  progress = { revision: 0, withHistory: false, batch: null };
  chain = { reason, ended, closing: false, stop };
  changes.notify();
  await ended;
}

async function runChain(reason: GatherReason, app: RunnerDeps, signal?: AbortSignal): Promise<void> {
  app.setStopped(false);
  if (await holdsNoTurn(app.db)) return;
  const sink = createGatherSink({
    ...app,
    onProgress() {
      progress = { ...progress, revision: progress.revision + 1 };
      changes.notify();
    },
    onFold: (skipped) => {
      const tally = projectionSkipped(skipped);
      if (tally !== null) app.track(tally);
    },
  });
  const startedAt = Date.now();
  const before = await sink.readGatherState();
  progress = { ...progress, withHistory: !before.initialWalkDone || before.repair !== null };
  const walkAtStart = await readStoredWalk(app.db);
  const sweepBackoff = await sink.readBackoff('band_details');
  const end = await runTurns(reason, app, sink, app.networkSignal ?? signal);
  if (chain) chain.closing = true;
  if (end === null || removing.has(app.db)) return;
  // One `gather_finished` per chain, after `sync_run_finished` when this chain ended the first walk.
  const endedAt = Date.now();
  const after = await sink.readGatherState();
  app.setStopped(chainStopped(end, after.pausedReason));
  await leaveWalk(app);
  await reconcile(app.db, signal);
  const counts = await readChainCounts(app.db, new Date(startedAt));
  const facts: ChainFacts = {
    reason,
    last: end.last,
    turns: end.turns,
    retries: end.retries,
    startedAt,
    endedAt,
    walkAtStart,
    ...counts,
    sweepBreakerOpened: (await sink.readBackoff('band_details')).openUntil !== sweepBackoff.openUntil,
  };
  for (const tally of gatherTallies(before, after, facts)) app.track(tally);
}

/** With the app in front and no turn to come, the views stop waiting for the held walk; the next open resumes any other. */
async function leaveWalk(app: Pick<AppState, 'db' | 'setGather' | 'invalidate'>): Promise<void> {
  const sink = createGatherSink(app);
  const walk = await sink.readWalk();
  if (walk === null || NativeAppState.currentState !== 'active') return;
  await sink.patchGatherState({ walkStoppedAt: walk.olderThan });
  app.invalidate();
}

type ChainEnd = Pick<ChainFacts, 'last' | 'turns' | 'retries'> & { readonly cut: boolean; readonly stalled: boolean };

/** Stalled or out of retries with the walk pending and unpaused, not `cut` by the background or a sign-out. */
export function chainStopped(end: ChainEnd, pausedReason: PausedReason | null): boolean {
  if (end.cut || !end.last.walkPending || pausedReason !== null) return false;
  return end.stalled || (end.last.outcome === 'failed' && end.last.status === null);
}

/**
 * How many turns Bandcamp failed at the same step, with the same status and the walk at the same spot, this one
 * included. Counted in the store, since a status ends its chain.
 */
async function failedAlike(sink: GatherSink, { status, failedStep, walkPending }: TurnSummary, spot: string | null): Promise<number> {
  if (status === null || !walkPending) return 0;
  const way = `${failedStep}:${status}:${spot}`;
  const held = (await sink.readGatherState()).walkFailure;
  const turns = held?.way === way ? held.turns + 1 : 1;
  await sink.patchGatherState({ walkFailure: { way, turns } });
  return turns;
}

/** The chain's turns, with the last one's summary and the failed-turn retries it spent; null only if none ran. */
async function runTurns(reason: GatherReason, app: RunnerDeps, sink: GatherSink, signal?: AbortSignal): Promise<ChainEnd | null> {
  let last: TurnSummary | null = null;
  let turns = 0;
  let retriesUsed = 0;
  let retries = 0;
  let stalled = 0;
  let missing = Infinity;
  let resume = false;
  const ran = (cut = false): ChainEnd | null =>
    last === null ? null : { last, turns, retries: retriesUsed, cut, stalled: stalled >= STALL_TURNS };
  for (let turn = 0; ; turn += 1) {
    if (removing.has(app.db)) return ran(true);
    // iOS freezes JS in the background and a background gather is one turn, so a chain
    // ends when the app leaves the foreground and the schedule's 'open' wake resumes it. A sign-out from
    // Settings mid-chain ends it too, before the next probe can turn it into Bandcamp's.
    if (turn > 0 && (NativeAppState.currentState !== 'active' || (await holdsNoTurn(app.db)))) return ran(true);
    const pull = recent;
    if (pull && (backedOff(await sink.readBackoff('feed'), Date.now()) || (await sink.readGatherState()).pausedReason !== null)) {
      return ran(true);
    }
    const before = await walkSpot(app.db);
    const startedAt = Date.now();
    running = runGatherTurn(app.session, sink, {
      now: Date.now, reason, signal, digestPriority: app.digestPriority,
      budgetMs: BUDGET_MS[pull ? 'refresh' : reason],
      mode: pull ? 'recent' : resume ? 'resume' : undefined,
      yieldToPull: pull ? undefined : checkingRecent,
      onBatch(batch) {
        if (pull) pull.stage = 'dates';
        else progress = { ...progress, batch };
        changes.notify();
      },
      // A manual pull retries due lists once; continuing its feed walk retains the attempt gate.
      freshPull: pull !== null || (reason === 'refresh' && turn === 0),
    }).then((summary) => noteUnreached(sink, summary, startedAt)).finally(() => {
      running = null;
    });
    const summary: TurnSummary = await running;
    if (removing.has(app.db)) return ran(true);
    last = summary;
    turns += 1;
    if (__DEV__) devLog('gather turn:', summary.reason, summary.outcome, 'status', summary.status, 'walk pending', summary.walkPending);
    // During a pull the sink already publishes new documents and cursor changes.
    // Avoid reloading every screen just because the runner changed turns.
    if (!checkingRecent() || summary.outcome === 'failed' || summary.outcome === 'paused') app.invalidate();
    if (reason === 'background') return ran(true);
    resume = pull !== null && turn > 0 && summary.outcome === 'done';
    if (pull) {
      finishRecent();
      if (summary.outcome === 'done') continue;
    }
    // A yielded turn has saved its cursor. It is not a stalled turn, even on a
    // pull during the depth probe or a sweep that has not moved history yet.
    if (checkingRecent() && (summary.outcome === 'done' || summary.outcome === 'out_of_budget')) continue;
    if (!summary.walkPending && (summary.outcome === 'done' || summary.outcome === 'out_of_budget')) {
      const { remaining } = await catalogCoverage(app.db);
      const done = remaining === 0 || remaining >= missing || backedOff(await sink.readBackoff('band_details'), Date.now())
        || (await sink.readGatherState()).lastError !== null;
      if (checkingRecent()) continue;
      if (done) return ran();
      missing = remaining;
      continue;
    }
    const spot = await walkSpot(app.db);
    // A turn that moves the walk resets the stall run and gives the retries back.
    if (spot === before) stalled += 1;
    else {
      stalled = 0;
      retries = 0;
    }
    stalled = Math.max(stalled, await failedAlike(sink, summary, spot));
    if (checkingRecent() && summary.outcome === 'out_of_budget') continue;
    if (stalled >= STALL_TURNS) return ran();
    if (summary.outcome === 'failed' && summary.status === null && summary.walkPending && retries < FAILED_RETRIES) {
      retries += 1;
      retriesUsed += 1;
      await new Promise<void>((resolve) => {
        const abort = chain?.stop.signal;
        if (abort?.aborted) return resolve();
        const resumeRetry = () => {
          clearTimeout(timer);
          abort?.removeEventListener('abort', resumeRetry);
          resolve();
        };
        const timer = setTimeout(resumeRetry, RETRY_AFTER_MS);
        abort?.addEventListener('abort', resumeRetry);
      });
      continue;
    }
    if (summary.outcome !== 'out_of_budget' || !summary.walkPending) return ran();
  }
}

let putAwayAt = 0;
NativeAppState.addEventListener('change', (next) => {
  if (next === 'background') putAwayAt = Date.now();
});

/** The OS cuts the requests of an app put away mid-turn, so that turn going unanswered says nothing about Bandcamp. */
async function noteUnreached(sink: GatherSink, summary: TurnSummary, startedAt: number): Promise<TurnSummary> {
  // A store error names no step, and an answer has a status.
  const unanswered = summary.outcome === 'failed' && summary.failedStep !== null && summary.status === null;
  if (!unanswered || putAwayAt < startedAt) await sink.patchGatherState({ unreachedAt: unanswered ? Date.now() : null });
  return summary;
}

/** The stored walk's page count and depth probe bounds as one comparable key, or null while no walk is held. A poll that starts over moves its cursor alone. */
async function walkSpot(db: AppState['db']): Promise<string | null> {
  const walk = await readKv<Partial<WalkState>>(db, WALK_KEY) ?? (await readKv<Partial<GatherState>>(db, GATHER_KEY))?.repair;
  if (!walk) return null;
  return `${walk.pagesDone}:${walk.probed}:${walk.probeLower}:${walk.probeOldest?.length}`;
}

/** Waits out a turn already on the wire, so a wake that lands mid-turn decides on what that turn left behind. */
export async function readDue(db: AppState['db'], now: number, wake: 'foreground' | 'background' = 'foreground'): Promise<Due> {
  const waited = running !== null;
  await running?.catch(() => undefined);
  const at = waited ? Date.now() : now;
  if (backedOff(await readBackoff(db, 'feed'), at)) return 'no';
  const walkHeld = (await readKv(db, WALK_KEY)) !== null;
  const state = await readKv<Partial<GatherState>>(db, GATHER_KEY);
  // A paused store is not walking; its fifteen-minute probe is how it notices a sign-in.
  const connected = state?.pausedReason == null;
  // A held history cursor is foreground work. Head checks still observe the automatic interval.
  const resume = wake === 'foreground' && (walkHeld || (connected && state?.initialWalkDone !== true));
  const due = dueFrom(resume, state?.lastTurnAt ?? null, at);
  if (due !== 'no' || wake === 'background' || !connected) return due;
  // A short trip away from the app must not strand half a catalog until the next timer.
  if (state?.identity?.username && !complete(state.followsStatus ?? 'pending') &&
      elapsed(state.followsAskedAt ?? null, at, GATHER_INTERVAL_MS)) return 'due';
  // The first foreground return after upgrading can have fresh follows and no collection index.
  if (state?.identity && state.collection == null && !backedOff(await readBackoff(db, 'collection'), at)) return 'due';
  if (state?.repair != null) return 'walk';
  if (backedOff(await readBackoff(db, 'band_details'), at)) return 'no';
  return (await catalogCoverage(db)).remaining > 0 ? 'due' : 'no';
}

/* Stop an active pull before deleting its store. Wait for writes and the chain's cleanup,
 * and prevent a pending timer or a joined pull from starting another turn on that handle. */
export async function removeAfterGather(db: RunnerDeps['db'], remove: () => Promise<void>): Promise<void> {
  removing.add(db);
  try {
    const held = chain;
    held?.stop.abort();
    await held?.ended;
    await remove();
  } catch (error) {
    removing.delete(db);
    throw error;
  }
}

/** Mounted once under the app state; renders nothing. */
export function GatherSchedule({ connecting }: { connecting: boolean }) {
  const { db, runGather, setGather, invalidate } = useAppState();
  const due = useCallback(
    async (now: number) => {
      // Connect owns the foreground check while the Fan is away confirming a sign-in.
      if (connecting) return 'no' as const;
      const answer = await readDue(db, now);
      if (answer === 'no') await leaveWalk({ db, setGather, invalidate });
      return answer;
    },
    [connecting, db, setGather, invalidate],
  );
  useGatherSchedule(runGather, due);
  // iOS suspends a locked phone, so the screen stays on while a turn runs and the first walk is still pending.
  const busy = useGatherDetail().phase !== 'idle';
  useEffect(() => {
    if (!busy) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [busy]);
  return null;
}

const KEEP_AWAKE_TAG = 'wavfeed-gather';
