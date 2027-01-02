/// <reference types="node" />
/** Exercise the installed SDK's trigger, permission and response conversion with stand-ins for the native bridges. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { beforeEach, test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { hooks, load } from '../../test/compile';
import { nativeStore, storeFile, testDb } from '../../test/nodeDb';
import { EMPTY_GATHER_STATE, type GatherState } from '../fetcher/sink';
import { GATHER_KEY, IDENTITY_KEY, readKv, writeKv } from '../store/kv';
import { PROJECTION_VERSION, PROJECTION_VERSION_KEY } from '../store/projection';
import type { AppState } from '../state/appState';
import { readPreferences, selection, serial, SETTINGS } from './preferences';
import { ScheduleError, type Notice, type Preferences } from './types';
import { needsInvitation } from './ui/firstRun';

const notice: Notice = {
  id: 'release:123', at: 0, title: 'Title', body: 'Artist', artId: '123',
  target: { kind: 'player', key: 'a123' },
};
const request = (identifier: string) => ({ identifier, content: {} });
const response = (id: string, actionIdentifier = 'expo.modules.notifications.actions.DEFAULT') => ({
  actionIdentifier, notification: { request: request(id) },
});
const events = new Map<string, (event: unknown) => Promise<void>>();
const calls: unknown[] = [];
const queued = new Set<string>();
const platform = { OS: 'android', Version: 35, select: (choices: Record<string, unknown>) => choices[platform.OS] };
let channel: { importance: number } | null;
let permission: { status: string; canAskAgain?: boolean; ios?: { status: number } };
let last: ReturnType<typeof response> | null;
let cached: string | null;
let rejectImage: boolean;
let go = true;
let installed = true;
const bridge = {
  getPermissionsAsync: () => permission,
  requestPermissionsAsync: (options: unknown) => { calls.push(options); return permission; },
  getNotificationChannelAsync: () => channel,
  setNotificationChannelAsync(id: string, options: { importance: number }) {
    calls.push([id, options]);
    channel = options;
    return channel;
  },
  scheduleNotificationAsync(id: string, content: { attachments?: unknown }, trigger: unknown) {
    calls.push([id, content, trigger]);
    if (rejectImage && content.attachments) throw new Error('Rejected attachment');
    queued.add(id);
    return id;
  },
  getAllScheduledNotificationsAsync: () => [...queued].map(request),
  cancelScheduledNotificationAsync: (id: string) => { calls.push(['cancel', id]); queued.delete(id); },
  cancelAllScheduledNotificationsAsync: () => { calls.push('cancel all'); queued.clear(); },
  getPresentedNotificationsAsync: () => [response('delivered').notification, response('expo-notifications://foreign_notifications?id=4').notification],
  dismissNotificationAsync: (id: string) => calls.push(['dismiss', id]),
  addListener(event: string, callback: (event: unknown) => Promise<void>) {
    events.set(event, callback);
    return { remove: () => events.delete(event) };
  },
  emit() {},
  handleNotificationAsync: (_: string, behavior: unknown) => calls.push(behavior),
  getLastNotificationResponse: () => last,
  clearLastNotificationResponse() { last = null; },
  getCachePathAsync: (key: string) => key.endsWith('_7.jpg') ? cached : null,
  copyAsync: (file: unknown) => calls.push(file),
  deleteAsync: async (uri: string) => { calls.push(['delete', uri]); },
};
const modules = new Map<string, unknown>();
Object.assign(globalThis, {
  require: (name: string) => modules.get(name),
  __reminders: { platform, bridge, go: () => go, optional: () => installed ? bridge : null },
});
const sources = new Map([
  ['react-native', 'export const Platform = r.platform, Settings = { get() {} };'],
  ['expo', `export const Platform = r.platform, uuid = { v4: () => 'copy' }, requireNativeModule = () => r.bridge,
      isRunningInExpoGo = r.go, requireOptionalNativeModule = r.optional,
      PermissionStatus = { GRANTED: 'granted' }, CodedError = Error, UnavailabilityError = Error;`],
  ['expo-file-system/legacy', "export const cacheDirectory = 'file:///cache/', { copyAsync, deleteAsync } = r.bridge;"],
  ['expo-image', 'export const Image = r.bridge;'],
]);
registerHooks({
  resolve(name, context, next) {
    const source = sources.get(name);
    if (source) return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent('const r = globalThis.__reminders;' + source) };
    // Match Metro's platform resolution for the notification SDK, including its extensionless imports.
    if (name.startsWith('expo-notifications/build/') || (name.startsWith('.') && context.parentURL?.includes('/expo-notifications/build/'))) {
      const base = name.startsWith('.') ? new URL(name, context.parentURL) : new URL('../../node_modules/' + name, import.meta.url);
      for (const suffix of ['.android.js', '.native.js', '.js']) {
        const url = new URL(base.href + suffix);
        if (existsSync(url)) return next(url.href, context);
      }
    }
    return next(name, context);
  },
});
modules.set('expo-crypto', { randomUUID });
modules.set('expo', await import('expo'));
modules.set('./local', await import('./local'));
const unavailable: typeof import('./native') = await import(new URL('./native.ts?go', import.meta.url).href);
go = false;
installed = false;
const missing: typeof import('./native') = await import(new URL('./native.ts?missing', import.meta.url).href);
installed = true;
const native = await import('./native');
const { editChoices, reconcile, takeTap } = await import('./runtime');
const storeHandle = await import('../state/storeHandle');
const { openSharedStore } = storeHandle;
const membership = await import('../wishlist/membership');

beforeEach((t) => {
  assert.ok('mock' in t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 2, 9) });
  platform.OS = 'android';
  platform.Version = 35;
  permission = { status: 'granted' };
  channel = null;
  cached = last = null;
  rejectImage = false;
  calls.length = 0;
  queued.clear();
});

test('Expo Go never touches the host queue or claims a reminder was scheduled', async () => {
  assert.equal(await missing.permission(), 'unavailable');
  unavailable.installHandler();
  unavailable.listen(assert.fail)();
  assert.equal(await unavailable.permission(true), 'unavailable');
  assert.deepEqual(await unavailable.pending(), []);
  await unavailable.cancel('x');
  await unavailable.clearAll();
  await assert.rejects(unavailable.schedule('x', notice));
  assert.deepEqual(calls, []);
});

test('Android creates a private channel only on opt-in, before the prompt, and respects a disabled channel', async () => {
  permission = { status: 'denied', canAskAgain: true };
  assert.equal(await native.permission(), 'undetermined');
  permission = { status: 'granted' };
  assert.equal(await native.permission(), 'undetermined');
  assert.deepEqual(calls, []);
  assert.equal(await native.permission(true), 'granted');
  assert.deepEqual(calls, [['reminders', { name: 'Reminders', importance: 5, lockscreenVisibility: 2, showBadge: false }], {}]);
  channel = { importance: 2 };
  assert.equal(await native.permission(true), 'channel');
  permission = { status: 'denied', canAskAgain: false };
  assert.equal(await native.permission(), 'denied');
  await assert.rejects(native.schedule('x', notice));
  assert.equal(calls.length, 2);
});

test('only Android 13 and later offer an explicit retry after a dismissal or retryable denial', async () => {
  channel = { importance: 5 };
  permission = { status: 'denied', canAskAgain: true };
  for (const status of ['denied', 'undetermined']) {
    permission.status = status;
    assert.equal(await native.permission(), 'retryable');
  }
  permission = { status: 'denied', canAskAgain: false };
  assert.equal(await native.permission(), 'denied');
  platform.Version = 32;
  permission.canAskAgain = true;
  assert.equal(await native.permission(), 'denied');
  permission.status = 'granted';
  assert.equal(await native.permission(true), 'granted');
  assert.deepEqual(calls, []);
});

async function subscribed(t: TestContext, open = () => testDb(t)) {
  const db = await open();
  const gather = (patch: Partial<GatherState> = {}) => writeKv(db, GATHER_KEY,
    { ...EMPTY_GATHER_STATE, initialWalkDone: true, lastSuccessAt: 1, identity: { fanId: 7, username: null }, ...patch });
  await gather();
  await writeKv(db, PROJECTION_VERSION_KEY, PROJECTION_VERSION);
  channel = { importance: 5 };
  await editChoices(db, 7, () => ({ frequency: 'weekly', friday: true, wishlist: 'always' }), false);
  const saved = await selection(db, 7);
  assert.ok(saved.baseline);
  const queue = () => readKv<{ entries: { notice: Notice }[] }>(db, 'reminderQueue');
  assert.equal((await queue())?.entries.length, 1);
  assert.equal((await native.pending()).length, 1);
  const release = async () => {
    const at = new Date().toISOString();
    await db.runAsync(`insert into releases(item_type,item_id,band_id,title,url,first_seen_at,last_seen_at,observed_preorder,preorder_observed_at,released_at,on_sale_at)
      values ('a',1,2,'Shore','','','',0,?,?,?)`, [at, at, at]);
    await db.execAsync("insert into wishlist_items(item_type,item_id,band_id,last_seen_snapshot_at) values ('a',1,2,'')");
    return Date.parse(at);
  };
  const suspended = async (prefs = saved.prefs) => {
    const held = await selection(db, 7);
    assert.deepEqual([held.prefs, held.baseline], [prefs, undefined]);
    assert.deepEqual([await queue(), await native.pending()], [null, []]);
  };
  const resumedAfter = async (at: number) => {
    const { prefs, baseline } = await selection(db, 7);
    assert.deepEqual(prefs, saved.prefs);
    assert.ok(baseline && baseline >= at);
    assert.deepEqual((await queue())?.entries.map((e) => e.notice.target.kind), ['releases']);
    assert.equal((await native.pending()).length, 1);
  };
  return { db, gather, saved, queue, release, suspended, resumedAfter };
}

test('a muted channel clears delivery, keeps subscriptions and restores only future reminders', async (t) => {
  const { db, release, suspended, resumedAfter } = await subscribed(t);
  channel = { importance: 2 };
  await reconcile(db);
  assert.ok(calls.includes('cancel all'));
  await suspended();
  const at = await release();
  channel = { importance: 5 };
  await reconcile(db);
  await resumedAfter(at);
  await editChoices(db, 7, () => ({ paused: true }), false);
  await reconcile(db);
  assert.deepEqual(await native.pending(), []);
  assert.equal((await selection(db, 7)).prefs.wishlist, 'always');
});

test('a signed-out answer suspends delivery and the same Fan resumes after the catch-up poll without its backlog', async (t) => {
  const { db, gather, saved, release, suspended, resumedAfter } = await subscribed(t);
  await gather({ pausedReason: 'logged_out' });
  await reconcile(db, AbortSignal.abort());
  await suspended();
  assert.deepEqual(calls.at(-1), ['dismiss', 'delivered']);
  for (const early of [{}, { phase: 'dating', lastSuccessAt: 2 }] as const) {
    await gather(early);
    await reconcile(db);
    await suspended();
  }
  const at = await release();
  await gather({ lastSuccessAt: 2 });
  await reconcile(db);
  await resumedAfter(at);
  t.mock.method(bridge, 'scheduleNotificationAsync', async (id: string) => {
    queued.add(id);
    await gather({ pausedReason: 'logged_out' });
  });
  assert.equal(await editChoices(db, 7, () => ({ minute: 615, fridayMinute: 840 }), false), true);
  await gather();
  void serial(() => gather({ pausedReason: 'logged_out' }));
  assert.equal(await editChoices(db, 7, () => ({ minute: 30 }), false), false, 'the session expired while the edit was queued');
  await suspended({ ...saved.prefs, minute: 615, fridayMinute: 840, since: Date.now(), fridaySince: Date.now(), settled: null });
});

test('signing out after saving choices keeps the invitation retired, except for another Fan or a setup still to come', async (t) => {
  const marker = "insert on kv when new.key = 'notificationSetup'";
  for (const [fanId, setup, kept, refused] of [
    [7, null, false, marker], [7, 7, 7, marker], [8, null, null, "delete on kv when old.key = 'reminders'"],
  ] as const) {
    const { db, gather, saved, queue } = await subscribed(t);
    assert.deepEqual(await readPreferences(db), saved.prefs);
    const visit = async (pausedReason: GatherState['pausedReason']) => {
      await gather({ identity: { fanId, username: null }, pausedReason });
      await selection(db, fanId);
      await reconcile(db);
    };
    await writeKv(db, IDENTITY_KEY, { fanId });
    if (setup) await writeKv(db, 'notificationSetup', setup);
    await db.execAsync(`create trigger full before ${refused} begin select raise(abort, 'disk full'); end`);
    await writeKv(db, 'reminderQueue', { owner: 7, entries: [{ token: 'old', submitted: true, notice: { ...notice, at: Date.now() } }] });
    await visit('not_connected');
    assert.equal(await takeTap(db, 7, 'old'), null, 'a tap from the Fan who left opens nothing');
    assert.ok(await readKv(db, SETTINGS), 'a refused write keeps the choices for a retry');
    await db.execAsync('drop trigger full');
    await visit('not_connected');
    assert.deepEqual([await readKv(db, SETTINGS), await queue(), await native.pending()], [null, null, []]);
    for (const next of [null, 'not_connected'] as const) await visit(next);
    assert.deepEqual([await readKv(db, 'notificationSetup'), await needsInvitation(db, fanId)], [kept, kept === null]);
  }
});

test('a sent Bandcamp Friday reminder and its combined digest never repeat, while an unsent one follows each edit', async (t) => {
  process.env.TZ = 'UTC';
  t.mock.timers.setTime(Date.UTC(2027, 1, 5, 9));
  const { db, queue } = await subscribed(t);
  const again = async (patch: Partial<Preferences>) => {
    await editChoices(db, 7, () => patch, false);
    return (await queue())?.entries.find(({ notice: { id, at } }) => id.endsWith(':2027-02-05') && at > Date.now())?.notice.id;
  };
  const [off, on, later] = [{ friday: false }, { friday: true }, { fridayMinute: 840 }];
  assert.deepEqual([await again({ ...on, minute: 1080 }), await again(off), await again(on)],
    ['friday:2027-02-05', undefined, 'friday:2027-02-05']);
  t.mock.timers.setTime(Date.UTC(2027, 1, 5, 11));
  queued.clear();
  for (const patch of [later, off, on, { paused: true }, { paused: false }]) assert.equal(await again(patch), undefined, JSON.stringify(patch));
  for (const importance of [2, 5]) {
    channel = { importance };
    await reconcile(db);
  }
  assert.equal(await again({ fridayMinute: 900 }), undefined);
  assert.ok((await queue())?.entries.some(({ notice: { id } }) => id === 'friday:2027-03-05'));
});

test('a failed clear revokes old tap ids and retries before resuming the same Fan', async (t) => {
  const { db, gather, queue } = await subscribed(t);
  await writeKv(db, 'reminderQueue', { owner: 7, entries: [{ token: 'old', submitted: true, notice: { ...notice, at: Date.now() } }] });
  const failure = t.mock.method(bridge, 'cancelAllScheduledNotificationsAsync', () => { throw new Error('busy'); });
  await gather({ pausedReason: 'logged_out' });
  await reconcile(db);
  await gather();
  assert.equal(await takeTap(db, 7, 'old'), null);
  await gather({ lastSuccessAt: 2 });
  await reconcile(db);
  assert.equal((await queue())?.entries.length, 0);
  failure.mock.restore();
  await reconcile(db);
  assert.equal((await queue())?.entries.length, 1);
  assert.ok(calls.includes('cancel all'));
});

/** The app state provider over the real shared store. It draws null while no store is open. */
function screens(t: TestContext) {
  const { restart, unmount, ...react } = hooks();
  t.after(unmount);
  const jsx = (type: unknown, props: object) => ({ type, props });
  const nothing = async () => {};
  const imports: Record<string, unknown> = {
    react: { ...react, createContext: () => 'app', useContext: () => null, useMemo: (make: () => unknown) => make(), useCallback: (fn: unknown) => fn },
    'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/Failed': { StoreFailed: 'failed' }, '@/fetcher/sink': { EMPTY_GATHER_STATE },
    '@/notifications/ui/firstRun': { loadSetup: nothing, useSetupFan: () => null }, '@/theme/tokens': { appearance: { restore: nothing } },
    '@/wishlist/membership': membership, './gatherSink': { loadGatherState: nothing }, './mountedScreens': { bindScreens: () => nothing },
    './standing': { standingOf: () => 'connected' }, './storeHandle': storeHandle,
  };
  const { AppStateProvider } = load<typeof import('../state/appState')>(new URL('../state/appState.tsx', import.meta.url), (id) => imports[id], { setTimeout, clearTimeout });
  const draw = () => { restart(); return AppStateProvider({ children: null }) as { type: string; props: { value: AppState; onRetry: () => void } } | null; };
  const app = () => draw()?.props.value ?? assert.fail('the screens are unmounted');
  const opened = async () => {
    for (let turn = 0; turn < 100 && !draw(); turn++) await setImmediate();
    return app().db;
  };
  return { draw, app, opened };
}

