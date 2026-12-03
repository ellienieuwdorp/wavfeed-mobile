/// <reference types="node" />
/**
 * Both production New releases screens, their clock, provider, filter store and live-query hook over a real SQLite store.
 * React hook scheduling and native elements are stood in; classification, query invalidation and displayed list
 * data run their production owners. This does not render native rows or exercise background timer delivery.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test, type TestContext } from 'node:test';
import vm from 'node:vm';
import type { SQLiteDatabase } from 'expo-sqlite';

import * as copy from '@/copy';
import * as dates from '@/lib/dates';
import * as listeners from '@/lib/listeners';
import * as weekSections from '@/lib/weekSections';
import * as newReleases from '@/domain/newReleases';
import { fold } from '@/store/projection';
import { readNewReleases } from '@/store/queries';
import * as endpoints from '@/domain/endpoints';
import * as releaseFilter from '@/domain/releaseFilter';
import { CRUMBS_PAGE_ENDPOINT, type BandcampDocument } from '@/bandcamp/wire';
import { EMPTY_GATHER_STATE } from '@/fetcher/sink';
import { GATHER_INTERVAL_MS } from '@/fetcher/cadence';

import { BAND_ID, bandDetailsPayload, discographyItem, feedPayload, followingBandsFirstPage, nrEntry, PREORDER_ITEM_ID, PREORDER_URL, preorderNrEntry, preorderTralbumBlob, releasePagePayload } from '../../test/fixtures';
import { openTestStore } from '../../test/nodeDb';
import { readKv, writeKv } from '../store/kv';
import { countForProjection, insertRawDocument } from '../store/rawDocuments';
import type { AppState } from './appState';
import * as filterSettings from './filterSettings';
import type { FilterSettings } from './filterSettings';
import type * as ReleaseFilter from './releaseFilter';
import * as gatherSink from './gatherSink';
import * as land from './land';
import * as mountedScreens from './mountedScreens';
import * as storeHandle from './storeHandle';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');
type Element = { readonly type: unknown; readonly props: { readonly data: readonly Item[]; readonly children?: readonly (Element | null)[] } };
type Item = { readonly kind: string; readonly key: string; readonly day?: string; readonly heardDay?: string; readonly tracksOut?: number | null; readonly numTracks?: number | null; readonly cards?: readonly { readonly day: string; readonly out: string }[] };
type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void };

function load(file: string, imports: Record<string, unknown>) {
  const source = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  vm.runInNewContext(source, {
    module, exports: module.exports, Date, setInterval, clearInterval, setTimeout, clearTimeout,
    require: (name: string) => { assert.ok(name in imports, `unexpected dependency ${name}`); return imports[name]; },
  }, { filename: file });
  return module.exports;
}

/** The route's params, as New releases reads them. */
type FilterRig = { params: { people?: string } };

type Store = Pick<typeof ReleaseFilter, 'useReleaseFilter' | 'publishView' | 'followLink' | 'endLink'>;

function loadStore(react: object, appState: object): Store {
  const store = load('./releaseFilter.ts', {
    react, '@/lib/listeners': listeners, '@/tally/errors': { reportCode: () => assert.fail('filter read failed') }, './appState': appState, './filterSettings': filterSettings,
  });
  return {
    useReleaseFilter: store.useReleaseFilter as Store['useReleaseFilter'],
    publishView: store.publishView as Store['publishView'],
    followLink: store.followLink as Store['followLink'],
    endLink: store.endLink as Store['endLink'],
  };
}

