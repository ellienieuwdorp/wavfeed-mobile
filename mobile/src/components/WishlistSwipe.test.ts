/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compile } from '../../test/compile';
import * as swipe from '../wishlist/swipe';

test('a queued swipe and its Undo still address the release under the finger after recycling', () => {
  const handles: Array<{ value: unknown }> = [];
  let at = 0;
  function useSharedValue(initial: unknown) {
    const handle = (handles[at++] ??= { value: initial });
    return { get: () => handle.value, set: (value: unknown) => { handle.value = value; } };
  }
  const events = new Map<string, (...args: unknown[]) => void>();
  const pan = new Proxy({}, {
    get: (_, key: string) => (fn: (...args: unknown[]) => void) => { events.set(key, fn); return pan; },
  });
  const queued: (() => void)[] = [];
  const writes: string[] = [];
  let undo: () => void = () => assert.fail('Undo was not offered');
  const imports: Record<string, unknown> = {
    react: {
      createContext: () => ({}), useCallback: (fn: unknown) => fn, useState: () => [false, () => undefined],
      useLayoutEffect: (run: () => void) => run(), useMemo: (make: () => unknown) => make(),
    },
    'react/jsx-runtime': { jsx: () => null, jsxs: () => null },
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: () => ({}) } },
    'react-native-reanimated': { default: {}, useSharedValue, useAnimatedStyle: () => null },
    'react-native-gesture-handler': { Gesture: { Pan: () => pan } },
    'react-native-worklets': { scheduleOnRN: (run: (...args: unknown[]) => void, ...args: unknown[]) => queued.push(() => run(...args)) },
    '@/theme/tokens': { useTokens: () => ({ c: {} }) },
    '@/lib/haptics': { turnedOnHaptic: () => undefined },
    '@/copy': { copy: { swipe: {} } },
    '@/wishlist/swipe': swipe,
    '@/wishlist/state': { useWishlistPress: () => ({ itemId }: { itemId: string }, verb: string) => !!writes.push(verb + itemId) },
    './noticeState': { useNotice: () => ({ show: ({ action }: { action: { onPress: () => void } }) => { undo = action.onPress; } }) },
  };
  const exports = {} as { WishlistSwipe: (props: unknown) => void };
  compile(new URL('./WishlistSwipe.tsx', import.meta.url)).runInNewContext({ exports, require: (name: string) => imports[name] ?? {} });
  function draw(itemId: string) {
    at = 0;
    exports.WishlistSwipe({ release: { itemType: 'a', itemId }, width: 400, membership: { known: true, on: false } });
  }
  draw('1');
  events.get('onBegin')?.();
  events.get('onStart')?.();
  events.get('onUpdate')?.({ translationX: 250 });
  draw('2');
  events.get('onEnd')?.({}, true);
  draw('3');
  for (const run of queued) run();
  undo();
  assert.deepEqual(writes, ['add1', 'remove1']);
});
