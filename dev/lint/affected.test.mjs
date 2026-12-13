/** Which projects dev/check.sh says a change touches, in a scratch repo. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('a file moved out of the app touches it', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'check-affected-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd: dir, env, encoding: 'utf8' });
  mkdirSync(join(dir, 'dev'));
  mkdirSync(join(dir, 'mobile'));
  copyFileSync(new URL('../check.sh', import.meta.url), join(dir, 'dev/check.sh'));
  writeFileSync(join(dir, 'mobile/log.ts'), 'export const log = console.log;\n');
  writeFileSync(join(dir, 'mobile/app.ts'), "import { log } from './log';\n");
  git('init', '--quiet');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'Before');
  renameSync(join(dir, 'mobile/log.ts'), join(dir, 'log.ts'));
  git('add', '-A');
  git('commit', '--quiet', '-m', 'Move');
  const affected = () => execFileSync(join(dir, 'dev/check.sh'), ['--affected', 'HEAD^'], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const out = affected();
  assert.match(out, /^mobile=true$/m);

  renameSync(join(dir, 'mobile'), join(dir, 'moved'));
  git('add', '-A');
  git('commit', '--quiet', '-m', 'Move the rest');
  assert.match(affected(), /^mobile=true$/m);
  assert.throws(() => execFileSync(join(dir, 'dev/check.sh'), ['--ci', 'mobile'], { cwd: dir, env, stdio: 'pipe' }), /required project missing/);
});
