/// <reference types="node" />
/** Drive the actual setup route and first-run hooks with native controls and navigation stood in (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { compile } from '../../../test/compile';
import { testDb } from '../../../test/nodeDb';
import { onboardingSpace } from '../../theme/textSize';
import { standingOf } from '../../state/standing';
import * as kv from '../../store/kv';
import { ScheduleError, pageChoices, selected, NO_REMINDERS, type Preferences } from '../types';
import { words } from './copy';
import { offerSetup, takeSetup } from './firstRun';

type Props = {
  onPress?: () => void; disabled?: boolean; children?: unknown; label?: string; kind?: string;
  choosePages?: () => void;
  setPage?: (id: string, mode: string) => Promise<void>;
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
    '@/theme/textSize': { onboardingSpace },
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
  for (const action of ['empty', 'pause', 'clear', 'confirm', 'denied', 'retry', 'pages']) {
    let requests = 0;
    let permission = 'undetermined';
    const saved: Preferences[] = [];
    const exits: string[] = [];
    const render = mount('../../app/notifications.tsx', {
      'react-native': { Platform: { OS: 'ios' }, Pressable: 'press', useWindowDimensions: () => ({ height: 800, width: 390, fontScale: 1 }) },
      'expo-router': { useLocalSearchParams: () => ({ setup: '1' }), router: { dismissTo: (path: string) => exits.push(path) } },
      '@/state/appState': { useAppState: () => ({ gather }) },
      '@/state/KeepUpProvider': { useKeepUp: () => ({ on: true }) },
      '@/lib/useNow': { useNow: () => new Date() },
      '@/components/WideButton': { WideButton: 'button' },
      '@/notifications/context': { useNotifications: () => ({
        loaded: true, permission, request: async () => {
          requests++;
          permission = action === 'denied' ? 'denied' : 'granted';
        }, update: async (p: Preferences) => {
          saved.push(p);
          if (action === 'retry') throw new ScheduleError();
        },
      }) },
      '@/notifications/types': { NO_REMINDERS, selected, pageChoices, ScheduleError },
      '@/notifications/ui/copy': { words },
      '@/notifications/ui/Controls': { Controls: 'controls' },
      '@/notifications/ui/Pages': { Pages: 'pages' },
      '@/notifications/ui/pageImages': { usePageList: () => ({}) },
      'expo-status-bar': {},
    });
    const part = (name: string) => render().find((node) => node.type === name)?.props;
    const buttons = () => render().filter((n) => n.type === 'button').map((n) => n.props.label);
    assert.deepEqual(buttons(), [words.continue]);
    part('controls')?.change({ frequency: 'daily' });
    assert.equal(requests, 0);
    if (action !== 'empty') {
      part('press')?.onPress?.();
      await setImmediate();
      assert.equal(requests, 1);
      assert.deepEqual(buttons(), [words.continue]);
      if (action === 'pages') {
        part('controls')?.choosePages?.();
        await part('pages')?.setPage?.('42', 'full');
      } else {
        part('controls')?.change({ frequency: 'weekly', weekday: 2, minute: 480 });
        part('controls')?.change({ friday: true, fridayDay: 6, fridayMinute: 840 });
        if (action === 'clear') part('controls')?.change({ frequency: 'off', friday: false });
        if (action === 'pause') part('press')?.onPress?.();
      }
    }
    const confirm = ['confirm', 'retry', 'pages'].includes(action);
    assert.deepEqual(buttons(), [confirm ? words.confirm : words.continue]);
    assert.equal(saved.length, 0);
    part('button')?.onPress?.();
    await setImmediate();
    if (action === 'retry') {
      assert.deepEqual(exits, []);
      assert.deepEqual(buttons(), [words.continue]);
      part('button')?.onPress?.();
    }
    assert.equal(requests, action === 'empty' ? 0 : 1);
    assert.deepEqual(exits, ['/']);
    assert.equal(saved.length, confirm ? 1 : 0);
    if (action === 'pages') {
      assert.equal(saved[0]?.pages['42'], 'full');
      assert.equal(saved[0].frequency, 'off');
    } else if (confirm) {
      const first = saved[0];
      assert.equal(first?.fridayDay, 6);
      assert.deepEqual([first.frequency, first.weekday, first.minute, first.friday, first.fridayMinute], ['weekly', 2, 480, true, 840]);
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

test('the first screen reveals portraits together, with a deadline for missing responses', () => {
  let timeout: (() => void) | undefined;
  let shown = false;
  const modules: Record<string, unknown> = {
    react: {
      useState: () => [shown, () => { shown = true; }],
      useRef: (current: unknown) => ({ current }),
      useEffect: (run: () => void) => run(),
    },
  };
  const exports = {} as typeof import('./pageImages');
  compile(new URL('./pageImages.ts', import.meta.url)).runInNewContext({
    exports, require: (id: string) => modules[id] ?? {},
    setTimeout: (callback: () => void, ms: number) => {
      assert.ok(ms > 0 && ms < 500);
      timeout = callback;
    },
  });
  const rows = [null, 11, 12, 13].map((imageId, i) => ({ id: String(i), imageId }));
  const first = exports.useFirstPortraits(rows, 3);
  first.finish('1');
  first.finish('1');
  first.finish('3');
  assert.equal(shown, false);
  first.finish('2');
  assert.equal(shown, true);
  shown = false;
  timeout?.();
  assert.equal(shown, true);
  assert.equal(exports.useFirstPortraits(rows, 3).ready, true);
});
