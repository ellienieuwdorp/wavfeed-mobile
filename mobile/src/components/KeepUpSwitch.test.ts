/// <reference types="node" />
/** The real switch, ask, dialog, provider and store over stood-in hooks and native modules: Android's answers, old and new, the usage sheet after them, and an iPhone that refuses wakes. */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { drawn as elements, hooks, load as run } from '../../test/compile';
import { testDb } from '../../test/nodeDb';
import { copy } from '../copy';
import { standingOf } from '../state/standing';
import * as kv from '../store/kv';

type Props = { label?: string; onRequestClose?: () => void; sub?: string; onPress?: () => void; onClick?: () => void; onDismissRequest?: () => void; onChange?: (on: boolean) => void; children?: unknown; value?: unknown };
type Element = { type: unknown; props: Props };

type Loaded = { wakesAllowed: () => Promise<boolean>; KeepUpProvider: unknown; KeepUpSwitch: unknown; FirstRunAsk: unknown };
const load = (file: string, stubs: Record<string, unknown>) => run<Loaded>(new URL(file, import.meta.url), (id) => stubs[id]);

/** One launch over what `db` holds, at the first-run question or at Settings' switch. */
async function phone(OS: 'ios' | 'android', db: SQLiteDatabase, screen: 'ask' | 'settings' = 'ask', native: object | null = null, start: { path?: string; settingUp?: boolean; loaded?: boolean } = {}) {
  const seen = { settingsOpened: 0, path: '/', feed: false, fan: true, wakes: false, settingUp: false, loaded: true, ...start };
  const listeners = new Set<(state: string) => void>();
  const { restart, ...react } = hooks();
  let context: unknown;
  const app = { useAppState: () => ({ db, settingUp: seen.settingUp, gather: { identity: seen.fan ? { fanId: 12 } : null, initialWalkDone: false, pausedReason: null } }) };
  const stubs: Record<string, unknown> = {
    react: {
      ...react, useRef: (current: unknown) => ({ current }), useCallback: (fn: unknown) => fn, useMemo: (make: () => unknown) => make(), useContext: () => context,
      createContext: () => ({ Provider: ({ value, children }: Props) => { context = value; return children; } }),
    },
    './WideButton': { WideButton: 'button' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({}) },
    'react-native': { Modal: 'Modal', Platform: { OS }, AppState: { addEventListener: (_: string, heard: (state: string) => void) => { listeners.add(heard); return { remove: () => listeners.delete(heard) }; } } },
    '@expo/ui/jetpack-compose': { Host: 'Host', AlertDialog: { Title: 'Title', Text: 'Body', ConfirmButton: 'Confirm', DismissButton: 'Dismiss' }, Text: 'Text', TextButton: 'TextButton' },
    '@/theme/tokens': { useTokens: () => ({ c: {} }) },
    expo: { requireOptionalNativeModule: () => native },
    'expo-router': { usePathname: () => seen.path, router: { push: (path: string) => (seen.path = path) } },
    'expo-linking': { openSettings: async () => void seen.settingsOpened++ },
    '@/copy': { copy }, '@/store/kv': kv, '@/state/appState': app, './appState': app, '@/state/standing': { standingOf }, './standing': { standingOf },
    '@/tally/Sharing': { useSharing: () => ({ canSend: true, loaded: seen.loaded }) }, '@/tally/tally': { usageAskDue: () => seen.loaded },
    '@/notifications/ui/firstVisit': { showFeedFor: () => void (seen.feed = true) },
    './SettingsList': { SwitchCell: 'SwitchCell', Cell: 'Cell', GroupFoot: 'GroupFoot' },
  };
  const wakesAllowed = OS === 'ios' ? load('../state/wakes.ios.ts', stubs).wakesAllowed : async () => true;
  stubs['./wakes'] = { startWakes: async () => (seen.wakes = true), stopWakes: async () => (seen.wakes = false), wakesAllowed };
  stubs['./keepUp'] = load('../state/keepUp.ts', stubs);
  const provider = load('../state/KeepUpProvider.tsx', stubs);
  stubs['@/state/KeepUpProvider'] = provider;
  stubs['./ConfirmDialog'] = load('./ConfirmDialog.tsx', stubs);
  stubs['./KeepUpAsk'] = load('./KeepUpAsk.tsx', stubs);
  const shown = screen === 'ask' ? load('./FirstRunAsk.tsx', stubs).FirstRunAsk : load('./KeepUpSwitch.tsx', stubs).KeepUpSwitch;
  const drawn = () => {
    restart();
    return elements<Element>({ type: provider.KeepUpProvider, props: { children: { type: shown, props: {} } } });
  };
  const settle = async () => { for (let turn = 0; turn < 6; turn++) { drawn(); await setImmediate(); } };
  const cell = (type: string) => drawn().find((element) => element.type === type)?.props;
  const press = async (label: string) => {
    if (label === 'back') drawn().map(({ props }) => props.onRequestClose ?? props.onDismissRequest).find(Boolean)?.();
    else if (screen === 'ask') drawn().find(({ props }) => props.label === label)?.props.onPress?.();
    else drawn().find(({ type, props }) => type === 'TextButton' && (props.children as Element).props.children === label)?.props.onClick?.();
    await settle();
  };
  const turn = async (on: boolean) => { cell('SwitchCell')?.onChange?.(on); await settle(); };
  /** The question's reason, null with no question up. */
  const asking = () => drawn().some(({ type }) => type === 'Modal' || type === 'TextButton') ? drawn().find(({ props }) => props.sub)?.props.sub : null;
  assert.equal(asking(), null, 'the store is still to be read');
  await settle();
  const revisit = async () => {
    for (const state of ['background', 'active']) for (const heard of listeners) heard(state);
    await settle();
  };
  return { seen, cell, press, turn, settle, revisit, asking };
}

