/// <reference types="node" />
/**
 * Where a launch lands: the root layout's real guards and the real route files, through expo-router's own choice of
 * where a guarded route redirects. Reading `Stack.Protected` is stood in, as is everything native.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import type { ReactElement, ReactNode } from 'react';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');
const React = require('react') as typeof import('react');
const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup: (node: ReactNode) => string };
const { getRoutes } = require('expo-router/build/getRoutes');
const { GuardContextProvider, useGuardRedirect } = require('expo-router/build/layouts/GuardContext');

const APP = join(import.meta.dirname, '../app');
const files = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx')).toSorted();
const context = Object.assign(() => ({ default: () => null }), { keys: () => files.map((file) => `./${file}`), resolve: (id: string) => id, id: 'app' });
const root = getRoutes(context, { skipGenerated: true });
const layout = ts.transpileModule(`${readFileSync(join(APP, '_layout.tsx'), 'utf8')}\nexport { GuardedStack };`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

type Props = { readonly children?: ReactNode; readonly name?: string; readonly guard?: boolean; readonly redirectTo?: string };

function screens(hasFan: boolean) {
  const stubs: Record<string, unknown> = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useEffect: () => undefined },
    '@/components/player/launchCover': { LaunchCover: 'launch' },
    '@/components/FirstRunAsk': { FirstRunAsk: 'questions' },
    'expo-router': { usePathname: () => '/', Stack: { Protected: 'protected', Screen: 'screen' } },
    'react-native': { Platform: { OS: 'ios' }, PlatformColor: () => '' },
    '@/copy': { copy: { connect: {} } },
    '@/notifications/native': { installHandler: () => undefined },
    '@/dev/rig': { sampleRig: null },
    '@/state/appState': { useAppState: () => ({ gather: { identity: hasFan ? {} : null } }) },
    '@/tally/errors': { installErrorCapture: () => undefined },
    '@/theme/tokens': { useTokens: () => ({ c: {} }) },
  };
  const exports = {} as { default: () => ReactElement<Props>; GuardedStack: () => ReactElement<Props> };
  vm.runInNewContext(layout, { exports, require: (name: string) => stubs[name] ?? {} });
  return exports;
}

/** What the router does with `route` for a phone that holds a Fan or none: the href it redirects to, or 'stays'. */
function redirect(route: string, hasFan: boolean): string {
  const exports = screens(hasFan);
  const guardedRedirects = new Map<string, string | undefined>();
  React.Children.forEach(exports.GuardedStack().props.children, (group) => {
    const { guard, redirectTo, children } = (group as ReactElement<Props>).props;
    if (guard !== false) return;
    React.Children.forEach(children, (screen) => guardedRedirects.set((screen as ReactElement<{ name: string }>).props.name, redirectTo));
  });
  const Probe = () => useGuardRedirect(route) ?? 'stays';
  return renderToStaticMarkup(React.createElement(GuardContextProvider, { node: root, guardedRedirects }, React.createElement(Probe)));
}

test('with no Fan a launch lands on the first screen, not on Connect', () => {
  assert.equal(redirect('player', false), '/welcome');
  assert.equal(redirect('notifications', false), '/welcome');
  assert.equal(redirect('(tabs)', false), '/welcome');
  assert.equal(redirect('welcome', false), 'stays');
});

test('with a Fan a launch stays on the tabs, and the first screen gives way to them', () => {
  assert.equal(redirect('(tabs)', true), 'stays');
  assert.equal(redirect('welcome', true), '/(tabs)');
});

test('the only first-run questions mount through the launch cover', () => {
  const parents: unknown[] = [];
  function walk(node: ReactElement<Props>) {
    React.Children.forEach(node.props.children, (child) => {
      if (!React.isValidElement<Props>(child)) return;
      if (child.type === 'questions') parents.push(node.type);
      walk(child);
    });
  }
  walk(screens(true).default());
  assert.deepEqual(parents, ['launch']);
});
