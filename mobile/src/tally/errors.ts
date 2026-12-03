/**
 * Error Reports from the running app (ADR-0021, the plan's "Error capture on RN 0.86"): a
 * global handler chained in front of the one it finds, the Hermes rejection tracker turned on in release builds (RN
 * turns it on only in development), the boundary fallbacks and `reportCode` for handled failures. Each report is
 * written at once with `runSync` through `enqueueErrorSync`, whose statement checks the stored yes, so nothing is kept
 * while sharing is off, and leaves on the next flush or launch. The sink is the open store, set by the app state as it
 * opens, not by the sharing provider: a render error in the root tears that provider down before its effects run, and
 * the root fallback reports after it is gone. Reports from before the store opens, or from while a fold holds the write
 * lock (src/store/foldLock.ts), wait in memory, as many as a launch may write. `console.error` is not captured.
 */

import { foldHoldsLock, onFoldLockFree } from '@/store/foldLock';

import type { ErrorCode, ErrorSource, Screen } from './catalogue';
import { buildErrorReport, type ErrorReport, type ReportAt } from './errorReport';
import { enqueueErrorSync, MAX_ERRORS_PER_LAUNCH, type ErrorSink, type Launch } from './outbox';
import type { TallyContext } from './wire';

export type ErrorReports = {
  /** Never throws, since every caller is on its way to something that must still run. */
  readonly report: (thrown: unknown, source: ErrorSource, fatal: boolean, code?: ErrorCode) => void;
  /**
   * A boundary fallback's report, under the screen that threw when the boundary knows it (a native tab mounts out of
   * view); an error React hands to more than one mount is written once.
   */
  readonly reportCaught: (thrown: unknown, screen?: Screen) => void;
  /** The open store, or null while it is being removed; the reports waiting for it are written or dropped with it. */
  readonly setSink: (db: ErrorSink | null) => void;
  readonly setScreen: (screen: Screen) => void;
  /** The running app copy, which a report names however late it is sent. */
  readonly setContext: (ctx: TallyContext) => void;
};

export function createErrorReports(now: () => number): ErrorReports {
  // undefined until the store first opens.
  let sink: ErrorSink | null | undefined;
  let waiting: ErrorReport[] = [];
  let screen: Screen = 'other';
  const launch: Launch = { errorsWritten: 0 };
  const caught = new WeakSet<object>();

  const flush = () => {
    if (!sink || foldHoldsLock()) return;
    const held = waiting;
    waiting = [];
    for (const built of held) enqueueErrorSync(sink, launch, built);
  };
  onFoldLockFree(flush);

  const write = (thrown: unknown, at: Omit<ReportAt, 't' | 'screen'> & { readonly screen?: Screen }) => {
    try {
      const built = buildErrorReport(thrown, { ...at, t: now(), screen: at.screen ?? screen });
      // A fatal held here dies with the process, as its write would have after the busy timeout.
      if (sink === undefined || (sink !== null && foldHoldsLock())) {
        if (waiting.length < MAX_ERRORS_PER_LAUNCH) waiting.push(built);
      } else if (sink !== null) enqueueErrorSync(sink, launch, built);
    } catch {
      // A report that cannot be built or written is lost.
    }
  };

  return {
    report(thrown, source, fatal, code) {
      // A coded error a screen then throws while it draws (useLiveQuery) reaches its boundary as the same object.
      if (code !== undefined && typeof thrown === 'object' && thrown !== null) caught.add(thrown);
      write(thrown, { source, fatal, code });
    },
    reportCaught(thrown, at) {
      if (typeof thrown === 'object' && thrown !== null) {
        if (caught.has(thrown)) return;
        caught.add(thrown);
      }
      write(thrown, { source: 'boundary', fatal: false, screen: at });
    },
    setSink(db) {
      sink = db;
      if (db === null) waiting = [];
      else flush();
    },
    setScreen(next) {
      screen = next;
    },
    setContext(ctx) {
      launch.ctx = ctx;
    },
  };
}

export const errorReports = createErrorReports(Date.now);

/** A handled failure worth a report (the plan's closed codes): a replay after a parser change, a fold. */
export function reportCode(code: ErrorCode, thrown: unknown): void {
  errorReports.report(thrown, 'code', false, code);
}

type Handler = (error: unknown, isFatal?: boolean) => void;
export type ErrorUtilsLike = { readonly getGlobalHandler: () => Handler; readonly setGlobalHandler: (handler: Handler) => void };
type TrackerOptions = { allRejections: boolean; onUnhandled: (id: number, rejection: unknown) => void; onHandled: (id: number) => void };
export type HermesLike = { readonly enablePromiseRejectionTracker?: (options: TrackerOptions) => void };
export type CaptureEnv = { readonly errorUtils: ErrorUtilsLike | undefined; readonly hermes: HermesLike | null | undefined; readonly dev: boolean };

const OURS = Symbol.for('wavfeed.errorCapture');

function globalEnv(): CaptureEnv {
  const scope = globalThis as { ErrorUtils?: ErrorUtilsLike; HermesInternal?: HermesLike | null };
  return { errorUtils: scope.ErrorUtils, hermes: scope.HermesInternal, dev: __DEV__ };
}

/**
 * Chains the global handler (expo-router's, which hides the splash) and in a release build turns on Hermes' rejection
 * tracker, which RN 0.86 enables only under `__DEV__`. The report is written before the previous handler runs, since a
 * fatal there ends the process; only a process's first fatal is written, and a second install changes nothing.
 * Returns what it hooked, for the verification build's log.
 */
export function installErrorCapture(reports: ErrorReports = errorReports, env: CaptureEnv = globalEnv()): { handler: boolean; rejections: boolean } {
  const { errorUtils, hermes } = env;
  // It runs as the root layout loads, where a throw would stop the app before its first screen.
  let handler = false;
  try {
    // Marked on ErrorUtils: expo-router wraps the handler when a wake installed it before the first screen.
    if (errorUtils && !(OURS in errorUtils)) {
      const previous = errorUtils.getGlobalHandler();
      let fatalSeen = false;
      const capture: Handler = (error, isFatal) => {
        if (!(isFatal && fatalSeen)) reports.report(error, 'global', isFatal === true);
        if (isFatal) fatalSeen = true;
        previous(error, isFatal);
      };
      errorUtils.setGlobalHandler(capture);
      Object.assign(errorUtils, { [OURS]: true });
      handler = true;
    }
  } catch {
    handler = false;
  }
  let rejections = false;
  try {
    if (!env.dev && typeof hermes?.enablePromiseRejectionTracker === 'function') {
      hermes.enablePromiseRejectionTracker({
        allRejections: true,
        onUnhandled: (_id, rejection) => reports.report(rejection, 'promise', false),
        onHandled: () => undefined,
      });
      rejections = true;
    }
  } catch {
    rejections = false;
  }
  return { handler, rejections };
}
