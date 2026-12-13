/** Only followed publishing Pages appear here, including distinct Pages with the same name (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

export function followedPages(db: SQLiteDatabase) {
  return db.getAllAsync<{ id: string; name: string; url: string | null; duplicates: number; imageId: number | null; wishlisted: number }>(
    `select cast(f.band_id as text) id, p.name, p.url, p.image_id imageId,
            coalesce(w.total, 0) wishlisted, count(*) over (partition by p.name collate nocase) duplicates
     from follows f join pages p using (band_id)
     left join (select band_id, count(*) total from wishlist_items group by band_id) w using (band_id)
     where trim(p.name) <> '' order by wishlisted desc, p.name collate nocase, f.band_id`,
  );
}
