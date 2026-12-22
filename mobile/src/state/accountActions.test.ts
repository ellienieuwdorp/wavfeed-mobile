/// <reference types="node" />
/** Exercise the WebView handoff, the shared session and removal in their actual order. */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { hooks, load } from '../../test/compile';
import * as standing from './standing';

function account(t: TestContext, outcome: 'ok' | 'unreachable' | 'disk' | 'patch') {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls: string[] = [];
  const turn = Promise.withResolvers<void>();
  const { restart, ...react } = hooks();
  const record = (event: { name: string }) => calls.push(event.name);
  const app = {
    gather: { identity: { fanId: 2 }, pausedReason: null as string | null },
    session: { signOut: async () => outcome === 'unreachable' ? outcome : 'ok' },
    removeStore: async () => { calls.push('remove'); if (outcome === 'disk') throw new Error('disk'); },
  };
  const modules: Record<string, unknown> = {
    react, 'react-native': { StyleSheet: { create: () => ({}) } },
    'react/jsx-runtime': { jsx: (type: unknown, props: unknown) => ({ type, props }) },
    'expo-image': { Image: { clearDiskCache: () => calls.push('disk'), clearMemoryCache: () => calls.push('memory') } },
    '@/dev/sampleMode': { SAMPLE_MODE: false },
    '@/notifications/runtime': { reconcile: () => calls.push('reminders') },
    '@/tally/Sharing': { useSharing: () => ({ track: record, trackAndFlush: record }) },
    './appState': { useAppState: () => app }, './standing': standing,
    './gather': { removeAfterGather: (_: unknown, remove: () => Promise<void>) => turn.promise.then(remove) },
    './gatherSink': { patchGather: async (_: unknown, patch: { pausedReason: string }) => {
      if (outcome === 'patch') throw new Error('disk');
      calls.push(app.gather.pausedReason = patch.pausedReason);
    } },
  };
  const open = <T,>(file: string) => load<T>(new URL(file, import.meta.url), (id) => modules[id], { setTimeout, clearTimeout });
  modules['@/bandcamp/SignInWebView'] = open('../bandcamp/SignInWebView.tsx');
  const api = open<typeof import('./accountActions')>('./accountActions.tsx');
  const render = () => { restart(); return api.useAccountActions(); };
  /** The hidden page's own handlers. */
  const page = () => { const view = render().logoutView; return view?.type(view.props).props.children.props; };
  return { app, calls, turn, render, page };
}

for (const action of ['signOut', 'remove', 'both'] as const) {
  test(`account action ${action} waits for the right session and store boundaries`, async (t) => {
    const { render, calls, turn, page } = account(t, 'ok');
    const { run } = render();
    run(action);
    run('remove');
    const pending = render();
    assert.equal(pending.busy, action);
    const expected = action === 'remove' ? [] : ['signed_out', 'not_connected', 'reminders'];
    if (action === 'remove') assert.equal(pending.logoutView, null);
    else {
      assert.deepEqual(calls, []);
      page().onLoad();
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

for (const [action, outcome, event, error, expected] of [
  ['signOut', 'unreachable', 'onLoad', 'signOut', ['signed_out']],
  ['both', 'unreachable', 'onLoad', 'signOutBoth', ['signed_out']],
  ['both', 'ok', 'onHttpError', 'signOutBoth', ['signed_out']],
  ['both', 'ok', 'onError', 'signOutBoth', ['signed_out']],
  ['both', 'ok', 'timeout', 'signOutBoth', ['signed_out']],
  ['signOut', 'patch', 'onLoad', 'unsaved', ['signed_out']],
  ['both', 'patch', 'onLoad', 'both', ['signed_out']],
  ['both', 'disk', 'onLoad', 'both', ['signed_out', 'not_connected', 'reminders', 'store_removed', 'remove']],
] as const) {
  test(`${action} fails as ${error} and releases the page after ${event} with ${outcome}`, async (t) => {
    const { app, render, turn, calls, page } = account(t, outcome);
    turn.resolve();
    render().run(action);
    const hidden = page();
    if (event === 'timeout') {
      t.mock.timers.tick(29_999);
      assert.equal(render().busy, action);
      t.mock.timers.tick(1);
    } else hidden[event]();
    await setImmediate();
    assert.equal(render().error, error);
    assert.equal(render().busy, null);
    assert.deepEqual(calls, expected);
    app.gather.pausedReason = 'logged_out';
    render();
    assert.equal(render().error, error, 'the line outlives a later turn that finds nobody signed in');
    app.gather.pausedReason = null;
    render();
    assert.equal(render().error, error === 'both' ? 'remove' : null, 'signing in again leaves only the deletion still owed');
  });
}
