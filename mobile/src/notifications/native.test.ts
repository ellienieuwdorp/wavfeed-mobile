/// <reference types="node" />
/** Exercise the installed SDK's trigger, permission and response conversion with stand-ins for the native bridges. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import { testDb } from '../../test/nodeDb';
import { EMPTY_GATHER_STATE } from '../fetcher/sink';
import { GATHER_KEY, readKv, writeKv } from '../store/kv';
import { PROJECTION_VERSION, PROJECTION_VERSION_KEY } from '../store/projection';
import { selection } from './preferences';
import type { Notice } from './types';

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
const { editChoices, reconcile } = await import('./runtime');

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

test('a muted channel clears delivery, keeps subscriptions and restores only future reminders', async (t) => {
  const db = await testDb(t);
  const fan = { ...EMPTY_GATHER_STATE, initialWalkDone: true, identity: { fanId: 7, username: null } };
  await writeKv(db, GATHER_KEY, fan);
  await writeKv(db, PROJECTION_VERSION_KEY, PROJECTION_VERSION);
  channel = { importance: 5 };
  await editChoices(db, 7, () => ({ frequency: 'weekly', wishlist: 'always' }), false);
  const saved = await selection(db, 7);
  assert.ok(saved.baseline);
  const queue = () => readKv<{ entries: { notice: Notice }[] }>(db, 'reminderQueue');
  assert.equal((await queue())?.entries.length, 2);
  assert.equal((await native.pending()).length, 2);
  channel.importance = 2;
  await reconcile(db);
  assert.ok(calls.includes('cancel all'));
  assert.equal(await queue(), null);
  assert.deepEqual(await native.pending(), []);
  assert.equal((await selection(db, 7)).baseline, undefined);
  const release = new Date().toISOString();
  await db.runAsync(`insert into releases(item_type,item_id,band_id,title,url,first_seen_at,last_seen_at,observed_preorder,released_at)
    values ('a',1,2,'Shore','','','',0,?)`, [release]);
  await db.execAsync("insert into wishlist_items(item_type,item_id,band_id,last_seen_snapshot_at) values ('a',1,2,'')");
  channel.importance = 5;
  await reconcile(db);
  const restored = await selection(db, 7);
  assert.deepEqual(restored.prefs, saved.prefs);
  assert.ok(restored.baseline && restored.baseline >= Date.parse(release));
  assert.deepEqual((await queue())?.entries.map((e) => e.notice.target.kind), ['releases', 'releases']);
  assert.equal((await native.pending()).length, 2);
  await editChoices(db, 7, () => ({ paused: true }), false);
  await reconcile(db);
  assert.deepEqual(await native.pending(), []);
  assert.equal((await selection(db, 7)).prefs.wishlist, 'always');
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

test('iOS accepts provisional authorization, uses a disposable cover and retries rejected artwork as text', async () => {
  platform.OS = 'ios';
  permission = { status: 'undetermined', ios: { status: 3 } };
  cached = '/images/art.jpg';
  rejectImage = true;
  await native.schedule('x', notice);
  const url = 'file:///cache/copy.jpg';
  assert.deepEqual(calls, [
    { from: 'file:///images/art.jpg', to: url },
    ['x', { title: 'Title', body: 'Artist', attachments: [{ identifier: 'cover', url, type: 'public.jpeg' }] }, null],
    ['delete', url],
    ['x', { title: 'Title', body: 'Artist' }, null],
  ]);
});

test('iOS cache misses degrade to text, denial stops scheduling', async () => {
  platform.OS = 'ios';
  await native.schedule('x', notice);
  permission = { status: 'denied' };
  await assert.rejects(native.schedule('y', notice));
  assert.deepEqual(calls, [['x', { title: 'Title', body: 'Artist' }, null]]);
});

test('iOS schedules a cached cover no earlier than the ledger time and removes only its temporary copy', async () => {
  platform.OS = 'ios';
  cached = '/images/art.jpg';
  const second = Math.floor(Date.now() / 1000) + 60;
  await native.schedule('x', { ...notice, at: second * 1000 + 1 });
  const url = 'file:///cache/copy.jpg';
  assert.deepEqual(calls, [
    { from: 'file:///images/art.jpg', to: url },
    ['x', { title: 'Title', body: 'Artist', attachments: [{ identifier: 'cover', url, type: 'public.jpeg' }] },
      { type: 'date', timestamp: (second + 1) * 1000 }],
    ['delete', url],
  ]);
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
