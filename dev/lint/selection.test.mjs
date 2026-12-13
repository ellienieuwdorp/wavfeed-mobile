// The package command must collect every test that the size checks see.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import test from 'node:test';

import { readSources } from './tree.mjs';

test('the mobile test entrypoint covers source and script tests', () => {
  const { scripts } = JSON.parse(readFileSync('mobile/package.json', 'utf8'));
  const patterns = ['src/**/*.test.ts', 'scripts/**/*.test.mjs'];
  assert.equal(scripts.test, "node --import ./test/register.mjs --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test " + patterns.map((g) => `'${g}'`).join(' '));
  const tests = readSources('mobile').map(({ file }) => file.slice('mobile/'.length)).filter((f) => /\.(test|spec)\./.test(f));
  for (const pattern of patterns) assert.ok(tests.some((f) => matchesGlob(f, pattern)), pattern);
  assert.deepEqual(tests.filter((f) => !patterns.some((p) => matchesGlob(f, p))), [], 'tests outside the package command');
});
