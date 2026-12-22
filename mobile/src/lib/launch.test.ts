/// <reference types="node" />
/** Each cold start gets a fresh launch store. Read its snapshot without mounting a native window. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { load } from '../../test/compile';
import * as listeners from './listeners';

function coldStart() {
  const imports: Record<string, unknown> = {
    react: { useSyncExternalStore: (_subscribe: unknown, read: () => boolean) => read() },
    expo: {},
    'expo-splash-screen': { hide: () => undefined },
    './listeners': listeners,
  };
  const exports = load<typeof import('./launch')>(new URL('./launch.ts', import.meta.url), (name) => imports[name]);
  return exports;
}

test('a returning Feed waits for its first read, while other destinations can open immediately', () => {
  const launch = coldStart();
  assert.equal(launch.useLaunchReady(true, '/'), false);
  assert.equal(launch.useLaunchReady(true, '/releases'), true);
  assert.equal(launch.useLaunchReady(true, '/notifications'), true);
  launch.feedRead();
  assert.equal(launch.useLaunchReady(true, '/'), true);
  assert.equal(launch.useLaunchReady(false, '/welcome'), false);
});

test('Welcome still needs both layout and its mark, and finishing never re-arms the cover', () => {
  const launch = coldStart();
  launch.welcomeMarkDisplayed();
  assert.equal(launch.useLaunchReady(false, '/welcome'), false);
  launch.welcomeLaidOut();
  assert.equal(launch.useLaunchReady(false, '/welcome'), true);
  assert.equal(launch.useLaunchReady(true, '/'), false);
  launch.endLaunch();
  assert.equal(launch.useLaunchSettled(), false);
  launch.coverGone();
  assert.equal(launch.useLaunchSettled(), true);
  assert.equal(launch.launchFinished(), true);
  assert.equal(launch.useLaunchReady(true, '/'), true);
});

test('the other tabs wait for Feed each time the tabs open, also long after launch', () => {
  const launch = coldStart();
  launch.endLaunch();
  launch.coverGone();
  for (const _visit of ['after setup', 'after a new sign-in']) {
    assert.equal(launch.useTabsWarm(), false);
    const close = launch.feedRead();
    assert.equal(launch.useTabsWarm(), true);
    close();
  }
});
