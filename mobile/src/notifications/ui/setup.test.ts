/// <reference types="node" />
/** Drive the actual setup route and first-run hooks with native controls stood in (ADR-0031). */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { drawn, hooks, load as run } from '../../../test/compile';
import { testDb } from '../../../test/nodeDb';
import { navigation } from '../../../test/router';
import { backgroundDetail } from './choices';
import { signInCheck } from '../../bandcamp/signInCheck';
import * as gatherSink from '../../state/gatherSink';
import { DEMO_FAN_ID } from '../../demo/fan';
import { saveSignIn } from '../../state/signIn';
import { standingOf } from '../../state/standing';
import * as kv from '../../store/kv';
import { ScheduleError, pageChoices, selected, NO_REMINDERS, type Preferences } from '../types';
import { words } from './copy';
import { copy } from '../../copy';
import { wishlistCopy } from '../../wishlist/copy';
import * as actions from '../../tally/actions';
import { finishSetup, setupFan } from './firstRun';

type Props = {
  onPress?: () => void; disabled?: boolean; children?: unknown; label?: string; kind?: string;
  on?: boolean; detail?: string; href?: string; recover?: () => void; retry?: () => void; toggle?: (on: boolean) => void;
  choosePages?: () => void; value?: unknown; change?: (patch: Partial<Preferences>) => void;
  minimizeBehavior?: string; screenListeners?: (at: { route: { name: string } }) => { focus: () => void };
  setPage?: (id: string, mode: string) => Promise<void>; onMaybeSignedIn?: () => void;
  accessibilityState?: { expanded?: boolean; checked?: boolean }; accessibilityActions?: { name: string }[]; onAccessibilityAction?: () => void;
  p?: Preferences; segments?: { key: string; label: string }[]; onChange?: (value: string | boolean) => void;
};
type Node = { type: string | ((props: Props) => Node | null); props: Props };

