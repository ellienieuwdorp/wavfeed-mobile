/// <reference types="node" />
/** The provider's own reads, with React's state and effects held by call order and the phone stood in (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { hooks, load } from '../../test/compile';
import type { NotificationState } from './context';
import { NO_REMINDERS } from './types';

test('a first read that fails or never ends is tried again until the choices load, and only a saved edit resolves', async () => {
  const reject = () => Promise.reject(new Error('disk')), hang = () => new Promise<never>(() => undefined);
  for (const [first, second] of [[reject, reject], [hang, reject], [hang, hang]] as const) {
    const { useState, useRef, useEffect, restart } = hooks();
    const timers = new Set<() => void>();
    const answers = [first, second, async () => ({ prefs: NO_REMINDERS }), reject];
    let state = {} as NotificationState, saved = false;
    const db = {}, now = new Date();
    const stubs: Record<string, unknown> = {
      react: { useState, useRef, useEffect, useMemo: (make: () => unknown) => make(), useCallback: (run: unknown) => useRef(run).current },
      'react/jsx-runtime': { jsx: (_: unknown, { value }: { value: NotificationState }) => { state = value; } },
      'react-native': { AppState: { addEventListener: () => ({ remove: () => undefined }) } },
      'expo-router': { useRootNavigationState: () => ({}) }, './destination': { useNoticeDestination: () => undefined },
      '@/lib/launch': { useLaunchSettled: () => false }, '@/lib/useNow': { useNow: () => now, dayKey: () => '' },
      '@/state/appState': { useAppState: () => ({ db, gather: { identity: { fanId: 7 } } }), useStoreVersion: () => 0 },
      '@/state/standing': { standingOf: () => 'connected' }, './types': { NO_REMINDERS }, './context': { NotificationContext: {} },
      './native': { permission: async () => 'granted' }, './preferences': { changes: { subscribe: () => () => undefined }, selection: () => answers.shift()?.(), activeFan: async () => 7 },
      './runtime': { editChoices: async () => saved },
    };
    const { NotificationsProvider } = load<typeof import('./Provider')>(new URL('./Provider.tsx', import.meta.url), (id) => stubs[id], {
      setInterval: (run: () => void) => { timers.add(run); return run; }, clearInterval: (run: () => void) => timers.delete(run),
    });
    const render = async () => { restart(); NotificationsProvider({ children: null }); await setImmediate(); };
    for (const left of [3, 2, 1]) {
      await render();
      await render();
      assert.deepEqual([answers.length, state.loaded, timers.size], [left, left === 1, left === 1 ? 0 : 1]);
      timers.forEach((run) => run());
      await setImmediate();
    }
    await assert.rejects(state.update({}), /not saved/);
    saved = true;
    await state.update({});
  }
});
