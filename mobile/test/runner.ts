/// <reference types="node" />
/** Load the gather runner without mounting its React provider, then advance its waits on the test clock. */
import { registerHooks } from 'node:module';
import { mock } from 'node:test';

import type { GatherReason } from '../src/fetcher/turn';
import type { RunnerDeps } from '../src/state/mountedScreens';

const stub = (source: string) => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './appState' && context.parentURL?.endsWith('/state/gather.ts')) return stub('export function useAppState() {} export function useGatherDetail() {}');
    return next(specifier, context);
  },
});
export const { chainStopped, checkingRecent, FAILED_RETRIES, readDue, runner, STALL_TURNS } = await import('../src/state/gather');

export async function gatherOnClock(app: RunnerDeps, reason: GatherReason = 'open'): Promise<void> {
  let ended = false;
  const run = runner(reason, app).finally(() => {
    ended = true;
  });
  // oxlint-disable-next-line typescript/no-unnecessary-condition -- the finally callback sets ended, which narrowing cannot see
  while (!ended) {
    await new Promise((resolve) => setImmediate(resolve));
    mock.timers.runAll();
  }
  return run;
}
