/** Distinguish a proved empty follow list from missing or incomplete reads (ADR-0030, ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { AppState } from '@/state/appState';
import { patchGather } from '@/state/gatherSink';
import { standingOf, unreached } from '@/state/standing';

type Facts = { complete: number; pages: number; purchases: number; wishlist: number };

export async function readDiscovery(db: SQLiteDatabase) {
  return db.getFirstAsync<Facts>(
    `select coalesce((select complete and not invalid from projection_snapshots where endpoint = 'following_bands'
                        order by snapshot_started_at desc limit 1), 0) as complete,
            exists (select 1 from follows) as pages,
            exists (select 1 from stories s join fans f using (fan_id) where s.story_type = 'purchase') as purchases,
            exists (select 1 from wishlist_items) as wishlist`,
  );
}

function confirmed(gather: AppState['gather'], facts: Facts) {
  return !!gather.identity?.username && gather.followsFetchedAt !== null && gather.followsFetchedAt >= (gather.followsAskedAt ?? 0)
    && !!facts.complete && gather.followsStatus === (facts.pages ? 'complete' : 'complete-empty');
}

export function guidance(gather: AppState['gather'], facts: Facts | null | false, empty: boolean, busy: boolean) {
  if (standingOf(gather.identity, gather.pausedReason) !== 'connected' || gather.lastError === 'other_fan') return null;
  if (unreached(gather) || gather.lastError === 'bandcamp_unreachable') return empty ? 'offline' : null;
  if (gather.lastError || gather.stopped || facts === false) return empty ? 'partial' : null;
  if (!gather.initialWalkDone) return null;
  if (busy || facts === null) return empty ? 'checking' : null;
  if (!confirmed(gather, facts)) return empty ? 'partial' : null;
  if (facts.pages) return empty ? 'quiet' : null;
  if (!empty) return 'hint';
  return facts.purchases ? 'people' : facts.wishlist ? 'wishlist' : 'none';
}

const checking = new WeakSet<SQLiteDatabase>();

/** Only this explicit recheck expires the six-hour follow read. A normal pull still respects it. */
export async function checkAgain(app: Pick<AppState, 'db' | 'setGather' | 'invalidate' | 'runGather' | 'gather'>, running: () => boolean) {
  const { db, gather } = app;
  if (standingOf(gather.identity, gather.pausedReason) !== 'connected' || running() || checking.has(db)) return;
  checking.add(db);
  try {
    await patchGather(app, { followsFetchedAt: null, followsStatus: 'pending' });
    if (!running()) await app.runGather('refresh');
  } finally {
    checking.delete(db);
  }
}
