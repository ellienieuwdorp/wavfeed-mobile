/// <reference types="node" />
/**
 * Both production New releases screens, their clock, provider, filter store and live-query hook over a real SQLite store.
 * React hook scheduling and native elements are stood in; classification, query invalidation and displayed list
 * data run their production owners. This does not render native rows or exercise background timer delivery.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { compile } from '../../test/compile';
import * as copy from '@/copy';
import { UPCOMING_MAX_RELEASES } from '@/domain/upcoming';
import * as selection from '@/notifications/visit/selection';
import * as historyIdle from '@/lib/historyIdle';
import * as listeners from '@/lib/listeners';
import * as weekSections from '@/lib/weekSections';
import * as newReleases from '@/domain/newReleases';
import { fold } from '@/store/projection';
import { readNewReleases } from '@/store/queries';
import * as endpoints from '@/domain/endpoints';
import * as releaseFilter from '@/domain/releaseFilter';
import { CRUMBS_PAGE_ENDPOINT, type BandcampDocument } from '@/bandcamp/wire';
import { EMPTY_GATHER_STATE, type GatherState } from '@/fetcher/sink';

import { BAND_ID, bandDetailsPayload, discographyItem, feedPayload, followingBandsFirstPage, PREORDER_ITEM_ID, PREORDER_URL, preorderNrEntry, preorderTralbumBlob, releasePagePayload } from '../../test/fixtures';
import { testDb } from '../../test/nodeDb';
import { countForProjection, insertRawDocument } from '../store/rawDocuments';
import type { AppState } from './appState';
import * as filterSettings from './filterSettings';
import type { FilterSettings } from './filterSettings';
import type * as ReleaseFilter from './releaseFilter';
import * as standing from './standing';
import { keyedRows } from '../components/rowData';
import * as historyReads from './historyReads';
import * as gatherSink from './gatherSink';
import * as land from './land';
import * as mountedScreens from './mountedScreens';
import * as storeHandle from './storeHandle';

type Element = { readonly type: unknown; readonly props: { readonly data: readonly Item[]; readonly children?: readonly (Element | null)[] } };
type Item = { readonly kind: string; readonly key: string; readonly clear?: () => void; readonly filteredBy?: string; readonly explanation?: string; readonly day?: string; readonly heardDay?: string; readonly tracksOut?: number | null; readonly numTracks?: number | null; readonly cards?: readonly { readonly day: string; readonly out: string }[] };
type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void };

function load(file: string, imports: Record<string, unknown>) {
  const module = { exports: {} as Record<string, unknown> };
  compile(new URL(file, import.meta.url)).runInNewContext({
    module, exports: module.exports, Date, setInterval, clearInterval, setTimeout, clearTimeout,
    require: (name: string) => { assert.ok(name in imports, `unexpected dependency ${name}`); return imports[name]; },
  });
  return module.exports;
}

type FilterRig = { params: { people?: string } };

const settle = () => new Promise<void>((done) => setImmediate(done));

function mount(file: string, db: SQLiteDatabase, provider = false, filter: FilterRig = { params: {} }) {
  const screenSlots: Slot[] = [];
  const providerSlots: Slot[] = [];
  let slots = screenSlots;
  const contexts = new Map<symbol, unknown>();
  let detail: GatherState = EMPTY_GATHER_STATE;
  let rowValue: unknown;
  let contextValue: AppState | null = null;
  let storeVersion = 0;
  let focused = true;
  let filtersOpen = false;
  let settled = true;
  let route = '/releases';
  let cursor = 0;
  let dirty = true;
  let pending: (() => void)[] = [];
  let result: Element;
  const slot = () => slots[cursor++] ?? (slots[cursor - 1] = {});
  const changes = (before: readonly unknown[] | undefined, next: readonly unknown[]) => before === undefined || before.length !== next.length || next.some((value, i) => !Object.is(value, before[i]));
  const hooks = {
    createContext: (initial: unknown) => { const key = Symbol('ctx'); contexts.set(key, initial); return key; },
    useContext: (key: symbol) => typeof contexts.get(key) === 'number' ? (provider ? storeVersion : 0) : (provider ? contextValue : ({ db })),
    startTransition: (fn: () => void) => fn(),
    useState: (initial: unknown) => {
      const at = slot();
      if (!('value' in at)) at.value = typeof initial === 'function' ? initial() : initial;
      return [at.value, (next: unknown) => { const v = typeof next === 'function' ? next(at.value) : next; if (!Object.is(v, at.value)) { at.value = v; dirty = true; } }];
    },
    useMemo: (fn: () => unknown, deps: readonly unknown[]) => {
      const at = slot();
      if (changes(at.deps, deps)) { at.value = fn(); at.deps = deps; }
      return at.value;
    },
    useCallback: (fn: unknown, deps: readonly unknown[]) => hooks.useMemo(() => fn, deps),
    useRef: (initial: unknown) => hooks.useMemo(() => ({ current: initial }), []),
    useEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => {
      const at = slot();
      if (!changes(at.deps, deps)) return;
      at.deps = deps;
      pending.push(() => { at.cleanup?.(); at.cleanup = effect() || undefined; });
    },
    useSyncExternalStore: (subscribe: (listener: () => void) => () => void, read: () => unknown) => {
      const at = slot();
      at.cleanup ??= subscribe(() => { dirty = true; });
      return read();
    },
    useEffectEvent: (fn: (...args: unknown[]) => unknown) => { const at = slot(); at.value = fn; return (...args: unknown[]) => (at.value as typeof fn)(...args); },
  };
  const element = (type: unknown, props: Element['props'] & { value?: AppState | GatherState | { standing: string } | number }) => {
    if (typeof type === 'symbol' && contexts.has(type) && props.value !== undefined) {
      if (typeof props.value === 'number') storeVersion = props.value;
      else if ('putRawFoldLater' in props.value) contextValue = props.value;
      else if ('storiesSoFar' in props.value) detail = props.value;
      else rowValue = props.value;
    }
    return { type, props };
  };
  const jsx = { jsx: element, jsxs: element };
  const state = load('./appState.tsx', {
    react: hooks, 'react/jsx-runtime': jsx, 'expo-router': { useIsFocused: () => focused },
    '@/components/Failed': {}, '@/components/Replaying': {}, '@/lib/historyIdle': historyIdle,
    '@/theme/tokens': { appearance: { restore: async () => undefined } },
    '@/domain/endpoints': endpoints, '@/fetcher/sink': { EMPTY_GATHER_STATE },
    '@/tally/errors': { reportCode: () => assert.fail('query failed') },
    '@/notifications/ui/firstRun': { loadSetup: async () => undefined, useSetupFan: () => 25 },
    '@/wishlist/membership': {}, './standing': standing, './gatherSink': gatherSink, './historyReads': historyReads, './land': land,
    './mountedScreens': mountedScreens, './storeHandle': { ...storeHandle, openSharedStore: async () => db },
  });
  const clock = load('../lib/useNow.ts', { react: hooks });
  const store = load('./releaseFilter.ts', {
    react: hooks, '@/lib/listeners': listeners, '@/notifications/visit/selection': selection, '@/tally/errors': { reportCode: () => assert.fail('filter read failed') }, './appState': state, './filterSettings': filterSettings,
  }) as typeof ReleaseFilter;
  const tabs = [{ name: '(feed)' }, { name: 'releases' }, { name: 'settings' }];
  type Listener = (event: { data: { state: { index: number; routes: typeof tabs } } }) => void;
  const heard = new Set<Listener>();
  const nav = { addListener: (type: string, listener: Listener) => { assert.equal(type, 'state'); heard.add(listener); return () => heard.delete(listener); } };
  const layout = load('../app/(tabs)/releases/_layout.tsx', {
    react: hooks, 'react/jsx-runtime': jsx, 'expo-router': { useNavigation: () => nav, usePathname: () => filtersOpen ? '/filters' : route },
    '@/lib/launch': { useTabsWarm: () => settled },
    '@/components/TabStack': {}, '@/copy': copy, '@/state/appState': state, '@/state/releaseFilter': store,
    '@/components/filter/FilterButton': { FILTERS_ROUTE: '/filters' }, '@/lib/useNow': clock, '@/store/queries': { readNewReleases },
  }).default as () => unknown;
  const screen = load(file, {
    react: hooks, 'react/jsx-runtime': jsx, 'react-native': { FlatList: 'FlatList' },
    'react-native-reanimated': { createAnimatedComponent: (component: unknown) => component },
    'expo-router': {
      useLocalSearchParams: () => filter.params,
      useNavigation: () => ({ setParams: (params: { people?: string }) => { filter.params = { ...filter.params, ...params }; dirty = true; } }),
    },
    '@/components/filter/NothingMatches': {}, '@/domain/releaseFilter': releaseFilter, '@/state/filterSettings': filterSettings,
    // The beat and the easing are timing, stood in as useDeferredValue is: the list applies the settings at once.
    '@/components/filter/FilterEase': { useReleaseCells: () => ({}), FilterEaseCell: 'FilterEaseCell', useListFilter: (settings: FilterSettings | null) => settings },
    '@/state/releaseFilter': store,
    '@/components/AppBar': { useAppBar: () => ({ scroll: {}, wrap: (list: unknown) => list }) },
    '@/components/EmptyState': {}, '@/components/discovery/Discovery': {}, '@/components/GapRow': {}, '@/components/player/Dock': { useDockClearance: () => 0 },
    '@/components/rowData': { keyedRows: (rows: Item[]) => {
      const list = keyedRows(rows, ({ item }) => item);
      return { data: list.data.map((_, index) => list.renderItem({ index })) };
    } },
    '@/components/ReleaseWindow': {}, '@/components/ReleaseRow': { ROW_LIST: {} }, '@/components/ScreenHeader': {}, '@/components/UpcomingShelf': {}, '@/components/WeekHead': { useWeekBands: () => ({}) },
    '@/copy': copy, '@/lib/useNow': clock, '@/lib/weekSections': weekSections, '@/state/appState': state,
    '@/domain/newReleases': newReleases, '@/theme/tokens': { useTokens: () => ({ c: {} }) },
  });
  const render = () => {
    let renders = 0;
    while (dirty) {
      assert.ok(renders++ < 30, 'hook state must settle');
      dirty = false;
      if (provider) {
        slots = providerSlots;
        cursor = 0;
        (state.AppStateProvider as (props: { children: null }) => unknown)({ children: null });
      }
      slots = screenSlots;
      cursor = 0;
      if (!provider || contextValue !== null) {
        layout();
        result = (screen.default as () => Element)();
      }
      const effects = pending;
      pending = [];
      for (const effect of effects) effect();
    }
  };
  return {
    /** Draws again on the next read, as a changed route param would. */
    touch: () => { dirty = true; },
    read: async () => {
      render();
      await settle();
      render();
      await settle();
      render();
      // Upcoming draws the bar's fill after its list, so its root holds the list.
      return (result.props.children?.find((child) => child?.type === 'FlatList') ?? result).props.data;
    },
    rows: () => rowValue,
    detail: () => detail,
    version: () => storeVersion,
    app: () => { assert.ok(contextValue); return contextValue; },
    store,
    launch(path: string, gone: boolean) { route = path; settled = gone; dirty = true; },
    openFilters: () => { focused = false; filtersOpen = true; dirty = true; },
    select: (name: string) => heard.forEach((listener) => listener({ data: { state: { index: tabs.findIndex((tab) => tab.name === name), routes: tabs } } })),
    focus: (on: boolean) => { focused = on; dirty = true; },
    unmount: () => [...screenSlots, ...providerSlots].forEach((at) => at.cleanup?.()),
  };
}

