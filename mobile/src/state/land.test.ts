/// <reference types="node" />
/**
 * The two ways a response outside a gather turn enters the store (ADR-0004): `putRaw` answers after its fold, and
 * `putRawFoldLater` answers once the document is stored, folds after, reports a failed fold as `fold_failed` and
 * invalidates the screens either way, with nothing left to reject unhandled.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { feedPayload, purchaseAt } from '../../test/fixtures';
import { openTestStore } from '../../test/nodeDb';
import { FEED_UPDATES_ENDPOINT } from '../domain/endpoints';
import { countForProjection } from '../store/rawDocuments';
import type { ErrorReport } from '../tally/errorReport';
import { errorReports } from '../tally/errors';
import { turnSharingOn } from '../tally/outbox';
import { putRaw, putRawFoldLater } from './land';

const AT = Math.floor(Date.UTC(2026, 8, 29, 12, 0, 0) / 1000);
const DOC = { endpoint: FEED_UPDATES_ENDPOINT, payload: feedPayload({ entries: [purchaseAt(7000, AT)] }), fetchedAt: new Date(AT * 1000).toISOString() };

async function settle() {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((done) => setImmediate(done));
}

/** A store whose fold transactions wait for `open`, reporting into its own outbox, and the invalidations it saw. */
async function store(t: TestContext) {
  const { db, close } = await openTestStore();
  await turnSharingOn(db, '3b9f0c52-8a0e-4c2f-9a41-6f1d2b7e9c10', AT * 1000);
  errorReports.setSink(db);
  t.after(() => { errorReports.setSink(null); close(); });
  t.mock.method(console, 'warn', () => undefined);
  let open: () => void = () => undefined;
  const gate = new Promise<void>((done) => { open = done; });
  const exclusive = db.withExclusiveTransactionAsync.bind(db);
  t.mock.method(db, 'withExclusiveTransactionAsync', async (task: Parameters<SQLiteDatabase['withExclusiveTransactionAsync']>[0]) => {
    await gate;
    return exclusive(task);
  });
  let invalidated = 0;
  const deps = { db, invalidate: () => { invalidated += 1; } };
  const reported = async () => (await db.getAllAsync<{ body: string }>("select body from tally_outbox where kind = 'error'"))
    .map((row) => (JSON.parse(row.body) as ErrorReport).code);
  const stories = async () => (await db.getAllAsync<{ item_id: number }>('select item_id from stories')).map((row) => row.item_id);
  return { db, deps, open, invalidated: () => invalidated, reported, stories };
}

test('putRawFoldLater answers once the document is stored, before its fold, and invalidates after the fold', async (t) => {
  const at = await store(t);
  assert.deepEqual(await putRawFoldLater(at.deps, DOC), { deduped: false });
  assert.deepEqual(await countForProjection(at.db), { held: 1, waiting: 1 }, 'stored, not folded yet');
  assert.equal(at.invalidated(), 0);
  at.open();
  await settle();
  assert.deepEqual(await at.stories(), [7000]);
  assert.equal(at.invalidated(), 1);
  assert.deepEqual(await at.reported(), []);
});

test('a failed deferred fold is reported as fold_failed and still invalidates', async (t) => {
  const at = await store(t);
  await at.db.execAsync(`create trigger full before insert on stories begin select raise(abort, 'database or disk is full'); end`);
  await putRawFoldLater(at.deps, DOC);
  at.open();
  await settle();
  assert.deepEqual(await at.reported(), ['fold_failed']);
  assert.equal(at.invalidated(), 1);
  assert.deepEqual(await countForProjection(at.db), { held: 1, waiting: 1 }, 'the next fold takes it');
});

test('a stored twin folds nothing and invalidates nothing', async (t) => {
  const at = await store(t);
  at.open();
  await putRaw(at.deps, DOC);
  assert.equal(at.invalidated(), 1);
  assert.deepEqual(await putRawFoldLater(at.deps, DOC), { deduped: true });
  await settle();
  assert.equal(at.invalidated(), 1);
});

test('putRaw answers after its fold and leaves a failed one to its caller', async (t) => {
  const at = await store(t);
  at.open();
  await at.db.execAsync(`create trigger full before insert on stories begin select raise(abort, 'database or disk is full'); end`);
  await assert.rejects(putRaw(at.deps, DOC), /database or disk is full/);
  await at.db.execAsync('drop trigger full');
  await putRaw(at.deps, { ...DOC, payload: feedPayload({ entries: [purchaseAt(7001, AT)] }) });
  assert.deepEqual((await at.stories()).sort((a, b) => a - b), [7000, 7001]);
  assert.deepEqual(await at.reported(), []);
});
