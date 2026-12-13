/// <reference types="node" />
/** Drive the actual setup route and first-run hooks with native controls and navigation stood in (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { compile } from '../../../test/compile';
import { testDb } from '../../../test/nodeDb';
import { standingOf } from '../../state/standing';
import * as kv from '../../store/kv';
import { ScheduleError, selected, NO_REMINDERS, type Preferences } from '../types';
import { words } from './copy';
import { offerSetup, takeSetup } from './firstRun';

type Props = {
  onPress?: () => void; disabled?: boolean; children?: unknown; label?: string; kind?: string;
  change: (patch: Partial<Preferences>) => void;
};
type Node = { type: string | ((props: Props) => Node | null); props: Props };

function mount(file: string, stubs: Record<string, unknown>) {
  const values: unknown[] = [];
  let i = 0;
  const useState = (first: unknown) => {
    const n = i++;
    if (!(n in values)) values[n] = first;
    return [values[n], (next: unknown) => { values[n] = typeof next === 'function' ? next(values[n]) : next; }];
  };
  const jsx = (type: unknown, props: Props) => ({ type, props });
  const modules: Record<string, unknown> = {
    react: { useState, useRef: (current: unknown) => ({ current }), useEffect: (run: () => void) => run() },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/state/standing': { standingOf },
    '@/theme/tokens': { useTokens: () => ({ c: {} }), ripple: () => undefined },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0, top: 0 }) },
    ...stubs,
  };
  const exports = {} as Record<string, () => Node>;
  compile(new URL(file, import.meta.url)).runInNewContext({ exports, require: (id: string) => modules[id] ?? {} });
  const walk = (node: Node | null): Node[] => {
    if (!node?.props) return [];
    if (typeof node.type === 'function') return walk(node.type(node.props));
    return [node, ...([node.props.children].flat() as Node[]).flatMap(walk)];
  };
  return () => {
    i = 0;
    return walk((exports.default ?? exports.FirstRunAsk)?.() ?? null);
  };
}

const gather = { identity: { fanId: 7 }, pausedReason: null, initialWalkDone: false };

test('only confirming a nonempty draft activates notifications and all exits reach Feed', async () => {
  for (const action of ['empty', 'skip', 'clear', 'confirm', 'denied', 'retry']) {
    const saved: Preferences[] = [];
    const exits: string[] = [];
    const render = mount('../../app/notifications.tsx', {
      'react-native': { Platform: { OS: 'ios' }, Pressable: 'press' },
      'expo-router': { useLocalSearchParams: () => ({ setup: '1' }), router: { dismissTo: (path: string) => exits.push(path) } },
      '@/state/appState': { useAppState: () => ({ gather }) },
      '@/state/KeepUpProvider': { useKeepUp: () => ({ on: true }) },
      '@/lib/useNow': { useNow: () => new Date() },
      '@/components/WideButton': { WideButton: 'button' },
      '@/notifications/context': { useNotifications: () => ({
        loaded: true, permission: action === 'denied' ? 'denied' : 'undetermined', update: async (p: Preferences) => {
          saved.push(p);
          if (action === 'retry') throw new ScheduleError();
        },
      }) },
      '@/notifications/types': { NO_REMINDERS, selected, ScheduleError },
      '@/notifications/ui/copy': { words },
      '@/notifications/ui/Controls': { Controls: 'controls' },
      'expo-status-bar': {},
    });
    const part = (name: string) => render().find((node) => node.type === name)?.props;
    const primary = action === 'denied' ? words.save : words.confirm;
    assert.deepEqual(render().filter((n) => n.type === 'button').map((n) => n.props.label), [primary, words.skip]);
    assert.equal(part('button')?.disabled, true);
    if (action !== 'empty') {
      part('controls')?.change({ frequency: 'weekly', weekday: 2, minute: 480 });
      part('controls')?.change({ friday: true, fridayMinute: 840 });
      assert.equal(part('button')?.disabled, false);
      if (action === 'clear') {
        part('controls')?.change({ frequency: 'off', friday: false });
        assert.equal(part('button')?.disabled, true);
        part('button')?.onPress?.();
      }
    }
    assert.equal(saved.length, 0);
    const confirm = action === 'confirm' || action === 'retry' || action === 'denied';
    render().find((n) => n.props.label === (confirm ? primary : words.skip))?.props.onPress?.();
    await setImmediate();
    if (action === 'retry') {
      assert.deepEqual(exits, []);
      assert.deepEqual(render().filter((n) => n.type === 'button').map((n) => n.props.label), [words.retry, words.continue]);
      render().find((n) => n.props.label === words.continue)?.props.onPress?.();
    }
    assert.deepEqual(exits, ['/']);
    assert.equal(saved.length, confirm ? 1 : 0);
    if (confirm) {
      const first = saved[0];
      assert.deepEqual([first?.frequency, first?.weekday, first?.minute, first?.friday, first?.fridayMinute], ['weekly', 2, 480, true, 840]);
    }
  }
});

test('Usage waits through Connect, background consent, setup and permission until another visit', async (t) => {
  const db = await testDb(t);
  await offerSetup(db, 7);
  const routes: string[] = [];
  let path = '/connect';
  let answer: boolean | null = null;
  let changed = (_state: string) => {};
  const render = mount('../../components/FirstRunAsk.tsx', {
    'react-native': { Platform: { OS: 'android' }, AppState: { addEventListener: (_: string, fn: typeof changed) => { changed = fn; } } },
    'expo-router': { usePathname: () => path, router: { push: (route: string) => routes.push(route) } },
    '@/state/appState': { useAppState: () => ({ db, gather }) },
    '@/state/KeepUpProvider': { useKeepUp: () => ({ answer }) },
    '@/store/kv': kv,
    '@/tally/Sharing': { useSharing: () => ({}) },
    '@/tally/tally': { usageAskDue: () => true },
    '@/notifications/ui/firstRun': { takeSetup },
    './KeepUpAsk': { KeepUpAsk: 'background' },
  });
  assert.equal(render().length, 0);
  path = '/';
  assert.equal(render()[0]?.type, 'background');
  await setImmediate();
  assert.deepEqual(routes, []);
  answer = false;
  render();
  await setImmediate();
  path = '/notifications';
  render();
  changed('background');
  changed('active');
  path = '/';
  render();
  await setImmediate();
  assert.deepEqual(routes, ['/notifications?setup=1']);
  changed('background');
  changed('active');
  render();
  await setImmediate();
  assert.deepEqual(routes, ['/notifications?setup=1', '/usage']);
});