const { yes, no, intro, introAgain } = copy.keepUpAsk;

test('Android asks a Fan who never answered, or said no before release alerts, and any answer is the last', async (t) => {
  for (const [held, reason] of [[null, intro], [false, introAgain]] as const) for (const choice of [yes, no, 'back']) {
    const db = await testDb(t);
    if (held !== null) await kv.writeKv(db, 'keepUp', held);
    const { seen, settle, asking, press } = await phone('android', db);
    // Unanswered as the session ends or Connect opens, then as the app closes, the question stays due.
    for (const change of [{ fan: false }, { fan: true, path: '/connect' }]) {
      Object.assign(seen, change);
      await settle();
      assert.equal(asking(), null);
    }
    seen.path = '/';
    assert.equal(asking(), reason);
    const next = await phone('android', db);
    for (const at of [seen, next.seen]) assert.deepEqual([at.path, at.feed, at.wakes], ['/', false, false]);
    await press(choice);
    assert.deepEqual([asking(), seen.path, seen.wakes], [null, '/usage', choice === yes]);
    const later = await phone('android', db);
    assert.deepEqual([later.asking(), later.seen.feed, later.seen.wakes], [null, true, choice === yes]);
  }
});

test('Usage waits through Connect, setup and the background question until another visit', async (t) => {
  const { seen, settle, revisit, press, asking } = await phone('android', await testDb(t), 'ask', null, { path: '/connect', settingUp: true });
  seen.path = '/notifications';
  await revisit();
  assert.deepEqual([asking(), seen.path], [null, '/notifications']);
  Object.assign(seen, { path: '/', settingUp: false });
  await settle();
  await press(no);
  assert.deepEqual([asking(), seen.path], [null, '/']);
  await revisit();
  assert.equal(seen.path, '/usage');
});

test('an upgrading Fan only sees the invitation on return from the Usage question', async (t) => {
  const { seen, settle } = await phone('ios', await testDb(t), 'ask', null, { loaded: false });
  seen.loaded = true;
  await settle();
  assert.deepEqual([seen.path, seen.feed], ['/usage', false]);
  seen.path = '/';
  await settle();
  assert.equal(seen.feed, true);
});

test('an iPhone keeps its default and its no, and a yes from before release alerts can be turned off without a question', async (t) => {
  for (const [OS, held] of [['ios', null], ['ios', false], ['android', true]] as const) {
    const db = await testDb(t);
    if (held !== null) await kv.writeKv(db, 'keepUp', held);
    const { asking, seen } = await phone(OS, db);
    assert.deepEqual([asking(), seen.wakes], [null, held ?? true]);
    await (await phone(OS, db, 'settings')).turn(false);
    const later = await phone(OS, db);
    assert.deepEqual([later.asking(), later.seen.wakes], [null, false]);
  }
});

test('an answer that cannot be saved, or a store that cannot be read, leaves updates off with no question again in that launch', async (t) => {
  const db = await testDb(t);
  await kv.writeKv(db, 'keepUp', false);
  const { press, asking, seen } = await phone('android', db);
  t.mock.method(db, 'runAsync', () => Promise.reject(new Error('disk full')));
  await press(yes);
  assert.deepEqual([asking(), seen.wakes], [null, false]);
  t.mock.method(db, 'getFirstAsync', () => Promise.reject(new Error('locked')));
  const unread = await phone('android', db);
  assert.deepEqual([unread.asking(), unread.seen.wakes], [null, false]);
});

test('on Android turning the switch on asks again, and only the yes turns it on', async (t) => {
  const { seen, cell, press, turn, asking } = await phone('android', await testDb(t), 'settings');
  for (const answer of [no, 'back', yes]) {
    await turn(true);
    assert.deepEqual([asking() === null, seen.wakes], [false, false]);
    await press(answer);
    assert.deepEqual([asking(), cell('SwitchCell')?.value, seen.wakes], [null, answer === yes, answer === yes]);
  }
  await turn(false);
  assert.equal(seen.wakes, false);
});

for (const [when, on, opened] of [['on', true, 1], ['off', false, 0]] as const) {
  test(`with Background App Refresh off and the switch ${when}, iOS offers the Settings app ${opened} times`, async (t) => {
    const db = await testDb(t);
    await kv.writeKv(db, 'keepUp', on);
    const { seen, cell, turn } = await phone('ios', db, 'settings', { isAllowed: async () => false });
    cell('Cell')?.onPress?.();
    assert.equal(seen.settingsOpened, opened);
    assert.equal(cell('SwitchCell')?.sub, opened ? copy.settings.refreshOff : undefined);
    await turn(!on);
    assert.equal(cell('SwitchCell')?.value, !on);
  });
}
