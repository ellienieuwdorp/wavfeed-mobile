/** Only followed publishing Pages appear here, including distinct Pages with the same name (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

export function followedPages(db: SQLiteDatabase) {
  return db.getAllAsync<{ id: string; name: string; url: string | null; duplicates: number }>(
    `select cast(f.band_id as text) id, p.name, p.url, count(*) over (partition by p.name collate nocase) duplicates
     from follows f join pages p using (band_id)
     where trim(p.name) <> '' order by p.name collate nocase, f.band_id`,
  );
}