/** A five-Track public pre-order page, with inert URLs authored for this boundary. */
function previewPage(playing: number): BandcampDocument {
  return {
    endpoint: 'release_page', fetchedAt: new Date().toISOString(),
    payload: releasePagePayload({
      itemId: PREORDER_ITEM_ID, itemUrl: PREORDER_URL,
      tralbum: {
        current: { id: PREORDER_ITEM_ID, type: 'album', band_id: BAND_ID, release_date: '13 Oct 2026 00:00:00 GMT', publish_date: '29 Sep 2026 00:00:00 GMT' },
        is_preorder: true,
        trackinfo: Array.from({ length: 5 }, (_, i) => ({
          id: i < playing ? 101 + i : null, track_id: 101 + i, track_num: i + 1, title: `Track ${i + 1}`, streaming: 1,
          unreleased_track: i >= playing, file: i < playing ? { 'mp3-128': `https://audio.invalid/${101 + i}` } : null,
        })),
      },
    }),
  };
}

/** The "1/4" badge the Upcoming list draws on the shelf-held Release's row. */
function badgeOf(items: readonly Item[]): string | null | undefined {
  const item = items.find((entry) => entry.key === `a:${PREORDER_ITEM_ID}`);
  return item === undefined ? undefined : copy.tracksOutBadge(item.tracksOut ?? null, item.numTracks ?? null);
}

