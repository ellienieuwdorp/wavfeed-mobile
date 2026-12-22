/// <reference types="node" />
/** The real Feed screen over a stood-in read: what stands on the page before the store answers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { copy } from '@/copy';

import { drawn, load } from '../../test/compile';

type Element = { type: unknown; props: { children?: unknown } };

test('Feed draws its skeleton until the first read answers, and nothing under the launch cover', () => {
  let answer: object | null = null;
  let uncovered = false;
  const jsx = (type: unknown, props: object) => ({ type, props });
  const stubs: Record<string, unknown> = {
    react: { useLayoutEffect: () => undefined }, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { View: 'View' }, 'expo-router': { useNavigation: () => null },
    'react-native-reanimated': { default: { ScrollView: 'ScrollView' } }, '@/copy': { copy },
    '@/components/AppBar': { useAppBar: () => ({ wrap: (page: unknown) => page }) }, '@/components/player/Dock': { useDockClearance: () => 0 },
    '@/components/FirstLoad': { FirstLoad: 'skeleton' }, '@/components/discovery/Discovery': { Discovery: 'discovery' },
    '@/components/ScreenHeader': { ScreenHeader: 'header' }, '@/lib/launch': { useLaunchFinished: () => uncovered }, '@/lib/useNow': { useNow: () => new Date() },
    '@/state/appState': { useLiveQuery: () => answer }, '@/theme/tokens': { useTokens: () => ({ type: {} }) },
  };
  const feed = load<{ default: () => Element }>(new URL('../app/(tabs)/(feed)/index.tsx', import.meta.url), (id) => stubs[id]);
  const page = () => drawn(feed.default()).map(({ type }) => type).filter((type) => type === 'skeleton' || type === 'discovery');
  assert.deepEqual(page(), []);
  uncovered = true;
  assert.deepEqual(page(), ['skeleton']);
  answer = { newFromPages: [], boughtByFollowed: [], inTheirOwnWords: [] };
  assert.deepEqual(page(), ['discovery']);
});
