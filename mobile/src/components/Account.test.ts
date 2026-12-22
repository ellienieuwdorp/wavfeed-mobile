/// <reference types="node" />
/** Drive the Account page through iOS alert actions and Android's Material buttons up to the operation boundary. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { load as run } from '../../test/compile';
import { copy } from '../copy';

type Button = { text: string; style?: string; onPress?: () => void };
type Props = { title: string; disabled: boolean; onPress: () => void; children: string; accessibilityLiveRegion?: string; colors: { contentColor: string }; onClick: () => void; onDismissRequest?: () => void };
const s = copy.settings;

for (const OS of ['ios', 'android']) {
  test(`${OS} requires a destructive choice for either deletion and locks both rows while busy`, () => {
    let dialog: unknown;
    const navigation = { blocked: false };
    const calls: string[] = [];
    const actions = { busy: null as string | null, error: null as string | null, run: (action: string) => calls.push(action) };
    const rows = new Map<string, Props>();
    let buttons: Button[] = [];
    let dismiss: (() => void) | undefined;
    let stack = '';
    let failure = '';
    const jsx = (type: unknown, props: Props) => {
      if (typeof type === 'function') return (type as (props: Props) => unknown)(props);
      if (props.onDismissRequest) dismiss = props.onDismissRequest;
      if (props.accessibilityLiveRegion) failure = props.children;
      if (type === 'column') stack = [props.children].flat(2).join(' | ');
      if (type === 'row') rows.set(props.title, props);
      if (type === 'button') buttons.push({ text: props.children, style: props.colors.contentColor, onPress: props.onClick });
      return props.children;
    };
    const modules: Record<string, unknown> = {
      react: { useState: () => [dialog, (next: unknown) => { dialog = next; }], useEffect: () => {}, useRef: () => ({ current: false }) },
      'react/jsx-runtime': { jsx, jsxs: jsx }, 'expo-router': { usePreventRemove: (value: boolean) => { navigation.blocked = value; } },
      'react-native': { Platform: { OS }, Alert: { alert: (_: string, _body: string, choices: Button[]) => { buttons = choices; } } },
      '@expo/ui/jetpack-compose': { AlertDialog: {}, Column: 'column', TextButton: 'button' },
      '@/components/SettingsList': { Cell: 'row', TileRow: 'row' }, '@/components/player/Dock': { useDockClearance: () => 0 },
      '@/components/AccountProfile': { useAccountProfile: () => ({ connected: true }) },
      '@/state/accountActions': { useAccountActions: () => actions }, '@/copy': { copy },
      '@/theme/tokens': { useTokens: () => ({ c: { danger: 'destructive' } }) },
    };
    const load = (file: string) => run<{ default: () => void }>(new URL(file, import.meta.url), (id) => modules[id]);
    modules['@/components/ConfirmDialog'] = load('./ConfirmDialog.tsx');
    const render = load('../app/(tabs)/settings/account.tsx').default;
    for (const [row, choice, action] of [
      [s.signOut, s.cancel, null], [s.removeAll, s.cancel, null], [s.signOut, s.keepHistory, 'signOut'],
      [s.signOut, s.deleteHistory, 'both'], [s.removeAll, s.removeAllConfirm, 'remove'],
    ] as const) {
      buttons = [];
      render();
      rows.get(row)?.onPress();
      if (OS === 'android') render();
      assert.deepEqual(calls, []);
      const button = buttons.find((b) => b.text === choice);
      assert.ok(button, choice);
      assert.equal(button.style === 'destructive', action === 'both' || action === 'remove');
      if (row === s.signOut && choice === s.cancel && OS === 'android') {
        assert.equal(stack, [s.keepHistory, s.deleteHistory, s.cancel].join(' | '));
        dismiss?.();
        buttons.find((b) => b.style === 'destructive')?.onPress?.();
      }
      button.onPress?.();
      assert.deepEqual(calls.splice(0), action ? [action] : []);
    }
    // Each line shows as it is even while the Fan still reads as signed in, as after a logout that was not saved.
    for (const [error, line] of Object.entries(s.actionFailed)) {
      actions.error = error;
      render();
      assert.equal(failure, line);
    }
    actions.busy = 'both';
    render();
    assert.ok(navigation.blocked && rows.get(s.signOut)?.disabled && rows.get(s.removeAll)?.disabled);
  });
}
