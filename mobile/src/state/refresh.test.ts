/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compile } from '../../test/compile';
import * as standing from './standing';

for (const sample of [false, true]) {
  test(`a second pull checks the head once on Feed and New releases (${sample ? 'sample' : 'connected'})`, () => {
    let busy = false;
    let recent = false;
    const events: string[] = [];
    const checkingRecent = () => recent && !sample;
    const sampleCheckingRecent = () => recent && sample;
    const begin = async () => { recent = busy; busy = true; events.push(recent ? 'recent' : 'begin'); };
    const gather = { identity: { fanId: 41 }, pausedReason: null };
    const imports: Record<string, unknown> = {
      '@/components/noticeState': { useNotice: () => ({}) },
      '@/copy': {},
      '@/dev/sampleMode': { SAMPLE_MODE: sample },
      '@/dev/sampleRefresh': { playSampleRefresh: begin, sampleCheckingRecent, useSampleRefresh: () => sampleCheckingRecent() ? { recent: 'feed' } : null },
      '@/lib/haptics': { turnedOnHaptic: () => events.push('haptic') },
      '@/tally/Sharing': { useSharing: () => ({ track: () => events.push('track') }) },
      './appState': { useAppState: () => ({ gather, runGather: begin }) },
      './gather': { checkingRecent, useRecentStage: () => checkingRecent() ? 'feed' : null },
      './gatherSink': { readStoredGather: async () => ({ unreachedAt: null }) },
      './standing': standing,
    };
    const exports = {} as typeof import('./refresh');
    compile(new URL('./refresh.ts', import.meta.url)).runInNewContext({ exports, require: (name: string) => imports[name] });
    const refresh = exports.useRefresh;
    assert.equal(refresh('settings').enabled, false);
    refresh('settings').onRefresh();
    const releases = refresh('releases');
    assert.equal(releases.enabled, true);
    refresh('feed').onRefresh();
    assert.equal(refresh('feed').enabled, true);
    refresh('releases').onRefresh();
    releases.onRefresh(); // A second release queued before the other tab re-rendered.
    for (const tab of ['feed', 'releases', 'settings'] as const) {
      assert.equal(refresh(tab).enabled, false);
      refresh(tab).onRefresh();
    }
    const tap = sample ? ['haptic'] : ['haptic', 'track'];
    assert.deepEqual(events, [...tap, 'begin', ...tap, 'recent']);
    recent = false;
    assert.equal(refresh('releases').enabled, true);
  });
}
