/// <reference types="node" />
/** The real switch, ask, dialog and iOS bridge over stood-in hooks and native modules: a no on Android, and an iPhone that refuses wakes. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

import { copy } from '../copy';

type Props = { text?: string; onPress?: () => void; onClick?: () => void; onDismissRequest?: () => void; onChange?: (on: boolean) => void; children?: unknown };
type Element = { type: unknown; props: Props };

function load(file: string, stubs: Record<string, unknown>): { KeepUpSwitch: () => Element } {
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };
  const exports = {} as { KeepUpSwitch: () => Element };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions }).outputText, { exports, require: (name: string) => stubs[name] ?? {} });
  return exports;
}

/** Settings' switch on a phone; `native` is iOS's wake module. */
async function phone(OS: 'ios' | 'android', on: boolean, native: object | null = null) {
  const seen = { on, settingsOpened: 0 };
  const states: unknown[] = [];
  let hook = 0;
  const useState = (first: unknown) => {
    const n = hook++;
    if (!(n in states)) states[n] = first;
    return [states[n], (next: unknown) => (states[n] = next)];
  };
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const stubs: Record<string, unknown> = {
    react: { useCallback: (fn: unknown) => fn, useState, useRef: (current: unknown) => ({ current }) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Platform: { OS }, AppState: { addEventListener: () => ({}) } },
    '@expo/ui/jetpack-compose': { Host: 'Host', AlertDialog: { Title: 'Title', Text: 'Body', ConfirmButton: 'Confirm', DismissButton: 'Dismiss' }, Text: 'Text', TextButton: 'TextButton' },
    '@/theme/tokens': { useTokens: () => ({ c: {} }) },
    expo: { requireOptionalNativeModule: () => native },
    'expo-router': { useFocusEffect: (effect: () => void) => effect() },
    'expo-linking': { openSettings: async () => void seen.settingsOpened++ },
    '@/copy': { copy },
    '@/state/KeepUpProvider': { useKeepUp: () => ({ on: seen.on, setOn: (next: boolean) => (seen.on = next) }) },
    './SettingsList': { SwitchCell: 'SwitchCell', Cell: 'Cell', GroupFoot: 'GroupFoot' },
  };
  stubs['@/state/wakes'] = OS === 'ios' ? load('../state/wakes.ios.ts', stubs) : { wakesAllowed: async () => true };
  stubs['./ConfirmDialog'] = load('./ConfirmDialog.tsx', stubs);
  stubs['./KeepUpAsk'] = load('./KeepUpAsk.tsx', stubs);
  const { KeepUpSwitch } = load('./KeepUpSwitch.tsx', stubs);
  KeepUpSwitch();
  await setImmediate();
  const walk = (node: Element | null): Element[] => {
    if (!node?.props) return [];
    if (typeof node.type === 'function') return walk((node.type as (props: Props) => Element)(node.props));
    return [node, ...([node.props.children].flat() as Element[]).flatMap(walk)];
  };
  const drawn = () => {
    hook = 0;
    return walk(KeepUpSwitch());
  };
  const cell = (type: string) => drawn().find((element) => element.type === type)?.props;
  const press = (label: string) => drawn().find(({ type, props }) => type === 'TextButton' && (props.children as Element).props.children === label)?.props.onClick?.();
  const back = () => drawn().find(({ props }) => props.onDismissRequest)?.props.onDismissRequest?.();
  return { seen, cell, press, back, asking: () => drawn().some(({ type }) => type === 'TextButton') };
}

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
    assert.equal(cell('GroupFoot')?.text, opened ? copy.settings.refreshOff : copy.settings.keepUpFoot);
    cell('SwitchCell')?.onChange?.(!on);
    assert.equal(seen.on, !on);
  });
}
