/// <reference types="node" />
/** Exercise the real destination hook over SQLite, standing in for React and the native navigators (ADR-0031). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compile } from '../../test/compile';
import { bandDetailsPayload, followingBandsFirstPage, UPCOMING_ITEM_ID } from '../../test/fixtures';
import { FAN } from '../../test/gatherRig';
import { testDb } from '../../test/nodeDb';
import { insertRawDocument } from '@/store/rawDocuments';
import { fold } from '@/store/projection';
import * as standing from '@/state/standing';
import type { useNoticeDestination } from './destination';
import type { Visit } from './visit/selection';
import * as preview from './visit/preview';

const key = `a:${UPCOMING_ITEM_ID}`;
const notice = { kind: 'releases', keys: [key], label: 'Weekly roundup · 2 Oct' } as const;

test('a cold tap navigates, a warm tap pops Upcoming, a modal returns to the tab, and a pending player cannot steal focus', async (t) => {
  const db = await testDb(t);
  const routes: unknown[] = [];
  const visits: Visit[] = [];
  let busy = false;
  let gathers = 0;
  let root: object = { name: '(tabs)' };
  const nav = {
    getRootState: () => ({ index: 0, routes: [{ name: '__root', state: { index: 0, routes: [root] } }] }),
    dispatch: (action: unknown) => routes.push(action),
  };
  let cleanup: () => void = () => { assert.fail('expected a mounted account'); };
  const imports: Record<string, unknown> = {
    react: {
      useRef: (current: unknown) => ({ current }),
      useLayoutEffect: (fn: () => () => void) => { cleanup = fn(); },
      useCallback: (fn: unknown) => fn,
    },
    'expo-router': {
      router: { navigate: (href: unknown) => routes.push(href), dismissTo: (href: string) => routes.push(['dismiss', href]) },
      useNavigationContainerRef: () => nav,
    },
    '@/state/appState': { useAppState: () => ({ db, gather: { identity: FAN, pausedReason: null }, runGather: async () => { gathers++; } }) },
    '@/state/gather': { gatherRunning: () => busy },
    '@/state/releaseFilter': { endLink() {}, startVisit: (_db: unknown, visit: Visit) => visits.push(visit) },
    '@/state/standing': standing,
    './NoticePlayer': { holdPreview() {} },
    './visit/preview': preview,
  };
  const mod = { exports: {} as { useNoticeDestination: typeof useNoticeDestination } };
  compile(new URL('./destination.tsx', import.meta.url)).runInNewContext({
    module: mod, exports: mod.exports, require: (name: string) => imports[name],
  });
  const tap = mod.exports.useNoticeDestination();
  tap({ ...notice, keys: ['a:0'] });
  tap({ kind: 'player', key: 'a:1e2' });
  assert.equal(routes.length, 0);
  tap(notice);
  assert.equal(routes[0], '/releases');
  root = { name: '(tabs)', state: { routes: [{ name: 'releases', state: { key: 'stack', routes: [{ name: 'index' }, { name: 'upcoming' }] } }] } };
  busy = true;
  tap(notice);
  assert.deepEqual(JSON.parse(JSON.stringify(routes[1])), { type: 'NAVIGATE', target: 'stack', payload: { name: 'index', pop: true } });
  assert.notEqual(visits[0]?.id, visits[1]?.id);
  root = { name: 'filters' };
  const player = { kind: 'player', key } as const;
  tap(player);
  tap(notice);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(routes.slice(2), [['dismiss', '/releases']]);
  assert.equal(gathers, 1);
  tap(player);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(visits.at(-1)?.missing, true);
  const fetchedAt = new Date().toISOString();
  await insertRawDocument(db, { endpoint: 'following_bands', payload: followingBandsFirstPage(), fetchedAt });
  await insertRawDocument(db, { endpoint: 'band_details', payload: bandDetailsPayload(), fetchedAt });
  await fold(db);
  tap(player);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(JSON.stringify(routes.at(-1)), /^\{"pathname":"\/player","params":\{"preview":"\d+"\}\}$/);
  const before = routes.length;
  tap(player);
  cleanup();
  tap(notice);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(routes.length, before);

  const data = await preview.readPreview(db, key);
  assert.ok(data);
  const release = { itemType: 'album', itemId: data.row.itemId, title: 'Release', artist: '', artUrl: null, hue: 0, url: '' } as const;
  const plays: unknown[] = [];
  const actions = { isPlaying: () => true, play: (r: unknown) => plays.push(r) };
  const sheet = preview.previewPlayer({ ...data, row: { ...data.row, playing: 1 } }, release, actions);
  assert.equal(sheet.playing, false);
  assert.equal(sheet.isPlaying(), true);
  assert.equal(plays.length, 0);
  sheet.toggle();
  assert.deepEqual(plays, [release]);
  const silent = preview.previewPlayer({ ...data, row: { ...data.row, playing: 0 } }, release, actions);
  assert.equal(silent.status, 'unplayable');
  silent.toggle();
  assert.equal(plays.length, 1);
  await db.runAsync('delete from follows');
  assert.equal(await preview.readPreview(db, key), null);
});