async function seedUndetailedUpcoming(db: SQLiteDatabase) {
  await insertRawDocument(db, { endpoint: 'following_bands', payload: followingBandsFirstPage(), fetchedAt: '2026-09-29T10:00:00.000Z' });
  await insertRawDocument(db, {
    endpoint: 'band_details', fetchedAt: '2026-09-29T10:01:00.000Z',
    payload: bandDetailsPayload({ items: [discographyItem({ item_id: PREORDER_ITEM_ID, release_date: '13 Oct 2026 00:00:00 GMT', item_url: PREORDER_URL })] }),
  });
  await fold(db);
}

async function mountedUpcoming(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse('2026-10-12T12:00:00.000Z') });
  const db = await testDb(t);
  await seedUndetailedUpcoming(db);
  const at = mount('../app/(tabs)/releases/upcoming.tsx', db, true);
  t.after(at.unmount);
  return { db, at };
}

test('progress updates reach the header without waking screens or rows until standing changes', async (t) => {
  const { at } = await mountedUpcoming(t);
  await at.read();
  const identity = { fanId: 25, username: 'test' };
  at.app().setGather({ ...at.detail(), identity, pausedReason: null });
  await at.read();
  const app = at.app(), rows = at.rows();
  app.setGather({ ...at.detail(), identity: { ...identity }, storiesSoFar: 100, phase: 'walking' });
  await at.read();
  assert.deepEqual([at.detail().storiesSoFar, app.settingUp], [100, true]);
  assert.equal(at.app(), app);
  assert.equal(at.rows(), rows);
  app.setGather({ ...at.detail(), pausedReason: 'logged_out' });
  await at.read();
  assert.deepEqual([at.app().gather.pausedReason, at.app().settingUp], ['logged_out', false]);
  assert.notEqual(at.rows(), rows);
});