function mount(file: string, db: SQLiteDatabase, provider = false, filter: FilterRig = { params: {} }) {
  const screenSlots: Slot[] = [];
  const providerSlots: Slot[] = [];
  let slots = screenSlots;
  const context = { Provider: Symbol('AppStateProvider') };
  let contextValue: AppState | null = null;
  let focused = true;
  let cursor = 0;
  let dirty = true;
  let pending: (() => void)[] = [];
  let result: Element;
  const slot = () => slots[cursor++] ?? (slots[cursor - 1] = {});
  const changes = (before: readonly unknown[] | undefined, next: readonly unknown[]) => before === undefined || before.length !== next.length || next.some((value, i) => !Object.is(value, before[i]));
  const hooks = {
    createContext: () => context,
    useContext: () => provider ? contextValue : ({ db, version: 0, gather: EMPTY_GATHER_STATE }),
    useState: (initial: unknown) => {
      const at = slot();
      if (!('value' in at)) at.value = typeof initial === 'function' ? initial() : initial;
      return [at.value, (next: unknown) => {
        const value = typeof next === 'function' ? next(at.value) : next;
        if (!Object.is(value, at.value)) { at.value = value; dirty = true; }
      }];
    },
    useMemo: (fn: () => unknown, deps: readonly unknown[]) => {
      const at = slot();
      if (changes(at.deps, deps)) { at.value = fn(); at.deps = deps; }
      return at.value;
    },
    useCallback: (fn: unknown, deps: readonly unknown[]) => hooks.useMemo(() => fn, deps),
    useDeferredValue: (value: unknown) => value,
    useRef: (initial: unknown) => {
      const at = slot();
      if (!('value' in at)) at.value = { current: initial };
      return at.value;
    },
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
    useEffectEvent: (fn: (...args: unknown[]) => unknown) => {
      const at = slot();
      at.value = fn;
      return (...args: unknown[]) => (at.value as typeof fn)(...args);
    },
  };
  const element = (type: unknown, props: Element['props'] & { value?: AppState }) => {
    if (type === context.Provider) contextValue = props.value ?? null;
    return { type, props };
  };
  const jsx = { jsx: element, jsxs: element };
  const state = load('./appState.tsx', {
    react: hooks, 'react/jsx-runtime': jsx, 'expo-router': { useIsFocused: () => focused },
    '@/components/Failed': {}, '@/components/Replaying': {},
    '@/domain/endpoints': endpoints, '@/fetcher/sink': { EMPTY_GATHER_STATE },
    '@/tally/errors': { reportCode: () => assert.fail('query failed') },
    '@/wishlist/membership': {}, './gatherSink': gatherSink, './land': land,
    './mountedScreens': mountedScreens, './storeHandle': { ...storeHandle, openSharedStore: async () => db },
  });
  const clock = load('../lib/useNow.ts', { react: hooks });
  const store = loadStore(hooks, state);
  const away = { tab: 'releases', app: 'active', heard: [] as (() => void)[] };
  const listen = (_: string, listener: () => void) => { away.heard.push(listener); return () => {}; };
  const tabs = { getState: () => ({ index: 0, routes: [{ name: away.tab }] }), addListener: listen };
  const looked = load('./lastLooked.ts', {
    react: hooks, 'expo-router': { useNavigation: () => inTab },
    'react-native': { AppState: { get currentState() { return away.app; }, addEventListener: (type: string, listener: () => void) => ({ remove: listen(type, listener) }) } },
    '@/fetcher/cadence': { GATHER_INTERVAL_MS }, '@/store/kv': { readKv, writeKv }, '@/tally/errors': { reportCode: () => assert.fail('mark read failed') }, './appState': state,
  });
  const inTab = { getParent: () => tabs };
  const screen = load(file, {
    react: hooks, 'react/jsx-runtime': jsx, 'react-native': { FlatList: 'FlatList', RefreshControl: 'RefreshControl' },
    'expo-router': {
      useLocalSearchParams: () => filter.params,
      useNavigation: () => ({ setParams: (params: { people?: string }) => { filter.params = { ...filter.params, ...params }; dirty = true; } }),
    },
    '@/components/filter/NothingMatches': {}, '@/domain/releaseFilter': releaseFilter, '@/state/filterSettings': filterSettings,
    // The beat and the easing are timing, stood in as useDeferredValue is: the list applies the settings at once.
    '@/components/filter/FilterEase': { FilterEaseCell: 'FilterEaseCell', useListFilter: (settings: FilterSettings | null) => settings },
    '@/state/releaseFilter': store,
    '@/components/AppBar': { useAppBar: () => ({ scroll: {} }), useAppBarAtRest: () => {} },
    '@/components/EmptyState': {}, '@/components/GapRow': {}, '@/components/LookedRule': {}, '@/state/lastLooked': looked, '@/components/player/Dock': { useDockClearance: () => 0 },
    '@/components/ReleaseRow': { ROW_LIST: {} }, '@/components/ScreenHeader': {}, '@/components/UpcomingShelf': {}, '@/components/WeekHead': { useWeekBands: () => ({}) },
    '@/copy': copy, '@/lib/dates': dates, '@/lib/useNow': clock, '@/lib/weekSections': weekSections, '@/state/appState': state,
    '@/state/refresh': { useRefresh: () => ({ refreshing: false, onRefresh: () => {} }) },
    '@/domain/newReleases': newReleases, '@/store/queries': { readNewReleases }, '@/theme/tokens': { useTokens: () => ({ c: {} }) },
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
      if (!provider || contextValue !== null) result = (screen.default as () => Element)();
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
      await new Promise<void>((done) => setImmediate(done));
      render();
      await new Promise<void>((done) => setImmediate(done));
      render();
      // Upcoming draws the bar's fill after its list, so its root holds the list.
      return (result.props.children?.find((child) => child?.type === 'FlatList') ?? result).props.data;
    },
    app: () => { assert.ok(contextValue); return contextValue; },
    store,
    focus: (on: boolean) => { focused = on; dirty = true; },
    /** Another tab, or the app in the background, and back. */
    go: (to: { tab?: string; app?: string }) => { Object.assign(away, to); away.heard.forEach((listener) => listener()); },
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

test('a preview page refreshes mounted Upcoming facts; duplicate pages, coalesced writes and an unfocused screen respect their gates', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse('2026-10-12T12:00:00.000Z') });
  const { db, close } = await openTestStore();
  t.after(close);
  await seedUndetailedUpcoming(db);
  const at = mount('../app/(tabs)/releases/upcoming.tsx', db, true);
  t.after(at.unmount);
  assert.equal(badgeOf(await at.read()), null, 'the shelf-held Release initially has no page-derived badge');
  const first = previewPage(1);
  assert.equal((await at.app().putRaw(first)).deduped, false);
  assert.equal((await db.getFirstAsync<{ n: number }>('select num_tracks as n from releases where item_id = ?', [PREORDER_ITEM_ID]))?.n, 5);
  assert.equal(badgeOf(await at.read()), '1/5', 'the preview fold must reach the mounted Upcoming query without a gather');
  const version = at.app().version;
  assert.equal((await at.app().putRaw({ ...first, fetchedAt: new Date(Date.now() + 1).toISOString() })).deduped, true);
  await at.read();
  assert.equal(at.app().version, version, 'an identical page does not invalidate the view');
  await at.app().putRaw(previewPage(2));
  await at.app().putRaw(previewPage(3));
  assert.equal(badgeOf(await at.read()), '1/5', 'rapid pages share the existing trailing invalidation');
  t.mock.timers.tick(1_999);
  assert.equal(badgeOf(await at.read()), '1/5');
  t.mock.timers.tick(1);
  assert.equal(badgeOf(await at.read()), '3/5');
  assert.equal(at.app().version, version + 1, 'both admitted pages share one version move');
  at.focus(false);
  await at.read();
  await at.app().putRaw(previewPage(4));
  t.mock.timers.tick(2_000);
  assert.equal(badgeOf(await at.read()), '3/5', 'a hidden screen retains its last followed version');
  t.mock.timers.tick(9_999);
  assert.equal(badgeOf(await at.read()), '3/5');
  t.mock.timers.tick(1);
  assert.equal(badgeOf(await at.read()), '4/5', 'the settled hidden screen follows the successful preview fold');
  const after = at.app().version;
  await at.app().putRaw({ endpoint: CRUMBS_PAGE_ENDPOINT, payload: { url: PREORDER_URL, status: 200, bytes: 50 }, fetchedAt: new Date().toISOString() });
  await at.read();
  assert.equal(at.app().version, after, 'a crumb extract projects no visible Release facts');
});

