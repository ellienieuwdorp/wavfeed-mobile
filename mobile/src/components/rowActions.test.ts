/// <reference types="node" />
/**
 * The row menu as a screen reader's actions, the heart's state the iOS row says (VIS-9, FLOW-13), and the whole row as
 * its label says it once the heart and the actor sentence left the drawn row.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { drawn, hooks, load } from '../../test/compile';
import { copy } from '../copy';
import { heardRow, PLAY_ACTION, playAction, spokenActions, type RowAction, type SpokenActions } from './rowActions';

function menu(ran: string[], enabled: Partial<Record<string, boolean>> = {}): RowAction[] {
  const item = (key: string, label: string): RowAction => ({ key, label, enabled: enabled[key] ?? true, run: () => ran.push(key) });
  return [item(PLAY_ACTION, copy.rowMenu.play), item('wishlist', copy.rowMenu.add), item('open', copy.rowMenu.open), item('share', copy.rowMenu.share)];
}

const act = (actionName: string) => ({ nativeEvent: { actionName } });

test('the play item says Pause while its Release plays, else Play, and the screen reader leaves it to activation', () => {
  const ran: string[] = [];
  for (const [pause, label] of [[true, copy.rowMenu.pause], [false, copy.rowMenu.play]] as const) {
    const item = playAction(pause, () => ran.push(label));
    assert.equal(item.label, label);
    item.run();
    assert.deepEqual(spokenActions([item], [], () => undefined).accessibilityActions, []);
  }
  assert.deepEqual(ran, [copy.rowMenu.pause, copy.rowMenu.play]);
});

test('every item that takes a press is offered under its menu label and runs itself, play left to the activation, Bought by last', () => {
  const ran: string[] = [];
  assert.deepEqual(spokenActions(menu(ran), ['ana'], () => undefined).accessibilityActions, [
    { name: 'wishlist', label: copy.rowMenu.add },
    { name: 'open', label: copy.rowMenu.open },
    { name: 'share', label: copy.rowMenu.share },
    { name: 'bought_by', label: copy.boughtBy.title },
  ]);
  const greyed = spokenActions(menu(ran, { wishlist: false, open: false }), [], () => assert.fail('nobody to open'));
  assert.deepEqual(greyed.accessibilityActions.map((a) => a.name), ['share']);
  for (const name of ['share', 'wishlist', 'open', 'bought_by', PLAY_ACTION, 'activate']) greyed.onAccessibilityAction(act(name));
  assert.deepEqual(ran, ['share']);
});

test('with no screen reader on, a row offers More actions and Bought by, and runs the menu hooks only once it opens', () => {
  const { restart, ...react } = hooks();
  const jsx = (type: unknown, props: object) => ({ type, props });
  const opened: unknown[] = [];
  const stubs: Record<string, unknown> = {
    react: { ...react, useCallback: (fn: unknown) => fn, useMemo: (make: () => unknown) => make(), createContext: () => ({ Provider: 'actions' }) },
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { Platform: { OS: 'ios' } }, '@/copy': { copy }, './rowActions': { spokenActions },
    '@/lib/a11y': { useScreenReader: () => false }, './AvatarStack': { openBoughtBy: (fans: unknown) => opened.push(fans) },
    './playable': { usePlay: () => { throw new Error('menu hooks'); } },
  };
  const { RowMenu } = load<Record<string, unknown>>(new URL('./RowMenu.tsx', import.meta.url), (id) => stubs[id]);
  const children = (_: unknown, spoken: SpokenActions) => jsx('row', spoken);
  const render = () => { restart(); return drawn<{ type: unknown; props: object }>(jsx(RowMenu, { release: {}, boughtBy: ['ana', 'bo'], children })); };
  const [, art, row] = render().map(({ props }) => ('value' in props ? props.value : props) as SpokenActions);
  assert.equal(art, row);
  assert.deepEqual(row?.accessibilityActions, [{ name: 'more', label: copy.rowMenu.more }, { name: 'bought_by', label: copy.boughtBy.title }]);
  row.onAccessibilityAction(act('bought_by'));
  assert.deepEqual(opened, [['ana', 'bo']]);
  row.onAccessibilityAction(act('more'));
  assert.throws(render, /menu hooks/);
});

test('the spoken row says every line the row draws, the faces as who bought it and the wishlist the heart no longer shows', () => {
  const fan = (username: string) => ({ fanId: username, username, name: null, imageId: null });
  const drop = {
    title: 'Lantern Weather',
    credit: { artist: 'Tidal Machines', extra: 'Northbound Audio' },
    day: 'out Fri 16 Oct',
    count: '2 of 6 tracks',
    buyers: [fan('ana'), fan('bo')],
  };
  assert.equal(
    heardRow(drop, { known: true, on: true }, false),
    'Play Lantern Weather by Tidal Machines, Northbound Audio, out Fri 16 Oct, 2 of 6 tracks, bought by ana and 1 other, on your Bandcamp wishlist',
  );
  const plain = { title: 'Paper Moons', credit: { artist: 'Northern Signal', extra: null }, day: 'Mon 5', count: null, buyers: [] };
  for (const membership of [{ known: false }, { known: true, on: false }] as const) assert.equal(heardRow(plain, membership, true), 'Pause Paper Moons by Northern Signal, Mon 5');
});
