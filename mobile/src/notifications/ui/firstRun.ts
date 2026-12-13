/** Only a first sign-in leaves an invitation. Consume it before navigation so dismissal also counts (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { deleteKv, readKv, writeKv } from '@/store/kv';

const SETUP = 'notificationSetup';

export function offerSetup(db: SQLiteDatabase, fanId: number) {
  return writeKv(db, SETUP, fanId);
}

export async function takeSetup(db: SQLiteDatabase, fanId: number, active: () => boolean) {
  if (await readKv<number>(db, SETUP) !== fanId || !active()) return false;
  await deleteKv(db, SETUP);
  return true;
}