test('a preview page refreshes mounted Upcoming facts; duplicate pages, coalesced writes and an unfocused screen respect their gates', async (t) => {
  const { db, at } = await mountedUpcoming(t);
  assert.equal(badgeOf(await at.read()), null, 'the shelf-held Release initially has no page-derived badge');
  const first = previewPage(1);
  assert.equal((await at.app().putRaw(first)).deduped, false);
  assert.equal((await db.getFirstAsync<{ n: number }>('select num_tracks as n from releases where item_id = ?', [PREORDER_ITEM_ID]))?.n, 5);
  assert.equal(badgeOf(await at.read()), '1/5', 'the preview fold must reach the mounted Upcoming query without a gather');
  const version = at.version();
  assert.equal((await at.app().putRaw({ ...first, fetchedAt: new Date(Date.now() + 1).toISOString() })).deduped, true);
  await at.read();
  assert.equal(at.version(), version, 'an identical page does not invalidate the view');
  await at.app().putRaw(previewPage(2));
  await at.app().putRaw(previewPage(3));
  assert.equal(badgeOf(await at.read()), '1/5', 'rapid pages share the existing trailing invalidation');
  t.mock.timers.tick(1_999);
  assert.equal(badgeOf(await at.read()), '1/5');
  t.mock.timers.tick(1);
  assert.equal(badgeOf(await at.read()), '3/5');
  assert.equal(at.version(), version + 1, 'both admitted pages share one version move');
  at.focus(false);
  await at.read();
  await at.app().putRaw(previewPage(4));
  t.mock.timers.tick(2_000);
  assert.equal(badgeOf(await at.read()), '3/5', 'a hidden screen retains its last followed version');
  t.mock.timers.tick(9_999);
  assert.equal(badgeOf(await at.read()), '3/5');
  t.mock.timers.tick(1);
  assert.equal(badgeOf(await at.read()), '4/5', 'the settled hidden screen follows the successful preview fold');
  const after = at.version();
  await at.app().putRaw({ endpoint: CRUMBS_PAGE_ENDPOINT, payload: { url: PREORDER_URL, status: 200, bytes: 50 }, fetchedAt: new Date().toISOString() });
  await at.read();
  assert.equal(at.version(), after, 'a crumb extract projects no visible Release facts');
});

