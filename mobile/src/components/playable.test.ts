/// <reference types="node" />
/** The label a pressed row hands the player is the one the row's credit line names. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// The player's context reaches native modules, and the hand-off under test reads none of it.
const STUB = { url: 'data:text/javascript,export const usePlayerActions = () => ({});export const useReleaseSelection = () => ({});', shortCircuit: true };
registerHooks({ resolve: (name, context, next) => (name === '@/components/player/playerState' ? STUB : next(name, context)) });
const { toPlayable } = await import('./playable');

test('the player names the label its row names, else the label credit, and tells self-released from not known', () => {
  const cases = [
    ["a label's own Page", { pageName: 'Soft Error Records', artistCredit: 'Static Ensemble', label: null }, 'Soft Error Records'],
    ['a label credit the row leaves out', { pageName: 'Tromac', artistCredit: 'Tromac', label: 'TROMAC.' }, 'TROMAC.'],
    ['self-released', { pageName: 'Madctrl', artistCredit: 'Madctrl', label: null }, null],
    ['not known', { pageName: 'Madctrl', artistCredit: 'Madctrl' }, undefined],
  ] as const;
  for (const [shape, credit, label] of cases) {
    assert.equal(toPlayable({ itemType: 'a', itemId: '1', title: 'Slow Harbour', itemUrl: '', artId: null, ...credit }).label, label, shape);
  }
});
