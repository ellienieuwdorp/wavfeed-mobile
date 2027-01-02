/** The newest check dates verified finds. The oldest decides whether the count needs partial wording (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { complete, type GatherState } from '@/fetcher/sink';

export async function coverage(db: SQLiteDatabase, state: GatherState) {
  // Reading another page of history can advance lastSuccessAt without checking the latest music.
  const poll = state.initialWalkDone && !state.repair ? state.lastSuccessAt : null;
  const head = state.recentHeadAt ?? poll;
  if (head === null || !complete(state.followsStatus) || state.followsFetchedAt === null ||
      state.lastError === 'other_fan' || state.lastError === 'store_error') return null;
  const row = await db.getFirstAsync<{ total: number; checked: number; oldest: string | null; newest: string | null }>(
    `select count(*) total, count(p.catalog_read_at) checked, min(p.catalog_read_at) oldest, max(p.catalog_read_at) newest
     from follows f left join band_sweeps b on b.band_id = f.band_id and b.failures = 0
     left join pages p on p.band_id = b.band_id`,
  );
  if (!row) return null;
  return {
    oldest: poll !== null && !state.lastError && row.total === row.checked
      ? Math.min(poll, state.followsFetchedAt, row.oldest ? Date.parse(row.oldest) : Infinity)
      : null,
    newest: Math.max(head, poll ?? 0, state.followsFetchedAt, row.newest ? Date.parse(row.newest) : 0),
  };
}
