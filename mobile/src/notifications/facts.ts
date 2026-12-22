/** Notification and preview candidates from the replayable Projection (ADR-0031). Membership is live at read time. */
import type { SQLiteDatabase } from 'expo-sqlite';

import { startOfReleaseDay } from '../domain/upcoming';
import { DAY_MS } from '../lib/time';
import { TRACK_OF_HELD_ALBUM } from '../store/queries';
import type { ReleaseFact } from './types';

type FactRow = Omit<ReleaseFact, 'announcedAt' | 'releasedAt' | 'onSaleAt' | 'observedAt' | 'preorder' | 'followed' | 'wishlisted'> & {
  announcedAt: string | null;
  releasedAt: string | null;
  onSaleAt: string | null;
  releaseId: number | null;
  announcementId: number | null;
  observedAt: string | null;
  preorder: number | null;
  followed: number;
  wishlisted: number;
};

function instant(value: string | null, now: number): number | null {
  const ms = value === null ? NaN : Date.parse(value);
  return ms <= now ? ms : null;
}

export async function readFacts(db: SQLiteDatabase, now: number, replayThrough = 0): Promise<readonly ReleaseFact[]> {
  const floor = new Date(startOfReleaseDay(new Date(now)).getTime() - 16 * DAY_MS).toISOString();
  const rows = await db.getAllAsync<FactRow>(
    `with candidates as (
       select item_type, item_id from releases where release_date >= ?
       union select item_type, item_id from releases where announced_at >= ?
       union select item_type, item_id from releases where released_at >= ?
       union select item_type, item_id from wishlist_items
     )
     select r.item_type || ':' || r.item_id as key, r.title, coalesce(r.artist_credit, p.name, '') as artist,
       cast(r.band_id as text) as bandId, cast(r.art_id as text) as artId, substr(r.release_date, 1, 10) as day,
       r.announced_at as announcedAt, r.released_at as releasedAt, r.on_sale_at as onSaleAt, r.observed_preorder as preorder,
       r.released_observation_id as releaseId, r.announced_observation_id as announcementId,
       r.preorder_observed_at as observedAt, f.band_id is not null as followed, w.item_id is not null as wishlisted,
       r.url, r.num_streamable_tracks as playing, r.num_tracks as total
     from candidates c join releases r using (item_type, item_id)
     left join pages p on p.band_id = r.band_id
     left join follows f on f.band_id = r.band_id
     left join wishlist_items w on w.item_type = r.item_type and w.item_id = r.item_id
     where not ${TRACK_OF_HELD_ALBUM}
     order by r.release_date is null, r.release_date, r.item_type, r.item_id`,
    [floor, floor, floor],
  );
  return rows.map(({ releaseId, announcementId, ...row }) => {
    const observedAt = instant(row.observedAt, now);
    const preorder = observedAt === null || row.preorder === null ? null : row.preorder === 1;
    const releasedAt = preorder === false ? instant(row.releasedAt, now) : null;
    const eventId = releasedAt === null ? announcementId : releaseId;
    return {
      ...(eventId !== null && eventId <= replayThrough ? { replayed: true as const } : {}),
      ...row, followed: row.followed === 1, wishlisted: row.wishlisted === 1, preorder, observedAt,
      announcedAt: instant(row.announcedAt, now),
      releasedAt,
      onSaleAt: releasedAt === null ? null : instant(row.onSaleAt, now),
    };
  });
}
