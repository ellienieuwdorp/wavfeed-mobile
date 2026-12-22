/**
 * The store's numbered migrations and the runner that applies each once, recorded in `schema_migrations` (ADR-0004). Kept apart from `openStore` so a Node check can build the same store over `node:sqlite`. Migrations ship
 * over the air with the JavaScript, and expo-updates can roll a phone back to an older bundle that runs on the newer
 * schema, so every migration is additive only: new tables and new columns with defaults, never a rename, a drop or a
 * changed meaning. A store newer than the code is reported and opened as it is (review finding ARCH-13).
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { reportCode } from '../tally/errors';

type Migration = { readonly version: number; readonly sql: string };

const OBSERVATION_SOURCE = `select id, endpoint,
  case endpoint
    when 'band_details' then cast(json_extract(payload, '$.bandId') as text)
    when 'release_page' then json_extract(payload, '$.itemType') || ':' || cast(json_extract(payload, '$.itemId') as text)
  end as source_key, fetched_at from raw_documents`;

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    sql: `
      create table raw_documents (
        id integer primary key,
        endpoint text not null,
        payload text not null,
        fetched_at text not null,
        content_hash text not null,
        unique (endpoint, content_hash)
      );
      create index raw_documents_release_key
        on raw_documents (json_extract(payload, '$.itemType'), json_extract(payload, '$.itemId'))
        where endpoint = 'release_page';

      create table fans (
        fan_id integer primary key,
        username text not null,
        name text,
        location text,
        image_id integer,
        first_seen_at text not null,
        last_seen_at text not null
      );

      create table pages (
        band_id integer primary key,
        name text not null,
        url text,
        image_id integer,
        genre_id integer,
        first_seen_at text not null,
        last_seen_at text not null
      );

      create table releases (
        item_type text not null,
        item_id integer not null,
        band_id integer not null,
        title text not null,
        url text not null,
        album_id integer,
        album_title text,
        art_id integer,
        release_date text,
        label text,
        label_id integer,
        price real,
        currency text,
        featured_track_id integer,
        featured_track_title text,
        featured_track_duration real,
        num_streamable_tracks integer,
        also_collected_count integer,
        is_preorder integer not null default 0,
        tags text not null default '[]',
        first_seen_at text not null,
        last_seen_at text not null,
        primary key (item_type, item_id)
      );
      create index releases_band_id on releases (band_id);
      create index releases_release_date on releases (release_date);

      create table stories (
        id integer primary key,
        story_type text not null,
        fan_id integer,
        fan_key integer not null,
        item_type text not null,
        item_id integer not null,
        story_date text not null,
        raw_document_id integer not null,
        review_text text,
        unique (story_type, fan_key, item_type, item_id)
      );
      create index stories_item on stories (item_type, item_id);
      create index stories_story_date on stories (story_date);

      create table follows (
        band_id integer primary key,
        first_seen_at text not null,
        last_seen_at text not null
      );

      create table wishlist_items (
        item_type text not null,
        item_id integer not null,
        band_id integer,
        added_at text,
        last_seen_snapshot_at text not null,
        primary key (item_type, item_id)
      );

      create table band_sweeps (
        band_id integer primary key,
        last_swept_at text,
        tier text not null default 'cold',
        failures integer not null default 0
      );

      create table projection_progress (
        endpoint text primary key,
        last_raw_id integer not null
      );

      create table kv (
        key text primary key,
        value text not null
      );
    `,
  },
  {
    version: 2,
    sql: `
      create table release_page_attempts (
        item_type text not null,
        item_id integer not null,
        attempted_at text not null,
        outcome text not null,
        failures integer not null default 0,
        primary key (item_type, item_id)
      );
    `,
  },
  {
    // Feed pokes stored before the extract held the page's HTML and its crumbs; nothing folds them, so they go, and
    // secure_delete zeroes the freed pages (ADR-0003, ADR-0004 amendment 2026-09-29).
    version: 3,
    sql: `
      pragma secure_delete = on;
      delete from raw_documents where endpoint = 'fan_feed_page' and json_extract(payload, '$.html') is not null;
      pragma secure_delete = off;
    `,
  },
  {
    // The Tally outbox: built, scrubbed Tallies and Error Reports waiting to be sent after the Fan's yes, device state
    // a rebuild leaves alone and "Remove everything gathered" takes with the file (ADR-0021).
    version: 4,
    sql: `
      create table tally_outbox (
        seq integer primary key,
        kind text not null check (kind in ('tally', 'error')),
        body text not null,
        created_at integer not null,
        batch text
      );
      create index tally_outbox_batch on tally_outbox (batch);
    `,
  },
  {
    // Where each release date came from and when it was read, and how many Tracks a release page names. The rows held already fill in when PROJECTION_VERSION 3 replays the Raw Documents.
    version: 5,
    sql: `
      alter table releases add column release_date_source text;
      alter table releases add column release_date_read_at text;
      alter table releases add column num_tracks integer;
    `,
  },
  {
    // Drops, and on each Upcoming Release the newest count of Tracks that play the feed and a release page stated and
    // when, which date a Drop and make its page due. A Drop's `day` is a GMT day;
    // `after_read_at` and `read_at` are the reads that showed fewer and more, `track_at` the Track page moment that
    // dated it, `track_ids` the Tracks it let out in track order. PROJECTION_VERSION 4 replays them in (ADR-0004).
    version: 6,
    sql: `
      create table drops (
        item_type text not null,
        item_id integer not null,
        day text not null,
        num_streamable_tracks integer not null,
        num_tracks integer,
        track_ids text not null default '[]',
        read_at text not null,
        after_read_at text,
        track_at text,
        dated_by text not null,
        primary key (item_type, item_id, day)
      );
      create index drops_day on drops (day);
      alter table releases add column feed_tracks_out integer;
      alter table releases add column feed_tracks_read_at text;
      alter table releases add column page_tracks_out integer;
      alter table releases add column page_tracks_read_at text;
    `,
  },
  {
    // Release pages are asked for as a desktop browser from here on. Each booking held already
    // is the phone's, so `asked_as_phone` marks it, the next booking clears it, and a page so marked is due once more
    // (enrichment.ts).
    version: 7,
    sql: `
      alter table release_page_attempts add column asked_as_phone integer not null default 0;
      update release_page_attempts set asked_as_phone = 1;
    `,
  },
  {
    // The documents whose fold threw, each rolled back and passed so the ones after it still fold; derived, so a
    // rebuild empties it and retries each (review finding ARCH-M1, projection.ts).
    version: 8,
    sql: `
      create table projection_failures (
        raw_document_id integer primary key,
        endpoint text not null,
        error text not null
      );
    `,
  },
  {
    // The Tracks of an album, which reach it and count on it before its release day.
    version: 9,
    sql: `
      create index releases_album_id on releases (item_type, album_id, item_id);
    `,
  },
  {
    // Immutable bodies are observed in their own order, including a catalog's return to an old body. The trigger
    // also admits new bodies written by a rolled-back bundle; legacy cursors keep physical raw ids.
    version: 10,
    sql: `
      create table raw_document_observations (
        id integer primary key autoincrement,
        raw_document_id integer not null references raw_documents(id) on delete cascade,
        endpoint text not null,
        source_key text,
        fetched_at text not null
      );
      create index raw_document_observations_source on raw_document_observations (endpoint, source_key, id desc);
      create index raw_document_observations_body on raw_document_observations (raw_document_id, id);
      insert into raw_document_observations (id, raw_document_id, endpoint, source_key, fetched_at)
        select id, id, endpoint, source_key, fetched_at from (${OBSERVATION_SOURCE}) order by id;
      create trigger raw_document_observed after insert on raw_documents begin
        insert into raw_document_observations (raw_document_id, endpoint, source_key, fetched_at)
          ${OBSERVATION_SOURCE} where id = new.id;
      end;
      create table projection_observation_progress (
        endpoint text primary key,
        last_observation_id integer not null
      );
      insert into projection_observation_progress (endpoint, last_observation_id)
        select endpoint, last_raw_id from projection_progress;
      create table projection_snapshots (
        endpoint text not null,
        snapshot_started_at text not null,
        next_page integer not null default 1,
        next_token text,
        seen_tokens text not null default '[]',
        invalid integer not null default 0,
        complete integer not null default 0,
        primary key (endpoint, snapshot_started_at)
      );
    `,
  },
  {
    // Who a Release is by, apart from the Page that holds it: the feed entry's `band_name`, else a release page's
    // `tralbum.artist`. PROJECTION_VERSION 8 replays the held Raw Documents to fill it.
    version: 11,
    sql: `
      alter table releases add column artist_credit text;
    `,
  },
  {
    // When the release page an artist credit came from was read; null for a feed entry's credit, which no page replaces.
    // PROJECTION_VERSION 9 replays the held Raw Documents to fill it.
    version: 12,
    sql: `
      alter table releases add column artist_credit_page_read_at text;
    `,
  },
  {
    // Projection 11 reconstructs explicit pre-order reads and event times from the original observations (ADR-0031).
    version: 13,
    sql: `
      alter table pages add column catalog_read_at text;
      alter table releases add column observed_preorder integer;
      alter table releases add column preorder_observed_at text;
      alter table releases add column announced_at text;
      alter table releases add column released_at text;
      alter table releases add column preorder_observation_id integer;
      alter table releases add column announced_observation_id integer;
      alter table releases add column released_observation_id integer;
      create index releases_announced on releases (announced_at) where announced_at is not null;
      create index releases_released on releases (released_at) where released_at is not null;
    `,
  },
  {
    // The publishing Page can first list a Release the Fan already holds through a purchase or wishlist (ADR-0031).
    version: 14,
    sql: 'alter table releases add column first_catalog_observation_id integer;',
  },
  {
    // The earliest a confirmed Release can have gone on sale, apart from the read that confirmed it.
    // Projection 14 replays the held Raw Documents to fill it (ADR-0031).
    version: 15,
    sql: 'alter table releases add column on_sale_at text;',
  },
];

export async function migrate(db: SQLiteDatabase): Promise<number> {
  await db.execAsync(
    'create table if not exists schema_migrations (version integer primary key, applied_at text not null)',
  );
  const row = await db.getFirstAsync<{ version: number | null }>('select max(version) as version from schema_migrations');
  const current = row?.version ?? 0;
  const latest = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;
  if (current > latest) reportCode('schema_newer', new Error(`store schema ${current} is newer than the code's ${latest}`));
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    await db.withTransactionAsync(async () => {
      await db.execAsync(migration.sql);
      await db.runAsync('insert into schema_migrations (version, applied_at) values (?, ?)', [
        migration.version,
        new Date().toISOString(),
      ]);
    });
  }
  return latest;
}
