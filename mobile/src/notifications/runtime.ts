/** The same on-device reconciliation runs after a gather and when choices, clock or permission change (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { SAMPLE_MODE } from '@/dev/sampleMode';
import type { GatherState } from '@/fetcher/sink';
import { deleteKv, readKv, WALK_KEY, writeKv } from '@/store/kv';
import { rebuildDue, REPLAY_THROUGH_KEY } from '@/store/projection';

import { coverage } from './coverage';
import { deliveryFacts } from './facts';
import { individuals } from './individual';
import { consume, deliver, sentFriday, stillWanted, type Ledger } from './ledger';
import * as os from './native';
import { activeFan, changed, changes, choicesOwner, prune, save, selection, serial, SETTINGS, type Selection } from './preferences';
import { planRoundups } from './roundup';
import { ScheduleError, selected, type Notice, type Preferences } from './types';
import { finishInvitation } from './ui/firstRun';
import { uses24Hours } from './ui/format';

const QUEUE = 'reminderQueue';

function token() {
  const { randomUUID }: typeof import('expo-crypto') = require('expo-crypto');
  return randomUUID();
}

/** Keep a sent Friday with the choices, because disabling, pausing or suspending delivery drops its ledger entry. */
async function rememberFriday(db: SQLiteDatabase, held: Ledger | null) {
  const sent = held && sentFriday(held, Date.now());
  const saved = sent && await readKv<Selection>(db, SETTINGS);
  if (!saved || saved.owner !== held.owner || sent.at <= (saved.prefs.reminded?.at ?? 0)) return;
  await save(db, { ...saved, prefs: { ...saved.prefs, reminded: sent } });
}

/** Persist revoked routes before crossing the native bridge. Failed cleanup retries before any submission. */
async function finishCleanup(db: SQLiteDatabase, ledger: Ledger) {
  if (ledger.cleanup === 'all') {
    await os.clearAll();
    await deleteKv(db, QUEUE);
  } else if (ledger.cleanup) {
    for (const id of ledger.cleanup) await os.cancel(id);
    delete ledger.cleanup;
    await writeKv(db, QUEUE, ledger);
  }
}

/** Revoke every tap and record that the phone still owes a full clear. */
async function oweClear(db: SQLiteDatabase, owner: number) {
  const empty: Ledger = { owner, entries: [], cleanup: 'all' };
  await writeKv(db, QUEUE, empty);
  return empty;
}

async function clearQueue(db: SQLiteDatabase, owner: number) {
  await finishCleanup(db, await oweClear(db, owner));
}

/** Without its ledger a kept baseline would alert again on what the Fan has already seen. */
async function dropBaseline(db: SQLiteDatabase, current: Selection) {
  if (current.baseline === undefined) return;
  delete current.baseline;
  delete current.individualSince;
  await save(db, current);
}

async function cancelDisabled(db: SQLiteDatabase, ledger: Ledger, prefs: Preferences) {
  const removed = ledger.entries.filter(({ notice }) => !stillWanted(notice, prefs));
  if (removed.length) {
    const tokens = new Set(removed.map((entry) => entry.token));
    ledger.entries = ledger.entries.filter((entry) => !tokens.has(entry.token));
    ledger.cleanup = [...(Array.isArray(ledger.cleanup) ? ledger.cleanup : []), ...tokens];
    await writeKv(db, QUEUE, ledger);
  }
  await finishCleanup(db, ledger);
}

/** Saved choices stand in for a finished invitation, so its marker is written before they go. A failed write keeps them for a retry. */
async function reset(db: SQLiteDatabase, owner: number) {
  await finishInvitation(db, owner);
  await deleteKv(db, SETTINGS);
  changes.notify();
  await clearQueue(db, owner);
}

/** Clear delivery and the baseline, keeping every choice. The ledger row outlives a failed clear, so a later pass retries. */
async function suspend(db: SQLiteDatabase, current: Selection, held: Ledger | null) {
  await dropBaseline(db, current);
  if (held) await clearQueue(db, held.owner);
}

/** Maintenance or an expired session also reads as signed out. Only another Fan or a sign-out in the app drops choices. */
async function admit(db: SQLiteDatabase, held: Ledger | null) {
  const current = await readKv<Selection>(db, SETTINGS);
  if (!current) {
    if (held) await clearQueue(db, held.owner);
    return null;
  }
  const { state, connected, owner } = await choicesOwner(db);
  if (!state || owner !== current.owner) {
    await reset(db, current.owner);
    return null;
  }
  if (connected) return { current, state, owner };
  if (current.signedOutAfter !== state.lastSuccessAt) {
    current.signedOutAfter = state.lastSuccessAt;
    await save(db, current);
  }
  await suspend(db, current, held);
  return null;
}

/** Events carry their observation time, so a baseline set before the catch-up poll ends would alert on the backlog. */
async function caughtUp(db: SQLiteDatabase, { signedOutAfter }: Selection, state: GatherState) {
  return signedOutAfter === undefined ||
    (state.phase === 'idle' && state.lastSuccessAt !== signedOutAfter && await readKv(db, WALK_KEY) === null);
}

