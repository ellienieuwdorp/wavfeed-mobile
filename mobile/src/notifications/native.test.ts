/// <reference types="node" />
/** Exercise the installed SDK's trigger, permission and response conversion with stand-ins for the native bridges. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { beforeEach, test, type TestContext } from 'node:test';
import { testDb } from '../../test/nodeDb';
import { EMPTY_GATHER_STATE, type GatherState } from '../fetcher/sink';
import { GATHER_KEY, readKv, writeKv } from '../store/kv';
import { PROJECTION_VERSION, PROJECTION_VERSION_KEY } from '../store/projection';
import { selection, SETTINGS } from './preferences';
import { ScheduleError, type Notice } from './types';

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
  ['react-native', 'export const Platform = r.platform;'],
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

beforeEach(() => {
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

async function subscribed(t: TestContext) {
  const db = await testDb(t);
  const gather = (patch: Partial<GatherState> = {}) => writeKv(db, GATHER_KEY,
    { ...EMPTY_GATHER_STATE, initialWalkDone: true, lastSuccessAt: 1, identity: { fanId: 7, username: null }, ...patch });
  await gather();
  await writeKv(db, PROJECTION_VERSION_KEY, PROJECTION_VERSION);
  channel = { importance: 5 };
  await editChoices(db, 7, () => ({ frequency: 'weekly', wishlist: 'always' }), false);
  const saved = await selection(db, 7);
  assert.ok(saved.baseline);
  const queue = () => readKv<{ entries: { notice: Notice }[] }>(db, 'reminderQueue');
  assert.equal((await queue())?.entries.length, 2);
  assert.equal((await native.pending()).length, 2);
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
    assert.deepEqual((await queue())?.entries.map((e) => e.notice.target.kind), ['releases', 'releases']);
    assert.equal((await native.pending()).length, 2);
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
  await editChoices(db, 7, () => ({ minute: 615 }), false);
  await suspended({ ...saved.prefs, minute: 615, since: (await selection(db, 7)).prefs.since });
  await gather({ pausedReason: 'not_connected' });
  await reconcile(db);
  assert.equal(await readKv(db, SETTINGS), null);
});

test('a failed clear revokes old tap ids and retries before resuming the same Fan', async (t) => {
  const { db, gather, queue } = await subscribed(t);
  const entry = { token: 'old', notice, submitted: true };
  await writeKv(db, 'reminderQueue', { owner: 7, entries: [{ ...entry, notice: { ...notice, at: Date.now() } }] });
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
  assert.equal((await queue())?.entries.length, 2);
  assert.ok(calls.includes('cancel all'));
});

test('a failed permission check preserves wanted requests but still cancels disabled topics', async (t) => {
  const { db, saved, queue } = await subscribed(t);
  const before = [await queue(), await native.pending()];
  let failure = new Error('busy');
  t.mock.method(bridge, 'getPermissionsAsync', () => { throw failure; });
  calls.length = 0;
  assert.equal(await native.permission(), 'unknown');
  await assert.rejects(editChoices(db, 7, () => ({ minute: 615 }), false), ScheduleError);
  await reconcile(db);
  const held = await selection(db, 7);
  assert.deepEqual([held.prefs.minute, held.baseline], [615, saved.baseline]);
  assert.deepEqual([await queue(), await native.pending(), calls], [...before, []]);
  await assert.rejects(editChoices(db, 7, () => ({ frequency: 'off' }), false), ScheduleError);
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
