/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testDb } from '../../test/nodeDb';
import { appearancePreference } from './appearance';

test('following is live, switching off pins the current theme and a new session restores the last tap', async (t) => {
  const db = await testDb(t);
  let system: 'light' | 'dark' = 'light';
  const overrides: string[] = [];
  const launch = () => appearancePreference({ getColorScheme: () => system, setColorScheme: (next) => overrides.push(next) });
  for (const mode of ['dark', 'light'] as const) {
    const theme = launch();
    await theme.restore(db);
    system = mode;
    assert.deepEqual([theme.readChoice(), theme.readDark()], ['system', mode === 'dark']);
    await theme.followSystem(db, false);
    system = mode === 'dark' ? 'light' : 'dark';
    assert.equal(theme.readDark(), mode === 'dark');
    const restored = launch();
    await restored.restore(db);
    assert.equal(restored.readChoice(), mode);
    await Promise.all([restored.setAppearance(db, system), restored.followSystem(db, true)]);
    assert.deepEqual(overrides.splice(0), [mode, mode, system, 'unspecified']);
  }
});