test('a preview page whose fold fails keeps the mounted answer and version while retaining its Raw Document', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse('2026-10-12T12:00:00.000Z') });
  const { db, close } = await openTestStore();
  t.after(close);
  await seedUndetailedUpcoming(db);
  const at = mount('../app/(tabs)/releases/upcoming.tsx', db, true);
  t.after(at.unmount);
  assert.equal(badgeOf(await at.read()), null);
  const version = at.app().version;
  await db.execAsync("create trigger full before update on releases begin select raise(abort, 'database or disk is full'); end");
  await assert.rejects(at.app().putRaw(previewPage(1)), /database or disk is full/);
  t.mock.timers.tick(12_000);
  const answer = await at.read();
  assert.equal(at.app().version, version);
  assert.equal(badgeOf(answer), null);
  assert.equal((await countForProjection(db)).waiting, 1, 'the failed fold retains the committed observation');
});

for (const file of ['../app/(tabs)/releases/index.tsx', '../app/(tabs)/releases/upcoming.tsx']) {
  test(`${file}: offline clock ticks update local labels and release the shelf at GMT midnight`, async (t) => {
    const previousTZ = process.env.TZ;
    process.env.TZ = 'Europe/Amsterdam';
    t.after(() => { if (previousTZ === undefined) delete process.env.TZ; else process.env.TZ = previousTZ; });
    // Start just before local midnight; the release day is still ahead in GMT at local 00:00.
    t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.parse('2026-10-12T21:59:59.000Z') });
    const { db, close } = await openTestStore();
    t.after(close);
    await insertRawDocument(db, {
      endpoint: 'fan_dash_feed_updates', payload: feedPayload({ entries: [preorderNrEntry()] }), fetchedAt: '2026-09-29T10:00:00.000Z',
    });
    await insertRawDocument(db, {
      endpoint: 'release_page', payload: releasePagePayload({ itemId: PREORDER_ITEM_ID, itemUrl: PREORDER_URL, tralbum: preorderTralbumBlob() }), fetchedAt: '2026-09-29T10:05:00.000Z',
    });
    await fold(db);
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

/** The releases tab's layout, its tab navigator's state events handed to `emit`. */
function mountTabLayout(db: SQLiteDatabase, store: Store) {
  const heard: ((event: { data: { state: { index: number; routes: { name: string }[] } } }) => void)[] = [];
  const layout = load('../app/(tabs)/releases/_layout.tsx', {
    react: { useEffect: (effect: () => void) => { effect(); } }, 'react/jsx-runtime': { jsx: () => null },
    'expo-router': { useNavigation: () => ({ addListener: (type: string, listener: (typeof heard)[number]) => { assert.equal(type, 'state'); heard.push(listener); return () => {}; } }) },
    '@/components/TabStack': {}, '@/copy': copy, '@/state/appState': { useAppState: () => ({ db }) }, '@/state/releaseFilter': store,
  }).default as () => null;
  layout();
  const tabs = [{ name: '(feed)' }, { name: 'releases' }, { name: 'settings' }];
  return { select: (name: string) => heard.forEach((listener) => listener({ data: { state: { index: tabs.findIndex((tab) => tab.name === name), routes: tabs } } })) };
}

const settle = () => new Promise<void>((done) => setImmediate(done));
const SAVED_4: FilterSettings = { people: { on: true, min: 4 }, tags: ['dub'] };

test("New releases shows ?people=1 at 1+ with the Fan's tags for the visit, writes nothing, and leaving the tab restores what is saved", async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.parse('2026-10-12T10:00:00.000Z') });
  const { db, close } = await openTestStore();
  t.after(close);
  await insertRawDocument(db, {
    endpoint: 'fan_dash_feed_updates', payload: feedPayload({ entries: [preorderNrEntry()] }), fetchedAt: '2026-09-29T10:00:00.000Z',
  });
  await insertRawDocument(db, {
    endpoint: 'release_page', payload: releasePagePayload({ itemId: PREORDER_ITEM_ID, itemUrl: PREORDER_URL, tralbum: preorderTralbumBlob() }), fetchedAt: '2026-09-29T10:05:00.000Z',
  });
  await fold(db);
  await filterSettings.writeFilterSettings(db, SAVED_4);
  const rig: FilterRig = { params: { people: '1' } };
  const at = mount('../app/(tabs)/releases/index.tsx', db, false, rig);
  t.after(at.unmount);
  const tab = mountTabLayout(db, at.store);
  const pill = (items: readonly Item[]) => (items.find((item) => item.kind === 'header') as Item & { filteredBy: string | null }).filteredBy;
  const items = await at.read();
  assert.equal(rig.params.people, undefined, 'the param is cleared once taken');
  assert.equal(pill(items), 'Filtered by 1+ you follow\u00a0· dub');
  // Nobody bought the one held Release, so the filter keeps nothing and names itself.
  assert.equal(items.map((item) => item.kind).join(','), 'header,nomatch');
  assert.deepEqual(await filterSettings.readFilterSettings(db), SAVED_4, 'a link writes nothing');
  // A push within the tab leaves it selected; another tab ends the visit, and no later render takes the link again.
  tab.select('releases');
  assert.equal(pill(await at.read()), 'Filtered by 1+ you follow\u00a0· dub');
  tab.select('(feed)');
  assert.equal(pill(await at.read()), copy.copy.filter.filteredBy(4, ['dub']));
  rig.params = { people: '1' };
  at.touch();
  assert.equal(pill(await at.read()), 'Filtered by 1+ you follow\u00a0· dub', 'following the link again is a new visit');
});

