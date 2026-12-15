/** A Fan id means setup is pending. False records that the Fan has already seen the choices (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { IDENTITY_KEY, readKv, writeKv } from '@/store/kv';

import { SETTINGS } from '../preferences';

const SETUP = 'notificationSetup';

export function offerSetup(db: SQLiteDatabase, fanId: number) {
  return writeKv(db, SETUP, fanId);
}

export async function takeSetup(db: SQLiteDatabase, fanId: number, active: () => boolean) {
  if (await readKv<number | false>(db, SETUP) !== fanId || !active()) return false;
  await writeKv(db, SETUP, false);
  return true;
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