test('open Filters follows new batches even while the list behind it lacks focus', async (t) => {
  const { at } = await mountedUpcoming(t);
  await at.read();
  at.openFilters();
  await at.read();
  for (const n of [2, 3]) {
    const items = Array.from({ length: n }, (_, i) => discographyItem({ item_id: PREORDER_ITEM_ID + i, release_date: '13 Oct 2026 00:00:00 GMT' }));
    await at.app().putRaw({ endpoint: 'band_details', fetchedAt: new Date().toISOString(), payload: bandDetailsPayload({ items }) });
    t.mock.timers.tick(2_000);
    await at.read();
    const { view, settings } = at.store.useReleaseFilter();
    assert.ok(view);
    assert.equal(releaseFilter.filterNewReleases(view, filterSettings.toReleaseFilter(settings)).matching, n, 'open Filters follows each incoming batch');
  }
});

test('a preview page whose fold fails keeps the mounted answer and version while retaining its Raw Document', async (t) => {
  const { db, at } = await mountedUpcoming(t);
  assert.equal(badgeOf(await at.read()), null);
  const version = at.version();
  await db.execAsync("create trigger full before update on releases begin select raise(abort, 'database or disk is full'); end");
  await assert.rejects(at.app().putRaw(previewPage(1)), /database or disk is full/);
  t.mock.timers.tick(12_000);
  const answer = await at.read();
  assert.equal(at.version(), version);
  assert.equal(badgeOf(answer), null);
  assert.equal((await countForProjection(db)).waiting, 1, 'the failed fold retains the committed observation');
});

async function seedPreorder(db: SQLiteDatabase) {
  await insertRawDocument(db, {
    endpoint: 'fan_dash_feed_updates', payload: feedPayload({ entries: [preorderNrEntry()] }), fetchedAt: '2026-09-29T10:00:00.000Z',
  });
  await insertRawDocument(db, {
    endpoint: 'release_page', payload: releasePagePayload({ itemId: PREORDER_ITEM_ID, itemUrl: PREORDER_URL, tralbum: preorderTralbumBlob() }), fetchedAt: '2026-09-29T10:05:00.000Z',
  });
  await fold(db);
}

for (const file of ['../app/(tabs)/releases/index.tsx', '../app/(tabs)/releases/upcoming.tsx']) {
  test(`${file}: offline clock ticks update local labels and release the shelf at GMT midnight`, async (t) => {
    const previousTZ = process.env.TZ;
    process.env.TZ = 'Europe/Amsterdam';
    t.after(() => { if (previousTZ === undefined) delete process.env.TZ; else process.env.TZ = previousTZ; });
    // Start just before local midnight; the release day is still ahead in GMT at local 00:00.
    t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.parse('2026-10-12T21:59:59.000Z') });
    const db = await testDb(t);
    await seedPreorder(db);
    const at = mount(file, db);
    t.after(at.unmount);
    const label = (items: readonly Item[]) => file.endsWith('/index.tsx') ? items.find((item) => item.kind === 'shelf')?.cards?.[0]?.day : items.find((item) => item.key === `a:${PREORDER_ITEM_ID}`)?.day;
    // A card's day and an Upcoming row's day both carry the month, with no "out" and no weekday (amended by the author 2026-10-14).
    const [before, onTheDay] = ['13 Oct', 'Today'];
    const first = await at.read();
    assert.equal(label(first), before);
    const heard = file.endsWith('/index.tsx') ? first.find((item) => item.kind === 'shelf')?.cards?.[0]?.out : first.find((item) => item.key === `a:${PREORDER_ITEM_ID}`)?.heardDay;
    assert.equal(heard, 'out Tue 13 Oct', 'the label keeps the weekday the eyebrow leaves out');
    t.mock.timers.tick(30_000);
    assert.equal(label(await at.read()), onTheDay, 'labels follow local midnight while the Release remains Upcoming');
    t.mock.timers.tick(7_170_000);
    assert.equal(new Date().getHours(), 1);
    assert.equal(new Date().getUTCDate(), 12);
    assert.equal(label(await at.read()), onTheDay);
    t.mock.timers.tick(30_000);
    assert.equal(new Date().getHours(), 2);
    assert.equal(new Date().getUTCDate(), 13);
    const items = await at.read();
    if (file.endsWith('/index.tsx')) {
      assert.equal(items.some((item) => item.kind === 'shelf'), false, 'GMT midnight removes the Upcoming shelf without a store change');
      const released = items.find((item) => item.kind === 'release' && item.key === `item:a:${PREORDER_ITEM_ID}`);
      assert.ok(released, 'the released weeks receive the held Release');
      assert.deepEqual([released.day, released.heardDay], [undefined, 'Today'], 'a released row draws no day line and its label still says the day');
    } else {
      assert.equal(items.map((item) => item.kind).join(','), 'empty', 'GMT midnight removes the Release from the full Upcoming list');
    }
  });
}