test('deleting history waits for every alert to clear. A refusal leaves the screens on their open store for a retry', async (t) => {
  const { open } = storeFile(t);
  const phone = nativeStore(open);
  const { db, gather, queue, release, resumedAfter } = await subscribed(t, async () => (await open()).db);
  const at = await release();
  const { draw, app, opened } = screens(t);
  const shared = await opened();
  const clearAll = 'cancelAllScheduledNotificationsAsync';
  const clear = t.mock.method(bridge, clearAll, () => { queued.clear(); void reconcile(shared); });
  await app().removeStore();
  await reconcile(shared);
  assert.deepEqual([await native.pending(), calls.at(-1), phone.deleted.splice(0).length], [[], ['dismiss', 'delivered'], 3]);
  clear.mock.restore();

  const held = await opened();
  for (const [step, pausedReason] of [
    [clearAll, null], ['getPresentedNotificationsAsync', null], ['dismissNotificationAsync', null], [clearAll, 'not_connected'],
  ] as const) {
    await gather({ pausedReason });
    const failure = t.mock.method(bridge, step, () => { throw new Error('busy'); });
    await reconcile(held);
    await assert.rejects(app().removeStore(), /busy/);
    failure.mock.restore();
    assert.deepEqual([app().db === held, membership.wishlistLifetime(held).active(), phone.deleted], [true, true, []]);
    assert.deepEqual([(await queue())?.entries, (await selection(db, 7)).baseline, (await db.getAllAsync('select 1 from releases')).length], [[], undefined, 1]);
    await reconcile(held);
    if (pausedReason) assert.deepEqual([await queue(), await readKv(db, SETTINGS)], [null, null]);
    else {
      await resumedAfter(at);
      assert.equal(await openSharedStore(), held);
    }
  }
  Object.assign(held, { runAsync: () => Promise.reject(new Error('disk full')) });
  await app().removeStore();
  await assert.rejects(readKv(held, SETTINGS), /not open/);
  assert.equal(phone.deleted.length, 3, 'a store that takes no writes can still be deleted');

  await opened();
  const disk = () => Promise.reject(new Error('disk'));
  Object.assign(phone, { __openDatabaseAsync: disk, __deleteDatabaseAsync: disk });
  await assert.rejects(app().removeStore(), /disk/);
  const failed = draw();
  assert.equal(failed?.type, 'failed');
  nativeStore(open);
  failed.props.onRetry();
  assert.ok(await readKv(await opened(), GATHER_KEY));
});

