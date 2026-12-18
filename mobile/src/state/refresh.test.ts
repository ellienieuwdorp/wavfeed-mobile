/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compile } from '../../test/compile';
import { DEMO_FAN_ID } from '@/demo/fan';
import type { GatherState } from '@/fetcher/sink';
import * as standing from './standing';

for (const sample of [false, true]) {
  test(`all tab roots share one recent check during a gather (${sample ? 'sample' : 'connected'})`, () => {
    let busy = false;
    let recent = false;
    const events: string[] = [];
    const checkingRecent = () => recent && !sample;
    const sampleCheckingRecent = () => recent && sample;
    const begin = async () => { recent = busy; busy = true; events.push(recent ? 'recent' : 'begin'); };
    const fan = { fanId: 41, username: null };
    let gather: Pick<GatherState, 'identity' | 'pausedReason'>;
    const imports: Record<string, unknown> = {
      '@/components/noticeState': { useNotice: () => ({}) },
      '@/copy': {},
      '@/dev/sampleMode': { SAMPLE_MODE: sample },
      '@/dev/sampleRefresh': { playSampleRefresh: begin, sampleCheckingRecent, useSampleRefresh: () => sampleCheckingRecent() ? { recent: 'feed' } : null },
      '@/lib/haptics': { turnedOnHaptic: () => events.push('haptic') },
      '@/tally/Sharing': { useSharing: () => ({ track: ({ props }: { props: { from: string } }) => events.push(props.from) }) },
      './appState': { useAppState: () => ({ gather, runGather: begin }) },
      './gather': { checkingRecent, useRecentStage: () => checkingRecent() ? 'feed' : null },
      './gatherSink': { readStoredGather: async () => ({ unreachedAt: null }) },
      './standing': standing,
    };
    const exports = {} as typeof import('./refresh');
    compile(new URL('./refresh.ts', import.meta.url)).runInNewContext({ exports, require: (name: string) => imports[name] });
    const refresh = exports.useRefresh;
    const pull = (tab: Parameters<typeof refresh>[0], enabled: boolean) => {
      const action = refresh(tab);
      assert.equal(action.enabled, enabled, tab);
      action.onRefresh();
    };
    const demo = { fanId: DEMO_FAN_ID, username: null };
    for (const [identity, pausedReason] of [[null, null], [fan, 'logged_out'], [fan, 'not_connected'], [demo, null]] as const) {
      gather = { identity, pausedReason };
      pull('settings', false);
    }
    gather = { identity: fan, pausedReason: null };
    pull('settings', true);
    const releases = refresh('releases');
    assert.equal(releases.enabled, true);
    pull('feed', true);
    releases.onRefresh(); // A second release queued before the other tab re-rendered.
    for (const tab of ['feed', 'releases', 'settings'] as const) pull(tab, false);
    recent = false;
    pull('releases', true);
    const tap = (from: string) => sample ? ['haptic'] : ['haptic', from];
    assert.deepEqual(events, [...tap('gather_now'), 'begin', ...tap('feed'), 'recent', ...tap('releases'), 'recent']);
  });
}