const SAVED_4: FilterSettings = { people: { on: true, min: 4 }, tags: ['dub'] };

test("New releases shows ?people=1 at 1+ with the Fan's tags for the visit, writes nothing, and leaving the tab restores what is saved", async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.parse('2026-10-12T10:00:00.000Z') });
  const db = await testDb(t);
  await seedPreorder(db);
  await filterSettings.writeFilterSettings(db, SAVED_4);
  const rig: FilterRig = { params: { people: '1' } };
  const at = mount('../app/(tabs)/releases/index.tsx', db, false, rig);
  t.after(at.unmount);
  const pill = (items: readonly Item[]) => (items.find((item) => item.kind === 'header') as Item & { filteredBy: string | null }).filteredBy;
  const items = await at.read();
  assert.equal(rig.params.people, undefined, 'the param is cleared once taken');
  assert.equal(pill(items), 'Filtered by 1+ you follow\u00a0· dub');
  // Nobody bought the one held Release, so the filter keeps nothing and names itself.
  assert.equal(items.map((item) => item.kind).join(','), 'header,nomatch');
  assert.deepEqual(await filterSettings.readFilterSettings(db), SAVED_4, 'a link writes nothing');
  // A push within the tab leaves it selected; another tab ends the visit, and no later render takes the link again.
  at.select('releases');
  assert.equal(pill(await at.read()), 'Filtered by 1+ you follow\u00a0· dub');
  at.select('(feed)');
  assert.equal(pill(await at.read()), copy.copy.filter.filteredBy(4, ['dub']));
  rig.params = { people: '1' };
  at.touch();
  assert.equal(pill(await at.read()), 'Filtered by 1+ you follow\u00a0· dub', 'following the link again is a new visit');
});

async function savedFilters(t: TestContext) {
  const db = await testDb(t);
  await filterSettings.writeFilterSettings(db, SAVED_4);
  const at = mount('../app/(tabs)/releases/index.tsx', db);
  t.after(at.unmount);
  await at.read();
  return { db, store: at.store };
}

test('an edit during a linked visit saves the settings shown with the edit, and ends the visit', async (t) => {
  const { db, store } = await savedFilters(t);
  store.followLink(db, '1');
  store.useReleaseFilter().update((held) => filterSettings.withTag(held, 'jazz', true));
  await settle();
  const edited = { people: { on: true, min: 1 }, tags: ['dub', 'jazz'] };
  assert.deepEqual(await filterSettings.readFilterSettings(db), edited);
  store.endLink(db);
  assert.deepEqual(store.useReleaseFilter().settings, edited);
});

