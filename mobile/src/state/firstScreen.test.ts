/// <reference types="node" />
/**
 * Where a launch lands: the root layout's real guards and the real route files, through expo-router's own choice of
 * where a guarded route redirects. Reading `Stack.Protected` is stood in, as is everything native.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type { ReactNode } from 'react';

import { drawn, load } from '../../test/compile';
import { root } from '../../test/router';

const require = createRequire(import.meta.url);
const React = require('react') as typeof import('react');
const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup: (node: ReactNode) => string };
const { GuardContextProvider, useResolvedGuard } = require('expo-router/build/layouts/GuardContext');
const { useBlockedReplacements } = require('expo-router/build/layouts/blockedRoutes');

type Drawn = { type: unknown; props: { children?: Drawn | Drawn[]; name: string; guard?: boolean; redirectTo?: string } };

/** Every element the root layout draws on a phone with a Fan or none. */
function layout(hasFan: boolean, settingUp = false) {
  const stubs: Record<string, unknown> = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useEffect: () => undefined, useRef: () => ({}) },
    '@/components/player/launchCover': { LaunchCover: 'launch' },
    '@/components/FirstRunAsk': { FirstRunAsk: 'questions' },
    'expo-router': { usePathname: () => '/', Stack: { Protected: 'protected', Screen: 'screen' } },
    'react-native': { Platform: { OS: 'ios' }, PlatformColor: () => '' },
    '@/copy': { copy: { connect: {} } },
    '@/notifications/native': { installHandler: () => undefined },
    '@/dev/rig': { sampleRig: null },
    '@/state/appState': { useAppState: () => ({ settingUp, gather: { identity: hasFan ? {} : null } }) },
    '@/tally/errors': { installErrorCapture: () => undefined },
    '@/tally/Sharing': { useSharing: () => ({ sharing: null }) },
    '@/theme/tokens': { useTokens: () => ({ c: {} }) },
  };
  return drawn(load<{ default: () => Drawn }>(new URL('../app/_layout.tsx', import.meta.url), (id) => stubs[id]).default());
}

/** What the router shows for `route` on a phone with a Fan or none: a redirect's link, a blocked route's stand-in, or 'stays'. */
function redirect(route: string, hasFan: boolean, settingUp = false): string {
  const failing = layout(hasFan, settingUp).filter(({ type, props }) => type === 'protected' && props.guard === false);
  const guardedRedirects = new Map(failing.flatMap((group) => drawn(group).filter(({ type }) => type === 'screen').map(({ props }) => [props.name, group.props.redirectTo])));
  const Probe = () => {
    const blocked = useBlockedReplacements(root.contextKey);
    const link = useResolvedGuard({ routeName: route })?.href;
    return link ?? (blocked?.has(route) ? blocked.get(route)?.name ?? 'nowhere' : 'stays');
  };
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
  assert.equal(redirect('welcome', true), '(tabs)');
});

test('a pending setup shuts the tabs and every sheet but Connect, on a launch too', () => {
  for (const route of ['welcome', '(tabs)', 'player', 'bought-by', 'filters', 'usage']) assert.equal(redirect(route, true, true), 'notifications', route);
  for (const route of ['notifications', 'connect']) assert.equal(redirect(route, true, true), 'stays', route);
});

test('the only first-run questions mount through the launch cover', () => {
  const all = layout(true);
  const questions = (under: Drawn[]) => under.filter(({ type }) => type === 'questions').length;
  assert.equal(questions(all), 1);
  assert.equal(questions(drawn(all.find(({ type }) => type === 'launch') ?? null)), 1);
});
