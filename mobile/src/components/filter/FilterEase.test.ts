/// <reference types="node" />
/** The release lists' cells while the Filters sheet opens, changes and closes, through the real window, cells and sheet.
 * React keeps a row and its artwork mounted while its cell's element keeps one type. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { drawn, hooks, load } from '../../../test/compile';
import * as listeners from '@/lib/listeners';
import * as filter from '@/domain/releaseFilter';
import * as filterSettings from '@/state/filterSettings';
import * as rowMetrics from '../rowMetrics';
import * as rowWindow from '../rowWindow';

type Cell = { type: unknown; props: { style?: { position?: string }; entering?: unknown; exiting?: unknown; layout?: unknown } };
const { NOTHING_CHOSEN, withTag } = filterSettings;
const dub = withTag(NOTHING_CHOSEN, 'dub', true);
/** Stands for whatever a module asks of a native one: any member, any call, and nothing once printed or added. */
const native: unknown = new Proxy(() => undefined, { get: (_, key) => key === Symbol.toPrimitive ? () => '' : native, apply: () => native });

for (const reduce of [false, true]) {
  test(`the sheet remounts no row and only a change ${reduce ? 'is drawn, at once with reduce motion on' : 'eases them'}`, (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let use = hooks();
    let woken = 0;
    const jsx = (type: unknown, props: object) => ({ type, props });
    const stubs: Record<string, unknown> = {
      react: {
        useState: (first: unknown) => use.useState(first), useRef: (first: unknown) => use.useRef(first), useEffect: (run: () => void, deps: unknown[]) => use.useEffect(run, deps),
        useLayoutEffect: () => undefined, useMemo: (make: () => unknown) => make(), useCallback: (run: unknown) => run, memo: (type: unknown) => type, useDeferredValue: (value: unknown) => value,
        useSyncExternalStore: (subscribe: (wake: () => void) => () => void, read: () => unknown) => { use.useEffect(() => subscribe(() => { woken++; }), []); return read(); },
      },
      'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': { Platform: { OS: 'ios' }, PlatformColor: () => '', View: 'View', useWindowDimensions: () => ({ width: 400, height: 800 }) },
      'react-native-reanimated': { __esModule: true, default: { View: 'Animated.View', ScrollView: 'ScrollView' }, Easing: native, FadeIn: native, makeMutable: () => native, useReducedMotion: () => reduce, createAnimatedComponent: () => 'FlatList', useAnimatedScrollHandler: () => null, useComposedEventHandler: () => null },
      '@/lib/a11y': { useScreenReader: () => false }, '@/player/motion': { useReduceMotion: () => reduce }, './PullWave': { usePullTranslation: () => undefined },
      './ReleaseRow': { MIN_HEIGHT: 68, ListWidth: 'width' }, './rowMetrics': rowMetrics, '../rowMetrics': rowMetrics, './rowWindow': rowWindow,
      '@/lib/listeners': listeners, '@/domain/releaseFilter': filter, '@/state/filterSettings': filterSettings,
      '@/state/releaseFilter': { useReleaseFilter: () => ({ settings: null, view: null }) },
    };
    const run = <T>(file: string) => load<T>(new URL(file, import.meta.url), (id) => stubs[id] ?? native, { setTimeout, clearTimeout });
    const ease = run<typeof import('./FilterEase')>('./FilterEase.tsx');
    stubs['./filter/FilterEase'] = stubs['@/components/filter/FilterEase'] = ease;
    const { ReleaseWindow } = run<{ ReleaseWindow: unknown }>('../ReleaseWindow.tsx');
    const sheet = run<{ default: () => unknown }>('../../app/filters.tsx').default;
    /** `draw` over hooks of its own, as a component mounted apart. */
    const mounted = <T>(draw: () => T) => { const own = hooks(); return { draw: () => { use = own; own.restart(); return draw(); }, unmount: own.unmount }; };
    let chosen = NOTHING_CHOSEN;
    const list = mounted(() => ease.useListFilter(chosen, true));
    const after = (ms: number) => { t.mock.timers.tick(ms); return list.draw(); };
    const props = { data: ['header', 'item:a:1', 'item:a:2'], renderItem: () => null, bands: {}, appBar: { scroll: {}, wrap: (all: unknown) => all } };
    const cells = mounted(() => [...drawn({ type: ReleaseWindow, props } as Cell).filter((at) => at.props.style?.position), ease.FilterEaseCardCell({} as never) as Cell]);
    /** Each cell's type and how many layout animations it carries. */
    const read = () => cells.draw().map(({ type, props: { entering, exiting, layout } }) => [type, [entering, exiting, layout].filter(Boolean).length]);
    list.draw();
    after(2000);
    const rest = read();
    assert.deepEqual(rest.map(([, count]) => count), [0, 0, 0, 0], 'a cell at rest follows every relayout');
    const eased = rest.map(([type]) => [type, reduce ? 0 : 3]);
    for (let opened = 0; opened < 2; opened++) {
      const open = mounted(sheet);
      for (const step of [open.draw, open.unmount]) {
        step();
        after(2000);
        assert.deepEqual([read(), woken], [rest, 0]);
      }
    }
    for (chosen of [dub, withTag(dub, 'ambient', true), NOTHING_CHOSEN]) {
      assert.notEqual(after(0), chosen);
      assert.deepEqual(read(), eased, 'set before the new rows render');
      assert.equal(after(150), chosen);
      assert.deepEqual(read(), eased);
      for (const ms of [0, 120, 2000]) after(ms);
      assert.deepEqual(read(), rest);
    }
  });
}
