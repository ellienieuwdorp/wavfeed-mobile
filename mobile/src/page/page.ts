/** A publishing Page, its held Releases and the people who bought them (ADR-0031). Only the stored Release key identifies its Page. */
import type { SQLiteDatabase } from 'expo-sqlite';

import { isFetchableTarget, originOf } from '@/bandcamp/wire';
import type { RowRelease } from '@/components/playable';
import { catalogBandId } from '@/domain/catalogAddress';
import { notOutYet } from '@/domain/newReleases';
import type { FanRef } from '@/domain/views';
import { TRACK_OF_HELD_ALBUM } from '@/store/queries';

import { pageCopy } from './copy';

export function pageId(value: unknown): string | null {
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? value : null;
}

export async function publisher(db: SQLiteDatabase, release: Pick<RowRelease, 'itemType' | 'itemId'>): Promise<string | null> {
  if (pageId(release.itemId) === null) return null;
  const row = await db.getFirstAsync<{ id: string }>(
    `select cast(p.band_id as text) as id from releases r join pages p on p.band_id = r.band_id
     where r.item_type = ? and r.item_id = ?`, [release.itemType, release.itemId],
  );
  return pageId(row?.id);
}

type Profile = {
  name: string | null;
  url: string | null;
  imageId: number | null;
  followed: number;
  catalogReadAt: string | null;
};

// CROSS JOIN keeps the Page's Releases first, so SQLite looks up only their documents and purchases (ADR-0031).
// On a sparse feed the Projection may have filled pages.name from the first artist credit.
// Read the Page's own name or band_info, falling back to its address if neither names it.
async function profile(db: SQLiteDatabase, bandId: string) {
  return db.getFirstAsync<Profile>(
    `select p.url, p.image_id as imageId, exists(select 1 from follows where band_id = p.band_id) as followed,
       p.catalog_read_at as catalogReadAt,
       coalesce(
         (select json_extract(d.payload, '$.bandDetails.name')
          from raw_document_observations o join raw_documents d on d.id = o.raw_document_id
          where o.endpoint = 'band_details' and o.source_key = cast(p.band_id as text)
            and json_type(d.payload, '$.bandDetails.discography') = 'array'
            and json_type(d.payload, '$.bandDetails.name') = 'text'
          order by o.id desc limit 1),
         (select json_extract(d.payload, '$.band_info.' || p.band_id || '.name')
          from releases r join stories s on s.item_type = r.item_type and s.item_id = r.item_id
          join raw_documents d on d.id = s.raw_document_id
          where r.band_id = p.band_id and json_type(d.payload, '$.band_info.' || p.band_id || '.name') = 'text'
          limit 1),
         (select json_extract(d.payload, '$.band.name')
          from releases r cross join raw_document_observations o on o.endpoint = 'release_page' and o.source_key = r.item_type || ':' || r.item_id
          join raw_documents d on d.id = o.raw_document_id
          where r.band_id = p.band_id and json_extract(d.payload, '$.band.id') = p.band_id
            and json_type(d.payload, '$.band.name') = 'text' limit 1),
         case when not exists (select 1 from releases r join stories s on s.item_type = r.item_type and s.item_id = r.item_id
           where r.band_id = p.band_id) then p.name end
       ) as name
     from pages p where p.band_id = ?`, [bandId],
  );
}

function pageUrl(address: string | null): string | null {
  if (!address) return null;
  const url = address.replace(/^http:/i, 'https:');
  const origin = originOf(url);
  return origin && origin !== 'https://bandcamp.com' && isFetchableTarget(url, '') ? origin : null;
}

type Buyer = FanRef & { key: string };

async function purchases(db: SQLiteDatabase, bandId: string) {
  const rows = await db.getAllAsync<Buyer>(
    `with bought as (
       select r.item_type || ':' || r.item_id as key, s.fan_id, s.story_date, s.id
       from releases r cross join stories s on s.item_type = r.item_type and s.item_id = r.item_id
       where r.band_id = ? and s.story_type = 'purchase'
       union all
       select 'a:' || r.item_id, s.fan_id, s.story_date, s.id
       from releases r cross join releases t on t.item_type = 't' and t.album_id = r.item_id
       cross join stories s on s.item_type = 't' and s.item_id = t.item_id
       where r.band_id = ? and r.item_type = 'a' and s.story_type = 'purchase' and s.story_date < r.release_date
     )
     select b.key, cast(f.fan_id as text) as fanId, f.username, f.name, cast(f.image_id as text) as imageId
     from bought b join fans f on f.fan_id = b.fan_id order by b.story_date desc, b.id desc`,
    [bandId, bandId],
  );
  const buyers = new Map<string, Map<string, FanRef>>();
  for (const { key, ...fan } of rows) {
    const group = buyers.get(key) ?? new Map<string, FanRef>();
    group.set(fan.fanId, fan);
    buyers.set(key, group);
  }
  return buyers;
}

type Held = Omit<RowRelease, 'pageName' | 'releaseDate'> & {
  releaseDate: string | null;
  isPreorder: number;
  tracksOut: number | null;
  numTracks: number | null;
};
export type PageRelease = Omit<Held, 'isPreorder'> & { pageName: string; buyers: FanRef[]; key: string };
export type Page = {
  bandId: string;
  name: string;
  url: string | null;
  imageId: number | null;
  followed: boolean;
  catalogReadAt: string | null;
  upcoming: PageRelease[];
  releases: PageRelease[];
};

export async function readPage(db: SQLiteDatabase, bandId: string, now: Date): Promise<Page | undefined> {
  if (pageId(bandId) === null) return undefined;
  const page = await profile(db, bandId);
  if (!page) return undefined;
  const rows = await db.getAllAsync<Held>(
    `select r.item_type as itemType, cast(r.item_id as text) as itemId, r.title, r.url as itemUrl,
       r.artist_credit as artistCredit, r.label, cast(r.art_id as text) as artId, r.release_date as releaseDate,
       r.is_preorder as isPreorder, r.num_streamable_tracks as tracksOut, r.num_tracks as numTracks
     from releases r where r.band_id = ? and not ${TRACK_OF_HELD_ALBUM}
     order by r.release_date desc, r.item_type, r.item_id`, [bandId],
  );
  let url = pageUrl(page.url);
  for (const row of rows) {
    if (url) break;
    if (catalogBandId(row.itemUrl) === null) url = pageUrl(row.itemUrl);
  }
  const name = page.name?.trim() || url?.slice('https://'.length) || pageCopy.unknown;
  const fans = await purchases(db, bandId);
  const upcoming: PageRelease[] = [];
  const releases: PageRelease[] = [];
  for (const { isPreorder, ...row } of rows) {
    const key = `${row.itemType}:${row.itemId}`;
    const list = notOutYet({ releaseDate: row.releaseDate, isPreorder: isPreorder === 1 }, now) ? upcoming : releases;
    list.push({ ...row, key, pageName: name, buyers: Array.from(fans.get(key)?.values() ?? []) });
  }
  upcoming.sort((a, b) => (a.releaseDate ?? 'z').localeCompare(b.releaseDate ?? 'z'));
  return { bandId, name, url, imageId: page.imageId, followed: page.followed === 1, catalogReadAt: page.catalogReadAt, upcoming, releases };
}
