/** Only followed publishing Pages appear here, including distinct Pages with the same name (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { parseFollowingBands } from '../../domain/parseFollowingBands';
import { COLLECTION_SUMMARY_ENDPOINT, FOLLOWING_BANDS_ENDPOINT } from '../../domain/endpoints';
import { IDENTITY_KEY, PURCHASES_KEY } from '../../store/kv';
import { words } from './copy';

type Followed = {
  id: string; name: string; url: string | null; duplicates: number; imageId: number | null; wishlisted: number; owned: number;
};

export async function followedPages(db: SQLiteDatabase) {
  // Match the Fan's purchases to locally known publishers. A Feed buyer may be somebody else.
  // Count a purchase once even when the previous wishlist snapshot still contains it.
  const rows = await db.getAllAsync<Followed>(
    `with owned as (
       select substr(j.value, 1, 1) item_type, cast(substr(j.value, 2) as integer) item_id
       from raw_documents d, json_each(d.payload, '$.purchases') j
       where d.id = (select cast(value as integer) from kv where key = ?) and d.endpoint = ?
         and json_extract(d.payload, '$.fanId') = (select json_extract(value, '$.fanId') from kv where key = ?)
     ), music as (
       select coalesce(r.band_id, w.band_id) band_id, 1 bought from owned o
       left join releases r using (item_type, item_id)
       left join wishlist_items w using (item_type, item_id)
       union all
       select band_id, 0 from wishlist_items where (item_type, item_id) not in (select item_type, item_id from owned)
     ), totals as (
       select band_id, sum(bought) owned, count(*) - sum(bought) wishlisted from music group by band_id
     )
     select cast(f.band_id as text) id, p.name, p.url, p.image_id imageId,
            coalesce(t.wishlisted, 0) wishlisted, coalesce(t.owned, 0) owned, count(*) over (partition by p.name collate nocase) duplicates
     from follows f join pages p using (band_id)
     left join totals t using (band_id)
     where trim(p.name) <> '' order by coalesce(t.owned + t.wishlisted, 0) desc, p.name collate nocase, f.band_id`,
    [PURCHASES_KEY, COLLECTION_SUMMARY_ENDPOINT, IDENTITY_KEY],
  );
  // Recover missing addresses for same-name Pages from the latest stored follow walk, without replaying history.
  const missing = new Map(rows.filter((row) => row.duplicates > 1 && !row.url).map((row) => [row.id, row]));
  if (missing.size) {
    const recent = await db.getAllAsync<{ payload: string }>(
      `select d.payload from raw_document_observations o join raw_documents d on d.id = o.raw_document_id
       where o.endpoint = ? and o.source_key is null and o.id >= (
         select o.id from raw_document_observations o join raw_documents d on d.id = o.raw_document_id
         where o.endpoint = ? and o.source_key is null and json_extract(d.payload, '$.page') = 1 order by o.id desc limit 1
       ) order by o.id`, [FOLLOWING_BANDS_ENDPOINT, FOLLOWING_BANDS_ENDPOINT],
    );
    for (const { payload } of recent) {
      try {
        for (const page of parseFollowingBands(JSON.parse(payload)).pages) {
          const row = missing.get(String(page.bandId));
          if (row && page.url) row.url = page.url;
        }
      } catch {
        // An unreadable follow batch cannot supply an address.
      }
    }
  }
  return rows;
}

export function pageDetail(row: Followed, mode?: string) {
  const host = row.duplicates > 1 && row.url ? /^https?:\/\/([a-z0-9.-]+)(?:\/|$)/i.exec(row.url)?.[1] : undefined;
  const counts = [row.owned && words.collectionCount(row.owned), row.wishlisted && words.wishlistCount(row.wishlisted)];
  return [host, ...(mode ? [mode] : counts)].filter(Boolean).join(' · ') || undefined;
}

export function selectedFirst(rows: Followed[], selected: object, order?: Map<string, number>) {
  const rank = (id: string) => order?.get(id) ?? Number.MAX_SAFE_INTEGER;
  return [...rows].sort((a, b) => Number(b.id in selected) - Number(a.id in selected) || (order ? rank(a.id) - rank(b.id) : 0));
}
