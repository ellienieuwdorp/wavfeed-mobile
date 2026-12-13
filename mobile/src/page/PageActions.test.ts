/// <reference types="node" />
/** Run the Page's controls with a local preference store and a counted catalog read (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { DEMO_FAN_ID } from '@/demo/fan';
import type { PageMode } from '@/notifications/types';
import { words } from '@/notifications/ui/copy';
import { standingOf } from '@/state/standing';

import { compile } from '../../test/compile';
import { pageCopy } from './copy';

type Props = {
  children?: unknown;
  label?: string;
  onPress?: () => void;
  accessibilityRole?: string;
  accessibilityLabel?: string;
  accessibilityValue?: { text: string };
  accessibilityState?: { checked: boolean };
};
type Element = { type: unknown; props: Props };

function mount(followed: boolean, fanId = 12) {
  const calls: string[] = [];
  const pages: Record<string, PageMode> = {};
  const states: unknown[] = [];
  let hook = 0;
  const useState = (first: unknown) => {
    const n = hook++;
    if (!(n in states)) states[n] = first;
    return [states[n], (value: unknown) => (states[n] = value)];
  };
  const setPage = async (id: string, mode: PageMode) => {
    calls.push(`${id}:${mode}`);
    if (mode === 'off') delete pages[id];
    else pages[id] = mode;
  };
  const jsx = (type: unknown, props: Props) => ({ type, props });
  const stubs: Record<string, unknown> = {
    react: { useState },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Platform: { OS: 'android' } },
    '@/theme/tokens': { useTokens: () => ({ c: {}, type: {} }), ripple: () => undefined },
    '@/notifications/context': { useNotifications: () => ({ preferences: { pages }, loaded: true, permission: 'denied', setPage }) },
    '@/notifications/ui/copy': { words },
    '@/lib/a11y': { announce: () => undefined },
    '@/state/appState': { useAppState: () => ({ gather: { identity: { fanId }, pausedReason: null } }) },
    '@/state/standing': { standingOf },
    './copy': { pageCopy },
    './catalog': { loadCatalog: async (_app: unknown, id: string) => { calls.push(id); return 'loaded'; } },
  };
  const exports = {} as { PageActions: (props: object) => Element | null };
  compile(new URL('./PageActions.tsx', import.meta.url)).runInNewContext({ exports, require: (id: string) => stubs[id] ?? {} });
  function walk(node: Element | null): Props[] {
    if (!node?.props) return [];
    if (typeof node.type === 'function') return walk((node.type as (props: Props) => Element)(node.props));
    return [node.props, ...([node.props.children].flat(2) as Element[]).flatMap(walk)];
  }
  const drawn = () => {
    hook = 0;
    return walk(exports.PageActions({ page: { bandId: '37', name: 'Nightgraft', followed } }));
  };
  return { calls, drawn, bell: () => drawn().find((p) => p.accessibilityRole === 'button') };
}

test('the bell names a followed Page, starts off, saves all three choices by id and reports a blocked permission', async () => {
  const { calls, drawn, bell } = mount(true);
  assert.equal(bell()?.accessibilityLabel, pageCopy.alertsFor('Nightgraft'));
  assert.equal(bell()?.accessibilityValue?.text, pageCopy.modes.off);
  for (const [index, mode] of [[1, 'all'], [2, 'full'], [0, 'off']] as const) {
    bell()?.onPress?.();
    const options = drawn().filter((p) => p.accessibilityRole === 'radio');
    assert.equal(options.length, 3);
    assert.equal(options.filter((p) => p.accessibilityState?.checked).length, 1);
    options[index]?.onPress?.();
    await setImmediate();
    assert.equal(bell()?.accessibilityValue?.text, pageCopy.modes[mode]);
    assert.equal(drawn().some((p) => p.children === words.blocked), mode !== 'off');
  }
  assert.deepEqual(calls, ['37:all', '37:full', '37:off']);
});

test('the unfollowed Page only reads after a press, and Demo offers neither action', async () => {
  const { calls, drawn, bell } = mount(false);
  assert.equal(bell(), undefined);
  const read = drawn().find((p) => p.label === pageCopy.catalog);
  assert.deepEqual(calls, []);
  read?.onPress?.();
  await setImmediate();
  assert.deepEqual(calls, ['37']);
  assert.ok(drawn().some((p) => p.children === pageCopy.loaded));
  for (const followed of [true, false]) assert.deepEqual(mount(followed, DEMO_FAN_ID).drawn(), []);
});