async function recordRemoval(db: SQLiteDatabase) {
  await rememberFriday(db, await readKv<Ledger>(db, QUEUE));
  const current = await readKv<Selection>(db, SETTINGS);
  if (current) await dropBaseline(db, current);
  // An empty ledger routes no taps, so its owner matters only until the clear succeeds.
  await oweClear(db, current?.owner ?? 0);
}

/**
 * Clears the phone before its store is deleted, and rejects if any alert could remain. The record stays in the store
 * for a later pass to retry. A store that takes no writes can still be cleared and deleted. Call it inside `serial`
 * and hold that turn until the store is gone, or a queued pass could schedule again.
 */
export async function removeReminders(db: SQLiteDatabase | null) {
  if (db) await recordRemoval(db).catch(() => undefined);
  await os.clearAll();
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

async function plan(db: SQLiteDatabase, current: Selection, state: GatherState, ledger: Ledger) {
  const { saved, names } = await prune(db, current, state);
  const now = new Date();
  const boundary = await readKv<number>(db, REPLAY_THROUGH_KEY);
  const facts = await deliveryFacts(db, now.getTime(), boundary ?? 0);
  const fresh = await coverage(db, state);
  const observed = fresh && facts.reduce((last, f) =>
    f.followed ? Math.max(last, f.releasedAt ?? 0, f.announcedAt ?? 0) : last, fresh.newest);
  const roundups = planRoundups(saved.prefs, facts, now, fresh?.oldest ?? null, observed,
    { baseline: saved.baseline, ledger, hours24: uses24Hours() });
  const pending = new Set(ledger.entries.map(({ notice }) => notice.id));
  const singles = state.initialWalkDone && !state.repair ? individuals(saved, facts, names, now, pending) : [];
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
  let held = await readKv<Ledger>(db, QUEUE);
  await rememberFriday(db, held);
  const admitted = await admit(db, held);
  if (!admitted || signal?.aborted) return;
  const { current, state, owner } = admitted;
  if (!selected(current.prefs)) {
    if (held) await clearQueue(db, held.owner);
    return;
  }
  if (held && (held.owner !== owner || held.cleanup === 'all')) {
    // A previous Fan's unfinished cleanup must never delete the new Fan's preferences.
    await clearQueue(db, held.owner);
    held = null;
  }
  if (held) await cancelDisabled(db, held, current.prefs);
  const permission = await os.permission();
  if (permission === 'unknown') throw new Error('Could not check notification permission');
  const granted = permission === 'granted';
  if (!granted) await suspend(db, current, held);
  if (await rebuildDue(db)) return;
  if (!granted) {
    await prune(db, current, state);
    return;
  }
  if (current.baseline === undefined) {
    if (current.signedOutAfter !== undefined && !state.initialWalkDone) return;
    if (!(await caughtUp(db, current, state))) return;
    delete current.signedOutAfter;
    current.baseline = Date.now();
    if (!state.initialWalkDone) current.individualSince = null;
    await save(db, current);
  } else if (current.individualSince === null && state.initialWalkDone) {
    current.individualSince = Date.now();
    await save(db, current);
  }
  const ledger = held ?? { owner, entries: [] };
  const { notices, prefs } = await plan(db, current, state, ledger);
  const active = async () => !signal?.aborted && await activeFan(db) === owner;
  try {
    if (await active()) {
      await deliver(os, ledger, notices, Date.now(), token, () => writeKv(db, QUEUE, ledger), active,
        (notice) => stillWanted(notice, prefs), (notice) => eligible(db, notice));
    }
  } finally {
    // The Fan can sign out while the queue is being written.
    await admit(db, ledger);
  }
}

/** A notification error cannot fail a gather. An unfinished submission remains retryable on the next pass.
 * A stopped wake still clears delivery for a Fan who is no longer signed in. */
export function reconcile(db: SQLiteDatabase, signal?: AbortSignal) {
  if (SAMPLE_MODE) return Promise.resolve();
  return serial(() => sync(db, signal)).catch(() => undefined);
}

/** Resolves true once the choices are saved, or false if the Fan is no longer signed in when the edit's turn comes. */
export function editChoices(
  db: SQLiteDatabase, owner: number, patch: (p: Preferences) => Partial<Preferences>, ask: boolean,
) {
  return serial(async () => {
    if (SAMPLE_MODE || await activeFan(db) !== owner) return false;
    const current = await selection(db, owner);
    const next = changed(current, patch(current.prefs), Date.now());
    if (await activeFan(db) !== owner) return false;
    await save(db, next);
    if (ask && selected(next.prefs) && await os.permission() === 'undetermined') await os.permission(true);
    try {
      await sync(db);
    } catch (cause) {
      // The preferences are committed. A later reconciliation can retry the native queue.
      throw new ScheduleError('Could not reconcile saved reminders', { cause });
    }
    return true;
  });
}