/** The filter store alone, its hooks run once per call as a render would. */
async function filterStore(db: SQLiteDatabase) {
  const store = loadStore({ useEffect: (effect: () => void) => { effect(); }, useCallback: (fn: unknown) => fn, useSyncExternalStore: (_: unknown, read: () => unknown) => read() }, { useAppState: () => ({ db }) });
  store.useReleaseFilter();
  await settle();
  return store;
}

test('an edit during a linked visit saves the settings shown with the edit, and ends the visit', async (t) => {
  const { db, close } = await openTestStore();
  t.after(close);
  await filterSettings.writeFilterSettings(db, SAVED_4);
  const store = await filterStore(db);
  store.followLink(db, '1');
  store.useReleaseFilter().update((held) => filterSettings.withTag(held, 'jazz', true));
  await settle();
  const edited = { people: { on: true, min: 1 }, tags: ['dub', 'jazz'] };
  assert.deepEqual(await filterSettings.readFilterSettings(db), edited);
  store.endLink(db);
  assert.deepEqual(store.useReleaseFilter().settings, edited);
});

test('?people=0 over saved people-on shows it off for the visit and keeps it on in kv; Clear saves nothing chosen', async (t) => {
  const { db, close } = await openTestStore();
  t.after(close);
  await filterSettings.writeFilterSettings(db, SAVED_4);
  const store = await filterStore(db);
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

const LOOKED_KEY = 'releases_last_looked';

/** Releases the Sweep found before they came out on these October days. */
async function outOn(db: SQLiteDatabase, days: readonly number[]) {
  await insertRawDocument(db, {
    endpoint: 'band_details', fetchedAt: '2026-09-29T10:01:00.000Z',
    payload: bandDetailsPayload({ items: days.map((day) => discographyItem({ item_id: 9000 + day, release_date: `${day} Oct 2026 00:00:00 GMT`, item_url: `https://label.bandcamp.com/album/r${day}` })) }),
  });
  await fold(db);
}

const drawn = (items: readonly Item[]) => items.flatMap((item) => (item.kind === 'looked' ? ['rule'] : item.kind === 'week' ? ['week'] : (/90\d\d|4102938475/.exec(item.key) ?? []))).join(' ');
const october = (day: number) => Date.UTC(2026, 9, day);

async function lookedStore(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: Date.parse('2026-10-14T10:00:00.000Z') });
  const { db, close } = await openTestStore();
  t.after(close);
  await insertRawDocument(db, { endpoint: 'following_bands', payload: followingBandsFirstPage(), fetchedAt: '2026-09-29T10:00:00.000Z' });
  await outOn(db, [7, 12, 13]);
  return db;
}

