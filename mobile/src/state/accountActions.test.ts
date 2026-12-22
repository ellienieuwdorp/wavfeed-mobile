/// <reference types="node" />
/** Exercise the WebView handoff, the shared session and removal in their actual order. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { hooks, load } from '../../test/compile';
import * as standing from './standing';

function account(outcome: 'ok' | 'unreachable' | 'disk') {
  const calls: string[] = [];
  const turn = Promise.withResolvers<void>();
  const { useState, useRef, restart } = hooks();
  const record = (event: { name: string }) => calls.push(event.name);
  const app = {
    gather: { identity: { fanId: 2 }, pausedReason: null },
    session: { signOut: async () => outcome === 'unreachable' ? outcome : 'ok' },
    removeStore: async () => { calls.push('remove'); if (outcome === 'disk') throw new Error('disk'); },
  };
  const modules: Record<string, unknown> = {
    react: { useState, useRef },
    'react/jsx-runtime': { jsx: (_: unknown, props: unknown) => ({ props }) },
    'expo-image': { Image: { clearDiskCache: () => calls.push('disk'), clearMemoryCache: () => calls.push('memory') } },
    '@/bandcamp/SignInWebView': {}, '@/dev/sampleMode': { SAMPLE_MODE: false },
    '@/notifications/runtime': { reconcile: () => calls.push('reminders') },
    '@/tally/Sharing': { useSharing: () => ({ track: record, trackAndFlush: record }) },
    './appState': { useAppState: () => app }, './standing': standing,
    './gather': { removeAfterGather: (_: unknown, remove: () => Promise<void>) => turn.promise.then(remove) },
    './gatherSink': { patchGather: (_: unknown, patch: { pausedReason: string }) => calls.push(patch.pausedReason) },
  };
  const api = load<typeof import('./accountActions')>(new URL('./accountActions.tsx', import.meta.url), (id) => modules[id]);
  return { calls, turn, render: () => { restart(); return api.useAccountActions(); } };
}

for (const action of ['signOut', 'remove', 'both'] as const) {
  test(`account action ${action} waits for the right session and store boundaries`, async () => {
    const { render, calls, turn } = account('ok');
    const { run } = render();
    run(action);
    run('remove');
    const pending = render();
    assert.equal(pending.busy, action);
    const expected = action === 'remove' ? [] : ['signed_out', 'not_connected', 'reminders'];
    if (action === 'remove') assert.equal(pending.logoutView, null);
    else {
      assert.deepEqual(calls, []);
      pending.logoutView?.props.onDone();
    }
    await setImmediate();
    if (action !== 'signOut') expected.push('store_removed');
    assert.deepEqual(calls, expected);
    turn.resolve();
    await setImmediate();
    if (action !== 'signOut') expected.push('remove', 'disk', 'memory');
    assert.deepEqual(calls, expected);
    assert.equal(render().busy, null);
    assert.equal(render().error, null);
  });
}

test('a failed combined exit distinguishes unreachable Bandcamp from a failure after logout', async () => {
  for (const reason of ['unreachable', 'disk'] as const) {
    const { render, turn, calls } = account(reason);
    turn.resolve();
    render().run('both');
    render().logoutView?.props.onDone();
    await setImmediate();
    assert.equal(render().error, reason === 'disk' ? 'both' : 'signOut');
    assert.equal(render().busy, null);
    assert.deepEqual(calls, reason === 'disk' ? ['signed_out', 'not_connected', 'reminders', 'store_removed', 'remove'] : ['signed_out']);
  }
});
