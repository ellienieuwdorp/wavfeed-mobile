/** Wishlist and followed Page reminders share the gather's public page attempts and quota (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { ReleaseKey } from '@/domain/endpoints';
import { aheadFrom } from '@/domain/upcoming';
import { DAY_MS, HOUR_MS } from '@/lib/time';
import { permission } from '@/notifications/native';
import { readPreferences } from '@/notifications/preferences';
import { intentOf } from '@/wishlist/membership';
import { eligibleAlbum, watching } from '@/wishlist/reminders';

import { BACKOFF_AFTER_FAILURES, BACKOFF_MS, RETRY_AFTER_MS, type DueRelease } from './enrichment';
import { TRACK_OF_HELD_ALBUM } from './queries';

type Candidate = DueRelease & {
  day: string | null; preorder: 1 | null; playing: number | null; total: number | null;
  wishlisted: number; subscribed: number; attempted_at: string | null; failures: number | null;
};

function dueAt(row: Candidate, now: number): number {
  // A list can repeat a flag every turn. Only an actual page attempt consumes a check.
  const tried = row.attempted_at ? Date.parse(row.attempted_at) : 0;
  if (!row.day) return tried ? tried + BACKOFF_MS : now;
  const failures = row.failures ?? 0;
  const retry = failures >= BACKOFF_AFTER_FAILURES ? BACKOFF_MS : failures ? RETRY_AFTER_MS : 0;
  const day = Date.parse(row.day);
  const first = now < day ? day - DAY_MS : day;
  // A prior-day success cannot suppress the check on release day. Later visits taper to weekly.
  const gap = now < day || now >= day + 7 * DAY_MS ? BACKOFF_MS : now < day + DAY_MS ? 6 * HOUR_MS : DAY_MS;
  return Math.max(tried + retry, tried < first ? first : tried + gap);
}

/** Repeat the same selection for one queued key immediately before its request, after any changes while waiting. */
export async function readReminderChecks(db: SQLiteDatabase, now: number, only?: ReleaseKey): Promise<DueRelease[]> {
  const prefs = await readPreferences(db);
  if (prefs.paused) return [];
  const pages = Object.keys(prefs.pages);
  const albums = prefs.wishlist === 'always' || (prefs.wishlist === 'ask' && Object.values(prefs.watches).some(Boolean));
  if ((!albums && !pages.length) || await permission() !== 'granted') return [];
  const rows = await db.getAllAsync<Candidate>(
    `with targets as (
       select item_type, item_id, 0 as subscribed from wishlist_items where ? and item_type = 'a'
       union all
       select r.item_type, r.item_id, 1 from json_each(?) p
       join follows f on f.band_id = cast(p.value as integer)
       join releases r on r.band_id = f.band_id
       where r.observed_preorder = 1 and r.release_date < ? and not ${TRACK_OF_HELD_ALBUM}
     )
     select r.item_type as itemType, r.item_id as itemId, r.url, substr(r.release_date, 1, 10) as day,
       r.observed_preorder as preorder, r.num_streamable_tracks as playing, r.num_tracks as total,
       min(t.subscribed) = 0 as wishlisted, max(t.subscribed) as subscribed, a.attempted_at, a.failures
     from targets t join releases r using(item_type, item_id)
     left join release_page_attempts a using(item_type, item_id)
     where r.observed_preorder is not 0 and r.released_at is null and r.url <> ''
       ${only ? 'and r.item_type = ? and r.item_id = ?' : ''}
     group by r.item_type, r.item_id`,
    [albums ? 1 : 0, JSON.stringify(pages), aheadFrom(new Date(now)).toISOString(), ...(only ? [only.itemType, only.itemId] : [])],
  );
  const due: { at: number; page: DueRelease }[] = [];
  for (const row of rows) {
    const { itemType, itemId, url, day, playing, total } = row;
    const key = `${itemType}:${itemId}`;
    if (!row.subscribed) {
      if (!watching(prefs, key) || intentOf(db, key) !== null) continue;
      const album = { key, day, playing, total, wishlisted: !!row.wishlisted, preorder: row.preorder ? true : null, releasedAt: null };
      if (!eligibleAlbum(album, now, prefs.watches[key])) continue;
    }
    const at = dueAt(row, now);
    if (at <= now) due.push({ at, page: { itemType, itemId, url } });
  }
  return due.sort((a, b) => a.at - b.at).slice(0, 2).map(({ page }) => page);
}
