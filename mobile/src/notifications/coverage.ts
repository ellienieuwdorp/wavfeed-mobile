/** The newest check can report finds. Only the oldest can establish a fresh zero (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { complete, type GatherState } from '@/fetcher/sink';

export async function coverage(db: SQLiteDatabase, state: GatherState) {
  if (!state.initialWalkDone || state.lastError || state.repair || !complete(state.followsStatus) ||
      state.followsFetchedAt === null || state.lastSuccessAt === null) return null;
  const row = await db.getFirstAsync<{ total: number; checked: number; oldest: string | null; newest: string | null }>(
    `select count(*) total, count(p.catalog_read_at) checked, min(p.catalog_read_at) oldest, max(p.catalog_read_at) newest
     from follows f left join band_sweeps b on b.band_id = f.band_id and b.failures = 0
     left join pages p on p.band_id = b.band_id`,
  );
  if (!row) return null;
  return {
    oldest: row.total === row.checked
      ? Math.min(state.lastSuccessAt, state.followsFetchedAt, row.oldest ? Date.parse(row.oldest) : Infinity)
      : null,
    newest: Math.max(state.lastSuccessAt, state.followsFetchedAt, row.newest ? Date.parse(row.newest) : 0),
  };
}