test('a failed permission check preserves wanted requests but still cancels disabled topics', async (t) => {
  const { db, saved, queue } = await subscribed(t);
  const before = [await queue(), await native.pending()];
  const legacy = { ...notice, id: 'roundup:2027-01-08', at: Date.now() + 60_000, target: { kind: 'releases', keys: [], label: '' } };
  queued.add('empty');
  await writeKv(db, 'reminderQueue', { owner: 7, entries: [...((await queue())?.entries ?? []), { token: 'empty', notice: legacy, submitted: true }] });
  let failure = new Error('busy');
  t.mock.method(bridge, 'getPermissionsAsync', () => { throw failure; });
  calls.length = 0;
  assert.equal(await native.permission(), 'unknown');
  await assert.rejects(editChoices(db, 7, () => ({ minute: 615 }), false), ScheduleError);
  await reconcile(db);
  const held = await selection(db, 7);
  assert.deepEqual([held.prefs.minute, held.baseline], [615, saved.baseline]);
  assert.deepEqual([await queue(), await native.pending(), calls], [...before, [['cancel', 'empty'], ['dismiss', 'empty']]]);
  await assert.rejects(editChoices(db, 7, () => ({ frequency: 'off', friday: false }), false), ScheduleError);
  assert.deepEqual(await native.pending(), []);
  assert.deepEqual((await queue())?.entries, []);
  assert.equal((await selection(db, 7)).baseline, saved.baseline);
  failure = Object.assign(new Error('missing'), { code: 'ERR_UNAVAILABLE' });
  await reconcile(db);
  assert.deepEqual([await native.permission(), await native.pending()], ['unavailable', []]);
});

