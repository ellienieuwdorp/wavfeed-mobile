/** The same on-device reconciliation runs after a gather and when choices, clock or permission change (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { SAMPLE_MODE } from '@/dev/sampleMode';
import type { GatherState } from '@/fetcher/sink';
import { deleteKv, GATHER_KEY, readKv, writeKv } from '@/store/kv';
import { rebuildDue } from '@/store/projection';

import { coverage } from './coverage';
import { readFacts } from './facts';
import { individuals } from './individual';
import { consume, deliver, stillWanted, type Ledger } from './ledger';
import * as os from './native';
import { activeFan, changed, changes, prune, save, selection, serial, SETTINGS, type Selection } from './preferences';
import { planRoundups } from './roundup';
import { ScheduleError, selected, type Notice, type Preferences } from './types';

const QUEUE = 'reminderQueue';

function token() {
  const { randomUUID }: typeof import('expo-crypto') = require('expo-crypto');
  return randomUUID();
}

async function clearQueue(db: SQLiteDatabase) {
  await os.clearAll();
  await deleteKv(db, QUEUE);
}

async function reset(db: SQLiteDatabase) {
  await deleteKv(db, SETTINGS);
  changes.notify();
  await clearQueue(db);
}

export function removeReminders() {
  return serial(os.clearAll);
}

export function takeTap(db: SQLiteDatabase, owner: number, id: string) {
  return serial(async () => {
    const ledger = await readKv<Ledger>(db, QUEUE);
    if (!ledger || ledger.owner !== owner || await activeFan(db) !== owner) return null;
    const target = consume(ledger, id, Date.now());
    if (target) await writeKv(db, QUEUE, ledger);
    return target;
  });
}

async function plan(db: SQLiteDatabase, current: Selection, state: GatherState) {
  const { saved, names } = await prune(db, current, state);
  const now = new Date();
  const facts = await readFacts(db, now.getTime());
  const fresh = await coverage(db, state);
  const observed = fresh && facts.reduce((last, f) =>
    f.followed ? Math.max(last, f.releasedAt ?? 0, f.announcedAt ?? 0) : last, fresh.newest);
  const since = Math.max(saved.prefs.since, saved.baseline ?? 0);
  const roundups = planRoundups({ ...saved.prefs, since }, facts, now, fresh?.oldest ?? null, observed);
  const singles = state.initialWalkDone && !state.repair ? individuals(saved, facts, names, now) : [];
  return { notices: [...roundups, ...singles], prefs: saved.prefs };
}

/** A heart can finish while the native queue is being read. Check its current row just before submission. */
async function eligible(db: SQLiteDatabase, notice: Notice) {
  if (notice.target.kind !== 'player') return true;
  const [type, id] = notice.target.key.split(':');
  const match = await db.getFirstAsync(
    `select 1 from releases r where r.item_type = ? and r.item_id = ? and
      (exists (select 1 from follows where band_id = r.band_id and band_id = ?)
        or (? and exists (select 1 from wishlist_items where item_type = r.item_type and item_id = r.item_id)))`,
    [type ?? '', Number(id), notice.pageId ?? null, notice.wishlistMatch ? 1 : 0],
  );
  return match !== null;
}

async function sync(db: SQLiteDatabase, signal?: AbortSignal) {
  const current = await readKv<Selection>(db, SETTINGS);
  const held = await readKv<Ledger>(db, QUEUE);
  if (!current && !held) return;
  const owner = await activeFan(db);
  if (!current || owner !== current.owner || (held && owner !== held.owner)) return reset(db);
  if (!selected(current.prefs)) {
    if (held) await clearQueue(db);
    return;
  }
  const granted = await os.permission() === 'granted';
  const state = await readKv<GatherState>(db, GATHER_KEY);
  if (state?.identity?.fanId !== owner) return reset(db);
  if (!granted) {
    if (current.baseline !== undefined) {
      delete current.baseline;
      await save(db, current);
    }
    if (held) await clearQueue(db);
  }
  if (await rebuildDue(db)) return;
  if (!granted) {
    await prune(db, current, state);
    return;
  }
  if (current.baseline === undefined && state.initialWalkDone) {
    current.baseline = Date.now();
    await save(db, current);
  }
  const { notices, prefs } = await plan(db, current, state);
  const ledger = held ?? { owner, entries: [] };
  const active = async () => !signal?.aborted && await activeFan(db) === owner;
  if (!(await active())) return;
  await deliver(os, ledger, notices, Date.now(), token, () => writeKv(db, QUEUE, ledger), active,
    (notice) => stillWanted(notice, prefs), (notice) => eligible(db, notice));
  if (await activeFan(db) !== owner) await reset(db);
}

/** A notification error cannot fail a gather. An unfinished submission remains retryable on the next pass. */
export function reconcile(db: SQLiteDatabase, signal?: AbortSignal) {
  if (SAMPLE_MODE || signal?.aborted) return Promise.resolve();
  return serial(() => sync(db, signal)).catch(() => undefined);
}

export function editChoices(
  db: SQLiteDatabase, owner: number, patch: (p: Preferences) => Partial<Preferences>, ask: boolean,
) {
  return serial(async () => {
    if (SAMPLE_MODE || await activeFan(db) !== owner) return;
    const current = await selection(db, owner);
    const next = changed(current, patch(current.prefs), Date.now());
    if (await activeFan(db) !== owner) return;
    await save(db, next);
    if (ask && selected(next.prefs) && await os.permission() === 'undetermined') await os.permission(true);
    try {
      await sync(db);
    } catch (cause) {
      // The preferences are committed. A later reconciliation can retry the native queue.
      throw new ScheduleError('Could not reconcile saved reminders', { cause });
    }
  });
}
