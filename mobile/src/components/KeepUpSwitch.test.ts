/// <reference types="node" />
/** The real switch, ask, dialog and iOS bridge over stood-in hooks and native modules: a no on Android, and an iPhone that refuses wakes. */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';

import { compile } from '../../test/compile';
import { signInCheck } from '../bandcamp/signInCheck';
import { copy } from '../copy';
import { standingOf } from '../state/standing';

type Props = { label?: string; onRequestClose?: () => void; sub?: string; onPress?: () => void; onClick?: () => void; onDismissRequest?: () => void; onChange?: (on: boolean) => void; children?: unknown };
type Element = { type: unknown; props: Props };

function load(file: string, stubs: Record<string, unknown>) {
  const exports = {} as { wakesAllowed: () => Promise<boolean>; KeepUpSwitch: () => Element; FirstRunAsk: () => Element | null };
  compile(new URL(file, import.meta.url)).runInNewContext({ exports, require: (name: string) => stubs[name] ?? {} });
  return exports;
}

/** An undefined initial preference starts at onboarding. A saved preference opens Settings. */
async function phone(OS: 'ios' | 'android', on: boolean | null | undefined, native: object | null = null) {
  const seen = { on, allowed: true, settingsOpened: 0, path: '/connect', usage: false, fan: true };
  const states: unknown[] = [];
  let hook = 0;
  const useState = (first: unknown) => {
    const n = hook++;
    if (!(n in states)) states[n] = first;
    return [states[n], (next: unknown) => (states[n] = next)];
  };
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const stubs: Record<string, unknown> = {
    react: { useEffect: () => {}, useCallback: (fn: unknown) => fn, useState, useRef: (current: unknown) => ({ current }) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    './WideButton': { WideButton: 'button' },
    'react-native': { Modal: 'Modal', Platform: { OS }, AppState: { addEventListener: () => ({}) } },
    '@expo/ui/jetpack-compose': { Host: 'Host', AlertDialog: { Title: 'Title', Text: 'Body', ConfirmButton: 'Confirm', DismissButton: 'Dismiss' }, Text: 'Text', TextButton: 'TextButton' },
    '@/theme/tokens': { useTokens: () => ({ c: {} }) },
    expo: { requireOptionalNativeModule: () => native },
    'expo-router': { usePathname: () => seen.path, useFocusEffect: (effect: () => void) => effect() },
    'expo-linking': { openSettings: async () => void seen.settingsOpened++ },
    '@/copy': { copy },
    '@/state/appState': { useAppState: () => ({ gather: { identity: seen.fan ? { fanId: 12 } : null, initialWalkDone: false, pausedReason: null } }) },
    '@/state/standing': { standingOf },
    '@/tally/Sharing': { useSharing: () => ({}) }, '@/tally/tally': { usageAskDue: () => (seen.usage = true) },
    '@/state/KeepUpProvider': { useKeepUp: () => ({ answer: seen.on, on: seen.on, allowed: seen.allowed, setOn: (next: boolean) => (seen.on = next) }) },
    './SettingsList': { SwitchCell: 'SwitchCell', Cell: 'Cell', GroupFoot: 'GroupFoot' },
  };
  if (OS === 'ios') {
    const wakes = load('../state/wakes.ios.ts', stubs);
    seen.allowed = await wakes.wakesAllowed();
  }
  stubs['./ConfirmDialog'] = load('./ConfirmDialog.tsx', stubs);
  stubs['./KeepUpAsk'] = load('./KeepUpAsk.tsx', stubs);
  const render = on === undefined ? load('./FirstRunAsk.tsx', stubs).FirstRunAsk : load('./KeepUpSwitch.tsx', stubs).KeepUpSwitch;
  render();
  await setImmediate();
  const walk = (node: Element | null): Element[] => {
    if (!node?.props) return [];
    if (typeof node.type === 'function') return walk((node.type as (props: Props) => Element)(node.props));
    return [node, ...([node.props.children].flat() as Element[]).flatMap(walk)];
  };
  const drawn = () => {
    hook = 0;
    return walk(render());
  };
  const cell = (type: string) => drawn().find((element) => element.type === type)?.props;
  const press = (label: string) => {
    if (on === undefined) return drawn().find(({ type, props }) => type === 'button' && props.label === label)?.props.onPress?.();
    return drawn().find(({ type, props }) => type === 'TextButton' && (props.children as Element).props.children === label)?.props.onClick?.();
  };
  const back = () => on === undefined ? cell('Modal')?.onRequestClose?.() : drawn().find(({ props }) => props.onDismissRequest)?.props.onDismissRequest?.();
  return { seen, cell, press, back, asking: () => !!cell(on === undefined ? 'Modal' : 'TextButton') };
}

test('Android offers background updates after sign-in, before history finishes or usage sharing can open', async () => {
  for (const choice of [false, true, 'dismiss']) {
    const { seen, asking, press, back } = await phone('android', undefined);
    seen.path = '/';
    assert.deepEqual([asking(), seen.usage], [false, false]);
    Object.assign(seen, { on: null, fan: false });
    assert.equal(asking(), false);
    seen.path = '/connect';
    const checks = signInCheck(async () => ({ kind: 'ok', value: { fanId: 12, username: null } }),
      async (answer) => { seen.fan = answer.kind === 'ok'; }, assert.fail);
    checks.changed('background');
    checks.changed('active');
    await setImmediate();
    assert.deepEqual([seen.fan, asking(), seen.usage], [true, false, false]);
    seen.path = '/';
    assert.deepEqual([asking(), seen.usage], [true, false]);
    if (choice === 'dismiss') back();
    else press(choice ? copy.keepUpAsk.yes : copy.keepUpAsk.no);
    assert.deepEqual([asking(), seen.on, seen.usage], [false, choice === true, true]);
    seen.path = '/settings';
    assert.equal(asking(), false);
  }
});

test('iOS and returning Android installs skip the background question', async () => {
  for (const [os, saved] of [['ios', null], ['android', true], ['android', false]] as const) {
    const { seen, asking } = await phone(os, undefined);
    Object.assign(seen, { path: '/settings', on: saved });
    assert.deepEqual([asking(), seen.usage], [false, true]);
  }
});

test('on Android turning the switch on asks again, and only the yes turns it on', async () => {
  const { seen, cell, press, back, asking } = await phone('android', false);
  for (const [answer, on] of [[() => press(copy.keepUpAsk.no), false], [back, false], [() => press(copy.keepUpAsk.yes), true]] as const) {
    cell('SwitchCell')?.onChange?.(true);
    assert.deepEqual([asking(), seen.on], [true, false]);
    answer();
    assert.deepEqual([asking(), seen.on], [false, on]);
  }
  cell('SwitchCell')?.onChange?.(false);
  assert.equal(seen.on, false);
});

for (const [when, on, opened] of [['on', true, 1], ['off', false, 0]] as const) {
  test(`with Background App Refresh off and the switch ${when}, iOS offers the Settings app ${opened} times`, async () => {
    const { seen, cell } = await phone('ios', on, { isAllowed: async () => false });
    cell('Cell')?.onPress?.();
    assert.equal(seen.settingsOpened, opened);
    assert.equal(cell('SwitchCell')?.sub, opened ? copy.settings.refreshOff : copy.settings.keepUpFoot);
    cell('SwitchCell')?.onChange?.(!on);
    assert.equal(seen.on, !on);
  });
}