function mount(file: string, stubs: Record<string, unknown>, db?: Awaited<ReturnType<typeof testDb>>, nav?: ReturnType<typeof navigation>) {
  const { useState, useRef, restart } = hooks();
  const jsx = (type: unknown, props: Props) => ({ type, props });
  let context: unknown;
  const modules: Record<string, unknown> = {
    react: { createContext: () => 'provider', useContext: () => context, useState, useRef, useEffect: (run: () => void) => run(), useCallback: (run: unknown) => run,
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(), Children: { toArray: (all: unknown) => [all].flat() } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { hairlineWidth: 1 } },
    '@/state/standing': { standingOf },
    '@/state/appState': { useAppState: () => ({ db, gather }) },
    '@/store/kv': kv,
    '@/notifications/ui/choices': { backgroundDetail },
    '@/notifications/ui/copy': { words },
    '@/theme/tokens': { useTokens: () => ({ c: {} }), ripple: () => undefined },
    'react-native-safe-area-context': { useSafeAreaFrame: () => ({ height: 0 }), useSafeAreaInsets: () => ({ bottom: 0, top: 0 }) },
    ...stubs,
  };
  const held = (id: string) => modules[id] ?? modules[id.replace(/^\.\.?\//, (up) => up === './' ? '@/notifications/ui/' : '@/notifications/')];
  const find = (id: string) => { const at = held(id); return at instanceof URL ? run(at, find) : at; };
  const load = (path: string) => run<Record<string, (props?: Props) => Node | null>>(new URL(path, import.meta.url), find, { setTimeout: () => undefined });
  if (nav) {
    let here: ReturnType<typeof nav.screens>[number] | undefined;
    const Stack = ({ pushed }: { pushed?: { name: string }[] }) => ({ type: 'stack', props: { children: nav.screens().map((screen, n) => ({ props: {}, type: () => {
      here = screen;
      if (n > 0 && pushed) assert.ok(pushed.some(({ name }) => name === screen.name), screen.path);
      return screen.path.includes('/notifications') ? load(`../../app/${screen.file}`).default?.() ?? null : null;
    } })) } });
    Object.assign(modules, {
      'expo-router': {
        Stack, router: nav.router, usePathname: () => nav.stack().at(-1), useLocalSearchParams: () => here?.params ?? {},
        useFocusEffect: (run: () => void) => { if (here?.focused ?? true) run(); },
      },
      'expo-router/react-navigation': { useHeaderHeight: () => 0 },
      '@/components/TabStack': { TabStack: Stack },
      '@/components/player/Dock': { useDockClearance: () => 0 },
      '@/components/AccountProfile': { AccountProvider: (props: Props) => jsx('account', props) },
    });
    modules['@/lib/sheet'] = load('../../lib/sheet.ts');
    for (const name of ['Flow', 'Notifications', 'PageScreen']) modules[`@/notifications/ui/${name}`] = load(`./${name}.tsx`);
  }
  const exports = load(file);
  return (props?: Props) => {
    restart();
    return drawn((exports.default ?? exports.FirstRunAsk ?? exports.Pages ?? exports.WishlistReminder ?? exports.Controls)?.(props) ?? null, ({ type, props: { value } }) => {
      if (type === 'provider') context = value;
    });
  };
}

const { keepUpAsk } = copy;
const gather = { identity: { fanId: 7 }, pausedReason: null, initialWalkDone: false };

test('release alerts count selected pages without a visible explanation', () => {
  const render = mount('./Controls.tsx', {});
  let p = NO_REMINDERS;
  for (const [id, count] of [['', '0 pages'], ['1', '1 page'], ['2', '2 pages']]) {
    if (id) p = { ...p, pages: pageChoices(p, id, 'full') };
    const labels = render({ p }).map(({ props }) => props.children);
    assert.ok(labels.includes('Release alerts') && labels.includes(count));
    assert.ok(!labels.includes(words.pageHelp));
  }
});

test('Pages and the album bell tell a saved choice from a failed one, and a Page row says whether it is open', async () => {
  const FlatList = ({ data, renderItem }: { data: object[]; renderItem: (at: object) => Node }) => ({ type: 'list', props: { children: data.map((item) => renderItem({ item })) } });
  for (const [OS, error, text] of [['ios', new ScheduleError(), words.delayed], ['android', new Error(), words.failed]] as const) {
    const said: string[] = [];
    const refuse = () => Promise.reject(error);
    const native = { Platform: { OS }, StyleSheet: {}, Pressable: 'press', Alert: { alert: (line: string) => said.push(line) } };
    const page = mount('./Pages.tsx', {
      'react-native': native, 'react-native-keyboard-controller': { useKeyboardHandler: () => undefined }, '@/notifications/types': { ScheduleError },
      'react-native-reanimated': { FlatList, useSharedValue: () => undefined, useAnimatedStyle: () => undefined, useAnimatedScrollHandler: () => undefined },
      '@/fetcher/sink': { complete: () => true }, '@/state/gather': { useSyncRunning: () => false }, '@/theme/textSize': { SCALE_CAP: {} }, '@/lib/format': { fanInitials: () => 'H' },
      './followed': { pageDetail: () => undefined, selectedFirst: (rows: unknown) => rows }, './pageImages': { useFirstPortraits: () => ({ ready: true }), portrait: () => null },
      './Rows': new URL('./Rows.tsx', import.meta.url), '@/components/SettingsList': new URL('../../components/SettingsList.tsx', import.meta.url),
    });
    const draw = () => page({ list: { rows: [{ id: '9', name: 'Haze' }] }, pages: {}, setPage: refuse } as Props).map(({ props }) => props);
    const row = () => draw().find(({ accessibilityState }) => accessibilityState?.expanded !== undefined);
    assert.deepEqual([row()?.accessibilityState?.expanded, row()?.accessibilityActions?.[0]?.name], [false, OS === 'ios' ? undefined : 'expand']);
    (OS === 'ios' ? row()?.onPress : row()?.onAccessibilityAction)?.();
    assert.equal(row()?.accessibilityState?.expanded, true);
    draw().find(({ accessibilityState }) => accessibilityState?.checked === false)?.onPress?.();
    mount('../../wishlist/Reminder.tsx', {
      'react-native': native, '@/notifications/types': { ScheduleError }, './copy': { wishlistCopy }, './reminders': { eligibleAlbum: () => true, watching: () => false },
      '@/notifications/context': { useNotifications: () => ({ facts: new Map([['a:1', {}]]), preferences: { watches: {} }, watch: refuse }) },
      './membership': { keyOf: () => 'a:1', membershipOf: () => 'on', intentOf: () => null, wishlistLifetime: () => ({ active: () => true }) },
      '@/state/appState': { useRowState: () => ({ standing: 'connected' }) }, '@/player/transport': { storeItemType: () => 'a' },
    })({ release: {} } as Props)[0]?.props.onPress?.();
    await setImmediate();
    assert.deepEqual([said, draw().some(({ children }) => children === text), row()?.accessibilityState?.expanded], [[text], true, text === words.failed]);
  }
});

test('wishlist reminders start off, suggest all albums and remember an explicit choice', () => {
  let p = NO_REMINDERS;
  const render = mount('./Controls.tsx', { '@/components/Segmented': { Segmented: 'modes' } });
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

type Host = {
  permission: string; preferences: Preferences; pausedReason?: string; loaded?: boolean;
  request?: () => Promise<boolean>; update?: (p: Preferences) => Promise<void>;
  /** Set while first-run setup is pending: Android's background answer. */
  setup?: { OS: string; answer: boolean | null | undefined }; covered?: boolean; back?: () => boolean;
};

/** The app opened at `link` with `pushed` over it: the real layout, routes and screens, `host` as phone and store. */
function notifications(host: Host, link: string, ...pushed: string[]) {
  const opened: boolean[] = [];
  const nav = navigation(link, ...pushed);
  if (host.setup) nav.holdFan(true);
  const standalone = !nav.stack().includes('/settings');
  const render = mount(`../../app/${standalone ? 'notifications' : '(tabs)/settings'}/_layout.tsx`, {
    '@/copy': { copy: { settings: {}, keepUpAsk } },
    '@/components/KeepUpAsk': new URL('../../components/KeepUpAsk.tsx', import.meta.url), './WideButton': { WideButton: 'answer' },
    '@/lib/launch': { useLaunchSettled: () => !host.covered },
    'react-native': { Platform: { OS: host.setup?.OS ?? 'ios' }, BackHandler: { addEventListener: (_: string, back: () => boolean) => { host.back = back; } } },
    '@/notifications/ui/firstRun': { finishSetup: async () => { host.setup = undefined; nav.holdFan(); } },
    '@/state/appState': { useAppState: () => ({ settingUp: !!host.setup, gather: { ...gather, pausedReason: host.pausedReason ?? null } }) },
    '@/state/KeepUpProvider': { useKeepUp: () => ({ answer: host.setup ? host.setup.answer : false, on: standalone, allowed: false, setOn: (answer: boolean) => { if (host.setup) host.setup.answer = answer; } }) },
    '@/lib/useNow': { useNow: () => new Date() },
    '@/components/WideButton': { WideButton: 'button' },
    '@/notifications/context': { useNotifications: () => ({ loaded: true, setPage: async () => undefined, ...host }) },
    '@/notifications/types': { NO_REMINDERS, selected, pageChoices, ScheduleError },
    '@/notifications/ui/Controls': { Master: 'master', Controls: 'controls' },
    '@/notifications/ui/systemSettings': { notificationSettings: async (channel: boolean) => opened.push(channel) },
    '@/notifications/ui/Pages': { Pages: 'pages' },
    '@/notifications/ui/pageImages': { usePageList: () => ({}) },
  }, undefined, nav);
  const part = (name: string) => render().find((node) => node.type === name)?.props;
  const master = () => part('master');
  return {
    render, part, master, opened, nav, stack: nav.stack,
    toggle: async (on: boolean) => { master()?.toggle?.(on); await setImmediate(); },
  };
}

test('Settings applies each change at once and keeps the pause switch usable while blocked', async () => {
  let requests = 0;
  const saved: Preferences[] = [];
  const host: Host = {
    permission: 'denied', preferences: { ...NO_REMINDERS, wishlist: 'always' },
    request: async () => { requests++; host.permission = 'granted'; return true; },
    update: async (p) => { saved.push(p); host.preferences = { ...host.preferences, ...p }; },
  };
  const { part, master, toggle, opened } = notifications(host, '/settings/notifications');
  assert.equal(master()?.detail, words.blocked);
  host.permission = 'channel';
  assert.equal(master()?.on, true);
  assert.equal(master()?.detail, words.channel);
  assert.equal(part('controls')?.disabled, true);
  assert.equal(part('button'), undefined);
  await toggle(false);
  assert.equal(master()?.on, false);
  master()?.recover?.();
  host.permission = 'retryable';
  master()?.retry?.();
  await setImmediate();
  assert.equal(master()?.on, false);
  assert.deepEqual(opened, [true]);
  assert.deepEqual(saved.map((p) => p.paused), [true]);
  await toggle(true);
  assert.equal(master()?.detail, words.background);
  assert.equal(part('controls')?.disabled, false);
  assert.deepEqual(saved.map((p) => p.paused), [true, false]);
  assert.equal(requests, 1);
});

test('Pages stay in the Settings stack, and losing permission or the session pops back without a second copy', () => {
  const host: Host = { permission: 'granted', preferences: { ...NO_REMINDERS, wishlist: 'always' } };
  const { part, stack } = notifications(host, '/settings', '/settings/notifications');
  part('controls')?.choosePages?.();
  assert.deepEqual(stack(), ['/settings', '/settings/notifications', '/settings/notifications/pages']);
  assert.ok(part('pages'));
  host.permission = 'denied';
  part('pages');
  assert.deepEqual(stack(), ['/settings', '/settings/notifications']);
  host.permission = 'granted';
  part('controls')?.choosePages?.();
  host.pausedReason = 'logged_out';
  part('pages');
  assert.deepEqual(stack(), ['/settings']);
});

test('a link to setup with none pending opens Notifications over Settings, cold or warm, with no draft to save', () => {
  const host = { permission: 'granted', preferences: { ...NO_REMINDERS, wishlist: 'always' } } as const;
  for (const link of ['/notifications', '/notifications/pages']) {
    for (const under of ['', '/', '/settings/account']) {
      const { render, stack } = under ? notifications(host, under, link) : notifications(host, link);
      assert.ok(!render().some(({ type }) => type === 'button' || type === 'pages'));
      assert.deepEqual(stack().filter((path) => path !== '/settings/account'), ['/settings', '/settings/notifications'], `${under} > ${link}`);
    }
  }
});

test('a cold link to setup Pages returns to setup before the choices load', () => {
  const { render, stack } = notifications({ loaded: false, permission: 'unavailable', preferences: NO_REMINDERS, setup: { OS: 'ios', answer: null } }, '/notifications/pages');
  render();
  assert.deepEqual(stack(), ['/notifications']);
});

test('the tab bar holds still under New releases and Pages, also while the player covers them', () => {
  let front = '(tabs)/settings/notifications/pages';
  const render = mount('../../app/(tabs)/_layout.ios.tsx', {
    'expo-router': { useSegments: () => front.split('/') },
    'expo-router/unstable-native-tabs': { NativeTabs: Object.assign((props: Props) => ({ type: 'tabs', props }), { Trigger: {} }) },
    '@/components/player/MiniPlayer': { playerInAccessory: () => false },
    '@/components/TabStatus': { TabStatusProvider: 'status' }, '@/components/tabGlyphs': { TAB_GLYPHS: {} }, '@/copy': { copy: { views: {} } },
  });
  const tabs = () => render().find(({ type }) => type === 'tabs')?.props;
  for (const [at, behavior] of [[front, 'never'], ['player', 'never'], ['(tabs)/settings/notifications', 'onScrollDown'], ['player', 'onScrollDown']] as const) {
    front = at;
    assert.equal(tabs()?.minimizeBehavior, behavior, at);
  }
  tabs()?.screenListeners?.({ route: { name: 'releases' } }).focus();
  assert.equal(tabs()?.minimizeBehavior, 'never');
});

test('setup waits for the background answer on Android, holds off links and goes when the session does', () => {
  const host: Host = { permission: 'granted', preferences: NO_REMINDERS, setup: { OS: 'android', answer: null } };
  const { render, part, stack, nav } = notifications(host, '/releases');
  assert.deepEqual([part('button'), part('master'), stack()], [undefined, undefined, ['/notifications']]);
  host.setup = { OS: 'android', answer: false };
  assert.ok(part('button'));
  nav.router.navigate('/settings');
  assert.deepEqual(stack(), ['/notifications']);
  host.pausedReason = 'logged_out';
  nav.holdFan();
  render();
  assert.deepEqual(stack(), ['/']);
});

test('setup asks the background question in its own screen, once uncovered, and the first answer stands', () => {
  for (const choice of [keepUpAsk.yes, keepUpAsk.no, 'back']) {
    const setup: NonNullable<Host['setup']> = { OS: 'android', answer: undefined };
    const host: Host = { permission: 'granted', preferences: NO_REMINDERS, setup, covered: true };
    const { render, part, stack } = notifications(host, '/');
    const answers = () => render().filter(({ type }) => type === 'answer').map(({ props }) => props);
    // Back answers nothing while the question is still to be read or under the launch cover.
    for (const change of [{}, { covered: false }, { covered: true }] as const) {
      Object.assign(host, change);
      if (host.covered && 'covered' in change) setup.answer = null;
      assert.deepEqual([answers().length, host.back?.(), !!setup.answer, stack()], [0, true, false, ['/notifications']]);
    }
    host.covered = false;
    const shown = answers();
    assert.deepEqual(shown.map(({ label }) => label), [keepUpAsk.yes, keepUpAsk.no]);
    assert.equal(part('master'), undefined);
    const back = host.back;
    if (choice !== 'back') shown.find(({ label }) => label === choice)?.onPress?.();
    assert.equal(back?.(), true);
    assert.equal(setup.answer, choice === keepUpAsk.yes);
    assert.ok(answers().length === 0 && part('master'));
    assert.deepEqual(stack(), ['/notifications']);
  }
});

test('only confirming a nonempty draft activates notifications and all exits reach Feed', async () => {
  for (const action of ['empty', 'pause', 'clear', 'confirm', 'denied', 'restore', 'retry', 'pages', 'dismiss', 'back', 'unread', 'expired']) {
    let requests = 0, expired = action === 'expired';
    const saved: Preferences[] = [];
    const untouched = action === 'empty' || action === 'unread';
    const host: Host = {
      loaded: action !== 'unread', setup: { OS: 'ios', answer: null }, permission: 'undetermined', preferences: NO_REMINDERS,
      request: async () => {
        requests++;
        host.permission = action === 'denied' || action === 'restore' ? 'denied' : action === 'dismiss' && requests === 1 ? 'retryable' : 'granted';
        return host.permission === 'granted';
      },
      update: async (p) => {
        if (expired) { expired = false; throw new Error('not saved'); }
        saved.push(p);
        host.preferences = { ...host.preferences, ...p };
        if (action === 'retry') throw new ScheduleError();
      },
    };
    const { render, part, master, toggle, opened, stack } = notifications(host, '/');
    const buttons = () => render().filter((n) => n.type === 'button').map((n) => n.props.label);
    assert.deepEqual(buttons(), ['Continue']);
    part('controls')?.change?.({ frequency: 'daily' });
    assert.equal(requests, 0);
    if (!untouched) {
      await toggle(true);
      assert.equal(requests, 1);
      assert.deepEqual(buttons(), ['Continue']);
      if (action === 'pages') {
        part('controls')?.choosePages?.();
        assert.deepEqual(stack(), ['/notifications', '/notifications/pages']);
        await part('pages')?.setPage?.('42', 'full');
        host.permission = 'denied';
        render();
        assert.deepEqual(stack(), ['/notifications']);
        assert.equal(master()?.on, true);
        master()?.recover?.();
        assert.deepEqual(opened, [false]);
        host.permission = 'granted';
        assert.equal(master()?.detail, words.backgroundRestricted);
      } else {
        if (action === 'restore' || action === 'denied') {
          if (action === 'restore') master()?.toggle?.(true);
          else master()?.recover?.();
          assert.deepEqual(opened, [false]);
          assert.equal(master()?.on, false);
          host.permission = 'granted';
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
    const confirm = ['confirm', 'restore', 'retry', 'pages', 'dismiss', 'expired'].includes(action);
    assert.deepEqual(buttons(), [confirm || action === 'back' ? 'Done' : 'Continue']);
    assert.equal(saved.length, 0);
    assert.ok(!part('button')?.disabled);
    if (action === 'back') host.back?.();
    else part('button')?.onPress?.();
    await setImmediate();
    if (action === 'retry' || action === 'expired') {
      assert.deepEqual(stack(), ['/notifications']);
      assert.deepEqual(buttons(), [action === 'retry' ? 'Continue' : 'Done']);
      part('button')?.onPress?.();
      await setImmediate();
    }
    assert.equal(requests, untouched ? 0 : action === 'dismiss' ? 2 : 1);
    assert.deepEqual(stack(), ['/']);
    assert.equal(saved.length, confirm ? 1 : 0);
    const [first] = saved;
    if (action === 'pages') assert.deepEqual([first?.pages['42'], first?.frequency], ['full', 'off']);
    else if (confirm) {
      assert.deepEqual([first?.frequency, first?.weekday, first?.minute], ['weekly', 2, 480]);
      assert.deepEqual([first?.friday, first?.fridayDay, first?.fridayMinute], [true, 6, 840]);
    }
  }
});

/** The questions over the app, `at` as the phone and where the Fan stands. The usage sheet opens by its route. */
async function questions(t: TestContext, at: { OS: string; path: string; answer: boolean | null; loaded: boolean; settingUp?: boolean }) {
  const db = await testDb(t);
  const shown: number[] = [];
  let changed = (_state: string) => {};
  const render = mount('../../components/FirstRunAsk.tsx', {
    'react-native': { Platform: at, AppState: { addEventListener: (_: string, fn: typeof changed) => { changed = fn; } } },
    'expo-router': { usePathname: () => at.path, router: { push: (route: string) => { at.path = route; } } },
    '@/state/KeepUpProvider': { useKeepUp: () => at }, './KeepUpAsk': { KeepUpAsk: 'background' },
    '@/tally/Sharing': { useSharing: () => ({ canSend: true, loaded: at.loaded }) }, '@/tally/tally': { usageAskDue: () => at.loaded },
    '@/notifications/ui/firstVisit': { showFeedFor: (fan: number) => shown.push(fan) },
    '@/state/appState': { useAppState: () => ({ db, gather, settingUp: at.settingUp }) },
  }, db);
  return {
    render, shown, settle: async () => { render(); await setImmediate(); },
    revisit: () => ['background', 'active'].forEach((state) => changed(state)),
  };
}

test('Usage waits through Connect, background consent, setup and permission until another visit', async (t) => {
  const at = { OS: 'android', path: '/connect', answer: null as boolean | null, loaded: true, settingUp: true };
  const { render, settle, revisit } = await questions(t, at);
  assert.equal(render().length, 0);
  at.path = '/notifications';
  assert.equal(render().length, 0);
  at.answer = false;
  assert.equal(render().length, 0);
  revisit();
  Object.assign(at, { path: '/', settingUp: false });
  await settle();
  assert.equal(at.path, '/');
  revisit();
  await settle();
  assert.equal(at.path, '/usage');
});

test('an upgrading Fan only sees the invitation on return from the Usage question', async (t) => {
  const at = { OS: 'ios', path: '/', answer: true, loaded: false };
  const { render, shown, settle } = await questions(t, at);
  await settle();
  render();
  at.loaded = true;
  await settle();
  assert.equal(at.path, '/usage');
  render();
  assert.deepEqual(shown, []);
  at.path = '/';
  await settle();
  render();
  assert.deepEqual(shown, [7]);
});

test('the first screen reveals portraits together, with a deadline for missing responses', () => {
  let timeout: (() => void) | undefined;
  let shown = false;
  const react = { useState: () => [shown, () => { shown = true; }], useRef: (current: unknown) => ({ current }), useEffect: (run: () => void) => run() };
  const exports = run<typeof import('./pageImages')>(new URL('./pageImages.ts', import.meta.url), (id) => id === 'react' && react, {
    setTimeout: (callback: () => void, ms: number) => {
      assert.ok(ms > 0 && ms < 500);
      timeout = callback;
    },
  });
  const rows = [null, 11, 12, 13].map((imageId, i) => ({ id: String(i), imageId }));
  const first = exports.useFirstPortraits(rows, 3);
  for (const id of ['1', '1', '3']) first.finish(id);
  assert.equal(shown, false);
  first.finish('2');
  assert.equal(shown, true);
  shown = false;
  timeout?.();
  assert.equal(shown, true);
  assert.equal(exports.useFirstPortraits(rows, 3).ready, true);
});

test('a first sign-in lands on setup alone until it is finished, and signing in again returns to the screen that asked', async (t) => {
  const db = await testDb(t);
  const signIn = async (identity: object | null, link: string, ...pushed: string[]) => {
    const nav = navigation(link, ...pushed);
    if (identity) nav.holdFan();
    await new Promise<void>((done) => {
      const app = {
        db, gather: { identity }, session: { probeIdentity: async () => ({ kind: 'ok', value: { fanId: 7, username: 'night' } }) },
        setGather: () => { nav.holdFan(setupFan() === 7); done(); }, invalidate: () => undefined, runGather: async () => undefined,
      };
      mount('../../app/connect.tsx', {
        'react-native': { Platform: { OS: 'ios' }, StyleSheet: {}, AppState: { addEventListener: () => ({ remove: () => undefined }) } },
        '@/copy': { copy: { connect: {} } }, '@/bandcamp/signInCheck': { signInCheck }, '@/bandcamp/SignInWebView': { SignInWebView: 'page' },
        '@/state/appState': { useAppState: () => app }, '@/state/gatherSink': gatherSink, '@/state/signIn': { saveSignIn }, '@/notifications/ui/firstRun': { setupFan },
        '@/tally/actions': actions, '@/tally/Sharing': { useSharing: () => ({ track: () => undefined }) },
        '@/theme/tokens': { useTokens: () => ({ c: {}, type: {} }), ripple: () => undefined },
      }, db, nav)().find(({ type }) => type === 'page')?.props.onMaybeSignedIn?.();
    });
    return nav.stack();
  };
  for (const [held, link, ...pushed] of [[null, '/welcome', '/connect'], [null, '/connect'], [{ fanId: DEMO_FAN_ID }, '/settings/account', '/connect']] as const) {
    await kv.writeKv(db, kv.IDENTITY_KEY, held);
    assert.deepEqual(await signIn(held, link, ...pushed), ['/notifications'], link);
  }
  // The session ended before setup did, or a link opened Connect over it.
  for (const under of ['/settings/account', '/notifications']) assert.deepEqual(await signIn({ fanId: 7 }, under, '/connect'), ['/notifications']);
  await finishSetup(db);
  assert.deepEqual(await signIn({ fanId: 7 }, '/settings/account', '/connect'), ['/settings', '/settings/account']);
});