test('?people=0 over saved people-on shows it off for the visit and keeps it on in kv; Clear saves nothing chosen', async (t) => {
  const { db, store } = await savedFilters(t);
  store.followLink(db, '0');
  assert.deepEqual(store.useReleaseFilter().settings, { people: { on: false, min: 4 }, tags: ['dub'] });
  assert.deepEqual(await filterSettings.readFilterSettings(db), SAVED_4);
  store.endLink(db);
  assert.deepEqual(store.useReleaseFilter().settings, SAVED_4);
  store.followLink(db, '0');
  store.useReleaseFilter().update(filterSettings.NOTHING_CHOSEN);
  await settle();
  assert.deepEqual(await filterSettings.readFilterSettings(db), filterSettings.NOTHING_CHOSEN);
});

test('cold and warm reminders bypass saved filters until cleared or another tab opens, retaining live release days', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.parse('2026-10-12T23:59:50Z') });
  const db = await testDb(t);
  await seedPreorder(db);
  await filterSettings.writeFilterSettings(db, SAVED_4);
  const at = mount('../app/(tabs)/releases/index.tsx', db);
  t.after(at.unmount);
  const visit = { id: 1, kind: 'releases', keys: [`a:${PREORDER_ITEM_ID}`], label: 'Weekly roundup · 12 Oct' } as const;
  at.store.startVisit(db, visit);
  const cold = await at.read();
  assert.equal(cold[0]?.filteredBy, visit.label);
  assert.equal(cold[1]?.kind, 'shelf');
  t.mock.timers.tick(30_000);
  assert.ok((await at.read()).some((item) => item.key === `item:a:${PREORDER_ITEM_ID}`));
  cold[0].clear?.();
  assert.equal((await at.read())[1]?.kind, 'nomatch');
  at.store.startVisit(db, { ...visit, id: 2, keys: ['a:999999'] });
  const stale = await at.read();
  assert.ok(stale[0]?.explanation);
  assert.ok(stale.some((item) => item.kind === 'release'));
  at.store.startVisit(db, { ...visit, id: 3, keys: [] });
  assert.equal((await at.read())[0]?.explanation, null);
  at.select('settings');
  assert.equal((await at.read())[1]?.kind, 'nomatch');
  assert.deepEqual(await filterSettings.readFilterSettings(db), SAVED_4);
});

test('one far-off announcement survives the shelf ceiling on both screens, without unrelated nearer music', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.parse('2026-10-12T12:00Z') });
  const db = await testDb(t);
  await seedUndetailedUpcoming(db);
  await db.runAsync(
    `with recursive ids(i) as (select 1 union all select i+1 from ids where i < ?)
     insert into releases (item_type, item_id, title, band_id, url, release_date, first_seen_at, last_seen_at)
     select 'a', i, 'Near', ?, '', '2026-10-13T00:00:00.000Z', '', '' from ids`,
    [UPCOMING_MAX_RELEASES, BAND_ID],
  );
  await db.runAsync("update releases set release_date = '2028-02-01T00:00:00.000Z' where item_id = ?", [PREORDER_ITEM_ID]);
  const key = `a:${PREORDER_ITEM_ID}`;
  for (const file of ['index', 'upcoming']) {
    const at = mount(`../app/(tabs)/releases/${file}.tsx`, db);
    t.after(at.unmount);
    await at.read();
    assert.equal(at.store.useReleaseFilter().view?.upcoming.length, UPCOMING_MAX_RELEASES);
    at.store.startVisit(db, { id: 1, kind: 'releases', keys: [key], label: '12 Oct' });
    const items = await at.read();
    assert.equal(items.length, 2);
    if (file === 'index') assert.equal(items[1]?.cards?.length, 1);
    else assert.equal(items[1]?.key, key);
    assert.equal(at.store.useReleaseFilter().selection?.view.upcoming[0]?.itemId, String(PREORDER_ITEM_ID));
  }
});

test('the hidden history waits for the wave, including when Feed has already loaded', async (t) => {
  const db = await testDb(t);
  await seedUndetailedUpcoming(db);
  for (const path of ['/', '/releases/upcoming']) {
    const at = mount('../app/(tabs)/releases/upcoming.tsx', db);
    t.after(at.unmount);
    at.launch(path, false);
    await at.read();
    assert.equal(at.store.useReleaseFilter().view === null, path === '/');
    at.launch(path, true);
    await at.read();
    assert.ok(at.store.useReleaseFilter().view);
  }
});
