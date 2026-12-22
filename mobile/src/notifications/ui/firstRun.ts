/** A Fan id means setup is pending, also after a restart. False records that the Fan finished it (ADR-0031). */
import { useSyncExternalStore } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';

import { listeners } from '@/lib/listeners';
import { IDENTITY_KEY, readKv, type StoredIdentity, writeKv } from '@/store/kv';

import { SETTINGS } from '../preferences';

const SETUP = 'notificationSetup';

// Held in memory too, so the guard over the tabs moves in the render that publishes the Fan.
const { subscribe, notify } = listeners();
let pending: number | null = null;

function publish(fanId: number | null) {
  pending = fanId;
  notify();
}

export const setupFan = () => pending;
export const useSetupFan = () => useSyncExternalStore(subscribe, setupFan);

/** Rejects when the marker cannot be read twice over: taken for none, it would open the tabs on a setup still to come. */
export async function loadSetup(db: SQLiteDatabase) {
  const read = () => readKv<number | false>(db, SETUP);
  publish(await read().catch(read) || null);
}

/** A store's first Fan and their pending setup are one statement, so neither can be kept without the other. */
export async function installFan(db: SQLiteDatabase, fan: StoredIdentity) {
  await db.runAsync(
    'insert into kv (key, value) values (?, ?), (?, ?) on conflict (key) do update set value = excluded.value',
    [IDENTITY_KEY, JSON.stringify(fan), SETUP, JSON.stringify(fan.fanId)],
  );
  publish(fan.fanId);
}

/** The tabs open at once. A failed write only asks again at the next launch. */
export function finishSetup(db: SQLiteDatabase) {
  publish(null);
  return writeKv(db, SETUP, false).catch(() => undefined);
}

// Only an earlier installation can already hold a Fan without either setup or preferences.
export async function needsInvitation(db: SQLiteDatabase, fanId: number) {
  const row = await db.getFirstAsync(
    `select 1 from kv where key = ? and json_extract(value, '$.fanId') = ?
       and not exists (select 1 from kv where key in (?, ?))`,
    [IDENTITY_KEY, fanId, SETUP, SETTINGS],
  );
  return row !== null;
}

export async function finishInvitation(db: SQLiteDatabase, fanId: number) {
  await db.runAsync(
    `insert or ignore into kv (key, value) select ?, 'false' from kv
     where key = ? and json_extract(value, '$.fanId') = ?`, [SETUP, IDENTITY_KEY, fanId],
  );
}
