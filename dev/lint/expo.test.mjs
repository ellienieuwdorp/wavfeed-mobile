// Exercise the configured plugin with the parser and parent nodes Oxlint actually supplies.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('bundle inputs require direct access, including aliases and computed names', (t) => {
  const input = [
    'export const direct = process.env.EXPO_PUBLIC_API;',
    'export const env = process.env;',
    'export const { EXPO_PUBLIC_API } = process.env;',
    'export const quoted = process.env["EXPO_PUBLIC_API"];',
    'export const dynamic = process.env[key];',
    'export const other = config.env[key];',
  ].join('\n');
  const cwd = mkdtempSync(join(tmpdir(), 'bundle-env-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  mkdirSync(join(cwd, 'dev/lint'), { recursive: true });
  mkdirSync(join(cwd, 'mobile/src'), { recursive: true });
  for (const f of ['.oxlintrc.json', 'dev/lint/wavfeed-plugin.js', 'dev/lint/expo-plugin.js', 'dev/lint/package.json'])
    copyFileSync(f, join(cwd, f));
  writeFileSync(join(cwd, 'mobile/src/probe.ts'), input);
  const run = spawnSync(resolve('dev/lint/node_modules/.bin/oxlint'), ['-f', 'unix', 'mobile/src/probe.ts'], {
    env: { ...process.env, OXLINT_TSGOLINT_PATH: resolve('dev/lint/node_modules/.bin/tsgolint') },
    cwd, encoding: 'utf8',
  });
  assert.equal(run.status, 1, run.stderr);
  const hits = run.stdout.split('\n').filter((l) => l.includes('bundle(static-env)'));
  assert.deepEqual(hits.map((l) => Number(l.match(/probe.ts:(\d+)/)?.[1])).sort(), [2, 3, 4, 5], run.stdout + run.stderr);
});