for (const [name, mark, rows] of [
  ['no mark', null, 'week 9013 9012 week 9007'],
  ['a mark inside a week', october(12), 'week 9013 rule 9012 week 9007'],
  ['a mark between weeks', october(7), 'week 9013 9012 rule week 9007'],
  ['nothing new', october(13), 'week 9013 9012 week 9007'],
  ['nothing older', october(1), 'week 9013 9012 week 9007'],
] as const) {
  test(`New releases with ${name} draws the last-looked rule where it belongs`, async (t) => {
    const db = await lookedStore(t);
    if (mark !== null) await writeKv(db, LOOKED_KEY, mark);
    const at = mount('../app/(tabs)/releases/index.tsx', db);
    t.after(at.unmount);
    assert.equal(drawn(await at.read()), rows);
  });
}

test('the last-looked rule holds through a short absence and moves once the view was out of sight for a gather interval', async (t) => {
  const db = await lookedStore(t);
  await writeKv(db, LOOKED_KEY, october(12));
  const at = mount('../app/(tabs)/releases/index.tsx', db);
  t.after(at.unmount);
  const held = 'week 9013 rule 9012 week 9007';
  assert.equal(drawn(await at.read()), held);
  at.go({ app: 'background' });
  await settle();
  assert.equal(await readKv(db, LOOKED_KEY), october(13), 'leaving keeps the newest row day');
  t.mock.timers.setTime(Date.now() + GATHER_INTERVAL_MS - 1);
  at.go({ app: 'active' });
  assert.equal(drawn(await at.read()), held, 'a short absence is the same visit');
  at.go({ tab: 'settings' });
  t.mock.timers.tick(GATHER_INTERVAL_MS);
  assert.equal(drawn(await at.read()), 'week 9013 9012 week 9007', 'the rule moves behind the other tab');
});

test("a Release placed on its Story's clock time is not new on the day the Fan last looked", async (t) => {
  const db = await lookedStore(t);
  await insertRawDocument(db, { endpoint: 'fan_dash_feed_updates', payload: feedPayload({ entries: [nrEntry({ new_date: null, story_date: '13 Oct 2026 09:10:00 GMT' })] }), fetchedAt: '2026-10-13T10:00:00.000Z' });
  await fold(db);
  await writeKv(db, LOOKED_KEY, october(13));
  const at = mount('../app/(tabs)/releases/index.tsx', db);
  t.after(at.unmount);
  assert.equal(drawn(await at.read()), 'week 4102938475 9013 9012 week 9007');
});
