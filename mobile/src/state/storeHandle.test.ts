/// <reference types="node" />
/** The one open store over `node:sqlite`, with the native module's open and delete answered here (test/register.mjs). */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { feedPayload, purchaseAt } from '../../test/fixtures';
import { openTestStore } from '../../test/nodeDb';
import { PROJECTION_VERSION, PROJECTION_VERSION_KEY, REPLAY_STRETCH_MS } from '../store/projection';
import { readKv } from '../store/kv';
import { insertRawDocument } from '../store/rawDocuments';
import { openSharedStore, removeSharedStore, replayOnce } from './storeHandle';

const native = globalThis as {
  __openDatabaseAsync?: () => Promise<SQLiteDatabase>;
  __deleteDatabaseAsync?: (name: string) => Promise<void>;
};
let opens: number;
let closed: SQLiteDatabase[];

beforeEach(() => {
  opens = 0;
  closed = [];
  native.__openDatabaseAsync = async () => {
    opens += 1;
    const { db, close } = await openTestStore();
    return Object.assign(db, { closeAsync: async () => { closed.push(db); close(); } });
  };
  native.__deleteDatabaseAsync = async () => undefined;
});

afterEach(async () => {
  await removeSharedStore();
  delete native.__openDatabaseAsync;
  delete native.__deleteDatabaseAsync;
});

test('callers that open at once share one handle, and a failed open is tried again', async () => {
  const works = native.__openDatabaseAsync;
  native.__openDatabaseAsync = () => Promise.reject(new Error('disk I/O error'));
  const failed = await Promise.allSettled([openSharedStore(), openSharedStore()]);
  assert.deepEqual(failed.map((open) => open.status), ['rejected', 'rejected']);

  native.__openDatabaseAsync = works;
  const [first, second] = await Promise.all([openSharedStore(), openSharedStore()]);
  assert.equal(first, second);
  assert.equal(await openSharedStore(), first);
  assert.equal(opens, 1);
});

test('an open that arrives while the store is being removed waits for the fresh one', async () => {
  const old = await openSharedStore();
  const deleting = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();
  native.__deleteDatabaseAsync = () => { asked.resolve(); return deleting.promise; };
  const removing = removeSharedStore();
  const opening = openSharedStore();
  await asked.promise;
  assert.deepEqual(closed, [old]);
  assert.equal(opens, 1, 'nothing opens the file while it is being deleted');
  deleting.resolve();
  await removing;
  const fresh = await opening;
  assert.notEqual(fresh, old);
  assert.equal(await openSharedStore(), fresh);
  assert.equal(await readKv(fresh, 'gather'), null, 'the fresh handle answers');
});

test('the launch replay runs once per store, and a caller that finds it running hears the rest of its progress', async (t) => {
  const db = await openSharedStore();
  for (const itemId of [1001, 1002, 1003]) {
    await insertRawDocument(db, { endpoint: 'fan_dash_feed_updates', payload: feedPayload({ entries: [purchaseAt(itemId, 1_790_000_000)] }), fetchedAt: new Date(itemId).toISOString() });
  }
  let clock = 0;
  t.mock.method(Date, 'now', () => (clock += REPLAY_STRETCH_MS));
  const late: number[] = [];
  const joined: Promise<void>[] = [];
  await replayOnce(db, (done) => {
    if (done === 1) joined.push(replayOnce(db, (seen) => late.push(seen)));
  });
  await Promise.all(joined);
  assert.deepEqual(late.slice(-2), [2, 3]);
  assert.equal(await readKv(db, PROJECTION_VERSION_KEY), PROJECTION_VERSION);

  await db.runAsync('delete from kv');
  await replayOnce(db);
  assert.equal(await readKv(db, PROJECTION_VERSION_KEY), null, 'a later caller starts no second replay');
});
