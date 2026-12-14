/** Only followed publishing Pages appear here, including distinct Pages with the same name (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { parseFollowingBands } from '../../domain/parseFollowingBands';
import { COLLECTION_ITEMS_ENDPOINT, FOLLOWING_BANDS_ENDPOINT } from '../../domain/endpoints';
import { GATHER_KEY, IDENTITY_KEY } from '../../store/kv';
import { words } from './copy';

type Followed = {
  id: string; name: string; url: string | null; duplicates: number; imageId: number | null; wishlisted: number; owned: number;
};

export async function followedPages(db: SQLiteDatabase) {
  // Use the publisher from the collection itself, even before a catalog or Feed has arrived.
  // Count a purchase once even when the previous wishlist snapshot still contains it.
  const rows = await db.getAllAsync<Followed>(
    `with snapshot as (
       select json_extract(value, '$.collection') data from kv where key = ?
     ), owned as (
       select j.key item, min(j.value) band_id from snapshot s,
         json_each(s.data, case when json_extract(s.data, '$.fetchedAt') is null then '$.pending' else '$.published' end) page
       join raw_documents d on d.id = page.value, json_each(d.payload, '$.purchases') j
       where d.endpoint = ?
         and json_extract(d.payload, '$.fanId') = (select json_extract(value, '$.fanId') from kv where key = ?)
       group by j.key having min(j.value) = max(j.value)
     ), music as (
       select band_id, 1 bought from owned
       union all
       select band_id, 0 from wishlist_items where item_type || item_id not in (select item from owned)
     ), totals as (
       select band_id, sum(bought) owned, count(*) - sum(bought) wishlisted from music group by band_id
     )
     select cast(f.band_id as text) id, p.name, p.url, p.image_id imageId,
            coalesce(t.wishlisted, 0) wishlisted, coalesce(t.owned, 0) owned, count(*) over (partition by p.name collate nocase) duplicates
     from follows f join pages p using (band_id)
     left join totals t using (band_id)
     where trim(p.name) <> '' order by coalesce(t.owned + t.wishlisted, 0) desc, p.name collate nocase, f.band_id`,
    [GATHER_KEY, COLLECTION_ITEMS_ENDPOINT, IDENTITY_KEY],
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