test('only opaque identifiers and displayed copy reach Android, with the same channel now and later', async () => {
  channel = { importance: 5 };
  const at = Date.now() + 60_000;
  await native.schedule('x', notice);
  await native.schedule('y', { ...notice, at });
  assert.deepEqual(calls, [
    ['x', { title: 'Title', body: 'Artist' }, { type: 'channel', channelId: 'reminders' }],
    ['y', { title: 'Title', body: 'Artist' }, { type: 'date', timestamp: at, channelId: 'reminders' }],
  ]);
});

test('iOS takes a disposable cover no earlier than the ledger time, falls back to text and stops on denial', async () => {
  platform.OS = 'ios';
  permission = { status: 'undetermined', ios: { status: 3 } };
  const text = { title: 'Title', body: 'Artist' };
  const url = 'file:///cache/copy.jpg';
  const covered = (trigger: unknown) => [
    { from: 'file:///images/art.jpg', to: url },
    ['x', { ...text, attachments: [{ identifier: 'cover', url, type: 'public.jpeg' }] }, trigger],
    ['delete', url],
  ];
  await native.schedule('x', notice);
  cached = '/images/art.jpg';
  const second = Math.floor(Date.now() / 1000) + 60;
  await native.schedule('x', { ...notice, at: second * 1000 + 1 });
  rejectImage = true;
  await native.schedule('x', notice);
  permission = { status: 'denied' };
  await assert.rejects(native.schedule('y', notice));
  const date = { type: 'date', timestamp: (second + 1) * 1000 };
  assert.deepEqual(calls, [['x', text, null], ...covered(date), ...covered(null), ['x', text, null]]);
});

test('consumes cold and warm taps once and suppresses foreground presentation', async () => {
  native.installHandler();
  last = response('cold');
  const ids: string[] = [];
  const stop = native.listen((id) => ids.push(id));
  assert.equal(last, null);
  const event = 'onDidReceiveNotificationResponse';
  for (const tap of [response('cold'), response('ignore', 'dismiss'), response('warm')]) {
    last = tap;
    await events.get(event)?.(tap);
  }
  stop();
  assert.equal(events.has(event), false);
  assert.equal(last, null);
  assert.deepEqual(ids, ['cold', 'warm']);
  await events.get('onHandleNotification')?.({ id: 'x', notification: response('x').notification });
  assert.deepEqual(calls, [{ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }]);
});

test('cleanup handles pending, delivered and response state and preserves the player', async () => {
  queued.add('future');
  assert.deepEqual(await native.pending(), ['future']);
  await native.cancel('x');
  last = response('cold');
  await native.clearAll();
  assert.equal(last, null);
  assert.deepEqual(calls, [['cancel', 'x'], ['dismiss', 'x'], 'cancel all', ['dismiss', 'delivered']]);
});
