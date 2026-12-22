/// <reference types="node" />
/** A launch into a setup still to come, through the real app state, marker and store (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { hooks, load } from '../../test/compile';
import { testDb } from '../../test/nodeDb';
import { EMPTY_GATHER_STATE } from '../fetcher/sink';
import * as firstRun from '../notifications/ui/firstRun';
import type { AppState } from './appState';
import * as gatherSink from './gatherSink';
import * as standing from './standing';

type Drawn = { type: string; props: { value: AppState; onRetry: () => void } } | null;

test('a setup marker the launch cannot read never opens the tabs: it is read again, then recovery offers the retry', async (t) => {
  const db = await testDb(t);
  await gatherSink.createGatherSink({ db, setGather: () => undefined, invalidate: () => undefined }).patchGatherState({ identity: { fanId: 7, username: 'night' } });
  const read = db.getFirstAsync.bind(db);
  for (const failures of [1, 2]) {
    let left = failures;
    t.mock.method(db, 'getFirstAsync', (sql: string, params: string[]) =>
      params[0] === 'notificationSetup' && left-- > 0 ? Promise.reject(new Error('database is locked')) : read(sql, params));
    await firstRun.loadSetup(await testDb(t));
    const { restart, unmount, ...react } = hooks();
    t.after(unmount);
    const jsx = (type: unknown, props: object) => ({ type, props });
    const stubs: Record<string, unknown> = {
      react: { ...react, createContext: () => 'app', useMemo: (make: () => unknown) => make(), useCallback: (fn: unknown) => fn },
      'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/Failed': { StoreFailed: 'failed' }, '@/fetcher/sink': { EMPTY_GATHER_STATE },
      '@/notifications/ui/firstRun': { ...firstRun, useSetupFan: firstRun.setupFan }, '@/theme/tokens': { appearance: { restore: async () => undefined } },
      './gatherSink': gatherSink, './mountedScreens': { bindScreens: () => undefined }, './standing': standing,
      './storeHandle': { openSharedStore: async () => db, replayOnce: async () => undefined },
    };
    const { AppStateProvider } = load<typeof import('./appState')>(new URL('./appState.tsx', import.meta.url), (id) => stubs[id]);
    const draw = async () => {
      for (let turn = 0; turn < 5; turn++) { restart(); AppStateProvider({ children: null }); await setImmediate(); }
      restart();
      return AppStateProvider({ children: null }) as Drawn;
    };
    let shown = await draw();
    if (failures === 2) {
      assert.equal(shown?.type, 'failed');
      shown.props.onRetry();
      shown = await draw();
    }
    assert.deepEqual([shown?.props.value.settingUp, shown?.props.value.gather.identity?.fanId], [true, 7]);
  }
});
