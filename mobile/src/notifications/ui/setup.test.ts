/// <reference types="node" />
/** Drive the actual setup route and first-run hooks with native controls and navigation stood in (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { compile } from '../../../test/compile';
import { testDb } from '../../../test/nodeDb';
import { backgroundDetail } from './choices';
import { standingOf } from '../../state/standing';
import * as kv from '../../store/kv';
import { ScheduleError, pageChoices, selected, NO_REMINDERS, type Preferences } from '../types';
import { words } from './copy';
import { offerSetup, takeSetup } from './firstRun';

type Props = {
  onPress?: () => void; disabled?: boolean; children?: unknown; label?: string; kind?: string;
  on?: boolean; detail?: string; href?: string; recover?: () => void; retry?: () => void; toggle?: (on: boolean) => void;
  choosePages?: () => void; value?: unknown;
  setPage?: (id: string, mode: string) => Promise<void>;
  change?: (patch: Partial<Preferences>) => void;
  p?: Preferences; segments?: { key: string; label: string }[]; onChange?: (value: string | boolean) => void;
};
type Node = { type: string | ((props: Props) => Node | null); props: Props };

function mount(file: string, stubs: Record<string, unknown>, db?: Awaited<ReturnType<typeof testDb>>) {
  const values: unknown[] = [];
  let i = 0;
  const useState = (first: unknown) => {
    const n = i++;
    if (!(n in values)) values[n] = first;
    return [values[n], (next: unknown) => { values[n] = typeof next === 'function' ? next(values[n]) : next; }];
  };
  const jsx = (type: unknown, props: Props) => ({ type, props });
  let context: unknown;
  const modules: Record<string, unknown> = {
    react: { createContext: () => 'provider', useContext: () => context, useState, useRef: (current: unknown) => useState({ current })[0], useEffect: (run: () => void) => run() },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/state/standing': { standingOf },
    '@/state/appState': { useAppState: () => ({ db, gather }) },
    '@/notifications/ui/firstRun': { takeSetup },
    '@/store/kv': kv,
    '@/notifications/ui/choices': { backgroundDetail },
    './copy': { words },
    '@/theme/tokens': { useTokens: () => ({ c: {} }), ripple: () => undefined },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0, top: 0 }) },
    ...stubs,
  };
  function load(path: string) {
    const exports = {} as Record<string, (props?: Props) => Node>;
    compile(new URL(path, import.meta.url)).runInNewContext({ exports, require: (id: string) => modules[id] ?? {} });
    return exports;
  }
  if (file.endsWith('_layout.tsx')) {
    modules['../types'] = modules['@/notifications/types'];
    modules['../context'] = modules['@/notifications/context'];
    modules['./pageImages'] = modules['@/notifications/ui/pageImages'];
    modules['@/notifications/ui/Flow'] = load('./Flow.tsx');
    const index = load('./../../app/notifications/index.tsx');
    const pages = load('./../../app/notifications/pages.tsx');
    Object.assign(modules['expo-router'] as object, { Stack: () => jsx('stack', { children: [index.default?.(), pages.default?.()] }) });
  }
  const exports = load(file);
  const walk = (node: Node | null): Node[] => {
    if (!node?.props) return [];
    if (node.type === 'provider') context = node.props.value;
    if (typeof node.type === 'function') return walk(node.type(node.props));
    return [node, ...([node.props.children].flat() as Node[]).flatMap(walk)];
  };
  return (props?: Props) => {
    i = 0;
    return walk((exports.default ?? exports.FirstRunAsk ?? exports.Controls)?.(props) ?? null);
  };
}

const gather = { identity: { fanId: 7 }, pausedReason: null, initialWalkDone: false };

test('release alerts count selected pages without a visible explanation', () => {
  const render = mount('./Controls.tsx', {
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { hairlineWidth: 1 } },
  });
  let p = NO_REMINDERS;
  for (const [id, count] of [['', '0 pages'], ['1', '1 page'], ['2', '2 pages']]) {
    if (id) p = { ...p, pages: pageChoices(p, id, 'full') };
    const labels = render({ p }).map(({ props }) => props.children);
    assert.ok(labels.includes('Release alerts') && labels.includes(count));
    assert.ok(!labels.includes(words.pageHelp));
  }
});

test('wishlist reminders start off, suggest all albums and remember an explicit choice', () => {
  let p = NO_REMINDERS;
  const render = mount('./Controls.tsx', {
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { hairlineWidth: 1 } },
    '@/components/Segmented': { Segmented: 'modes' },
  });
  const controls = () => render({ p, change: (patch) => { p = { ...p, ...patch }; } });
  const toggle = () => controls().find(({ props }) => props.label === words.wishlist)?.props;
  const modes = () => controls().find(({ type }) => type === 'modes')?.props;
  assert.equal(toggle()?.value, false);
  toggle()?.onChange?.(true);
  assert.deepEqual([p.wishlist, modes()?.value], ['always', 'always']);
  assert.deepEqual(Array.from(modes()?.segments ?? [], (s) => [s.key, s.label]), [['always', words.always], ['ask', words.ask]]);
  modes()?.onChange?.('ask');
  toggle()?.onChange?.(false);
  assert.equal(p.wishlist, 'off');
  toggle()?.onChange?.(true);
  assert.deepEqual([p.wishlist, modes()?.value], ['ask', 'ask']);
});

test('only confirming a nonempty draft activates notifications and all exits reach Feed', async () => {
  for (const action of ['empty', 'pause', 'clear', 'confirm', 'denied', 'restore', 'retry', 'pages', 'dismiss', 'settings']) {
    let requests = 0;
    const setup = action !== 'settings';
    let permission = setup ? 'undetermined' : 'channel';
    let preferences: Preferences = setup ? NO_REMINDERS : { ...NO_REMINDERS, wishlist: 'always' };
    const settings: boolean[] = [];
    const saved: Preferences[] = [];
    const exits: string[] = [];
    const pushes: string[] = [];
    const render = mount('../../app/notifications/_layout.tsx', {
      'react-native': { Platform: { OS: 'ios' } },
      'expo-router': { Redirect: 'redirect', usePathname: () => '/notifications', useLocalSearchParams: () => setup ? { setup: '1' } : {}, router: { push: (path: string) => pushes.push(path), dismissTo: (path: string) => exits.push(path) } },
      '@/state/KeepUpProvider': { useKeepUp: () => ({ answer: setup, on: setup, allowed: false }) },
      '@/lib/useNow': { useNow: () => new Date() },
      '@/components/WideButton': { WideButton: 'button' },
      '@/notifications/context': { useNotifications: () => ({
        loaded: true, permission, preferences, request: async () => {
          requests++;
          permission = action === 'denied' || action === 'restore' ? 'denied' : action === 'dismiss' && requests === 1 ? 'retryable' : 'granted';
          return permission === 'granted';
        }, update: async (p: Preferences) => {
          saved.push(p);
          preferences = { ...preferences, ...p };
          if (action === 'retry') throw new ScheduleError();
        },
      }) },
      '@/notifications/types': { NO_REMINDERS, selected, pageChoices, ScheduleError },
      '@/notifications/ui/copy': { words },
      '@/notifications/ui/Controls': { Master: 'master', Controls: 'controls' },
      '@/notifications/ui/systemSettings': { notificationSettings: async (channel: boolean) => settings.push(channel) },
      '@/notifications/ui/Pages': { Pages: 'pages' },
      '@/notifications/ui/pageImages': { usePageList: () => ({}) },
      'expo-status-bar': {},
    });
    const part = (name: string) => render().find((node) => node.type === name)?.props;
    const master = () => part('master');
    const toggleMaster = async (on: boolean) => { master()?.toggle?.(on); await setImmediate(); };
    if (!setup) {
      assert.equal(master()?.on, true);
      assert.equal(master()?.detail, words.channel);
      await toggleMaster(false);
      assert.equal(master()?.on, false);
      master()?.recover?.();
      permission = 'retryable';
      master()?.retry?.();
      await setImmediate();
      assert.equal(master()?.on, false);
      assert.deepEqual(settings, [true]);
      assert.deepEqual(saved.map((p) => p.paused), [true]);
      await toggleMaster(true);
      assert.equal(master()?.detail, words.background);
      assert.deepEqual(saved.map((p) => p.paused), [true, false]);
      assert.equal(requests, 1);
      continue;
    }
    const buttons = () => render().filter((n) => n.type === 'button').map((n) => n.props.label);
    assert.deepEqual(buttons(), [words.continue]);
    part('controls')?.change?.({ frequency: 'daily' });
    assert.equal(requests, 0);
    if (action !== 'empty') {
      await toggleMaster(true);
      assert.equal(requests, 1);
      assert.deepEqual(buttons(), [words.continue]);
      if (action === 'pages') {
        part('controls')?.choosePages?.();
        assert.deepEqual(pushes, ['/notifications/pages?setup=1']);
        await part('pages')?.setPage?.('42', 'full');
        permission = 'denied';
        assert.equal(part('redirect')?.href, '/notifications?setup=1');
        assert.equal(master()?.on, true);
        master()?.recover?.();
        assert.deepEqual(settings, [false]);
        permission = 'granted';
        assert.equal(master()?.detail, words.backgroundRestricted);
      } else {
        if (action === 'restore' || action === 'denied') {
          if (action === 'restore') master()?.toggle?.(true);
          else master()?.recover?.();
          assert.deepEqual(settings, [false]);
          assert.equal(master()?.on, false);
          permission = 'granted';
          render();
          assert.equal(master()?.on, action === 'restore');
        }
        if (action === 'dismiss') {
          assert.equal(master()?.detail, words.retry);
          assert.equal(master()?.recover, undefined);
          master()?.retry?.();
          await setImmediate();
        }
        part('controls')?.change?.({ frequency: 'weekly', weekday: 2, minute: 480 });
        part('controls')?.change?.({ friday: true, fridayDay: 6, fridayMinute: 840 });
        if (action === 'clear') part('controls')?.change?.({ frequency: 'off', friday: false });
        if (action === 'pause') master()?.toggle?.(false);
      }
    }
    const confirm = ['confirm', 'restore', 'retry', 'pages', 'dismiss'].includes(action);
    assert.deepEqual(buttons(), [confirm ? words.confirm : words.continue]);
    assert.equal(saved.length, 0);
    part('button')?.onPress?.();
    await setImmediate();
    if (action === 'retry') {
      assert.deepEqual(exits, []);
      assert.deepEqual(buttons(), [words.continue]);
      part('button')?.onPress?.();
    }
    assert.equal(requests, action === 'empty' ? 0 : action === 'dismiss' ? 2 : 1);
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

async function settle(render: () => Node[]) { render(); await setImmediate(); }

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
    '@/state/KeepUpProvider': { useKeepUp: () => ({ answer }) },
    '@/tally/Sharing': { useSharing: () => ({ canSend: true, loaded: true }) },
    '@/tally/tally': { usageAskDue: () => true },
    './KeepUpAsk': { KeepUpAsk: 'background' },
  }, db);
  assert.equal(render().length, 0);
  path = '/';
  assert.equal(render()[0]?.type, 'background');
  await setImmediate();
  assert.deepEqual(routes, []);
  answer = false;
  await settle(render);
  path = '/notifications';
  render();
  changed('background');
  changed('active');
  path = '/';
  await settle(render);
  assert.deepEqual(routes, ['/notifications?setup=1']);
  changed('background');
  changed('active');
  await settle(render);
  assert.deepEqual(routes, ['/notifications?setup=1', '/usage']);
});

test('an upgrading Fan only sees the invitation on return from the Usage question', async (t) => {
  const db = await testDb(t);
  let path = '/';
  let loaded = false;
  const shown: number[] = [];
  const render = mount('../../components/FirstRunAsk.tsx', {
    'react-native': { Platform: { OS: 'ios' } },
    'expo-router': { usePathname: () => path, router: { push: (route: string) => { path = route; } } },
    '@/state/KeepUpProvider': { useKeepUp: () => ({ answer: true }) },
    '@/tally/Sharing': { useSharing: () => ({ canSend: true, loaded }) },
    '@/tally/tally': { usageAskDue: () => loaded },
    '@/notifications/ui/firstVisit': { showFeedFor: (fan: number) => shown.push(fan) },
  }, db);
  await settle(render);
  render();
  loaded = true;
  await settle(render);
  assert.equal(path, '/usage');
  render();
  assert.deepEqual(shown, []);
  path = '/';
  await settle(render);
  render();
  assert.deepEqual(shown, [7]);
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
