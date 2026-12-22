/** Notification evidence retains its original Raw Document observation, including on replay (ADR-0031). */
import { storedTralbum } from '../domain/releasePage';
import type { ParsedCatalogRelease, ParsedReleasePage } from '../domain/types';
import { asRecord, asTralbumType, readId, readText } from '../domain/wire';
import { DAY_MS } from '../lib/time';

export function publication(date: Date | null, seenAt: string): string | null {
  const at = date?.toISOString();
  return at && at <= seenAt ? at : null;
}

/** The response must identify the requested Release and agree on its availability (ADR-0031). */
export function pageMatches(payload: unknown, release: ParsedReleasePage): boolean {
  const tralbum = asRecord(storedTralbum(payload)) ?? {};
  const current = asRecord(tralbum.current) ?? {};
  if (tralbum.id == null && current.id == null) return false;
  return [tralbum, current].every((source) => {
    const flags = release.itemType === 'a' ? [source.is_preorder, source.album_is_preorder] : [source.is_preorder];
    return (source.id == null || readId(source, 'id') === release.itemId)
      && (release.itemType !== 'a' || source.album_id == null || readId(source, 'album_id') === release.itemId)
      && ['item_type', 'type'].every((key) => source[key] == null || asTralbumType(readText(source, key)) === release.itemType)
      && flags.every((flag) => flag == null || flag === release.isPreorder);
  });
}

/** A catalog may supply a second album flag or repeat an album. Neither answer wins a disagreement. */
export function conflictingCatalogAlbums(payload: unknown): ReadonlySet<number> {
  const items = asRecord(asRecord(payload)?.bandDetails)?.discography;
  const conflicts = new Set<number>();
  const flags = new Map<number, boolean>();
  if (!Array.isArray(items)) return conflicts;
  for (const raw of items) {
    const item = asRecord(raw);
    if (!item || asTralbumType(readText(item, 'item_type')) !== 'a') continue;
    const id = readId(item, 'item_id') ?? readId(item, 'id');
    if (id === undefined) continue;
    for (const flag of [item.is_preorder, item.album_is_preorder]) {
      if (typeof flag !== 'boolean') continue;
      if (flags.has(id) && flags.get(id) !== flag) conflicts.add(id);
      flags.set(id, flag);
    }
  }
  return conflicts;
}

/** When a source announced a Release, and the earliest it can have gone on sale. */
export type Discovery = { readonly announced: string | null; readonly onSale: string | null };

export function published(at: string | null): Discovery {
  return { announced: at, onSale: at };
}

/** A direct sale is confirmed on its GMT release day or the day after. Anything later is catalog history. */
export function onReleaseDays(releaseDate: Date | null, at: string): boolean {
  const late = releaseDate ? Date.parse(at.slice(0, 10)) - Date.parse(releaseDate.toISOString().slice(0, 10)) : NaN;
  return late === 0 || late === DAY_MS;
}

/**
 * Only a subsequent complete read of the same Page can supply a catalog discovery. The sale began after the
 * last read without the Release and no earlier than its release day. A day already past announces nothing.
 */
export function catalogDiscovery(release: ParsedCatalogRelease, previous: string | null, seenAt: string): Discovery {
  const day = release.releaseDate?.toISOString().slice(0, 10);
  if (!previous || previous >= seenAt || !day) return published(null);
  const ahead = day >= seenAt.slice(0, 10);
  if (!ahead && !onReleaseDays(release.releaseDate, seenAt)) return published(null);
  const midnight = `${day}T00:00:00.000Z`;
  return { announced: ahead ? seenAt : null, onSale: previous > midnight ? previous : midnight };
}

type Row = 'excluded' | 'incoming';

/** Enrichment and repeat reads cannot announce or date an existing catalog entry. SQLite sees the pre-update row. */
function unlessListed(row: Row, column: 'announced_at' | 'on_sale_at'): string {
  return `(case when releases.first_catalog_observation_id is null then ${row}.${column} end)`;
}

export function announcementSet(row: Row): string {
  const takes = `${unlessListed(row, 'announced_at')} is not null and (releases.announced_at is null or ${row}.announced_at < releases.announced_at)`;
  return `announced_at = case when ${takes} then ${row}.announced_at else releases.announced_at end,
    announced_observation_id = case when ${takes} then ${row}.announced_observation_id else releases.announced_observation_id end`;
}

/**
 * A later explicit false confirms a held pre-order, even before its advertised day. A Release that went
 * straight on sale needs a known start of sale and a first explicit confirmation, each on its release day or the
 * next. `released_at` is the confirming read. `on_sale_at` keeps the start of sale, which can precede an opt-in.
 * Silent reads never freshen a flag. Conflicting reads at the same instant leave availability unknown.
 */
export function evidenceSet(row: Row): string {
  const at = `${row}.preorder_observed_at`;
  const preorder = `${row}.observed_preorder`;
  const newer = `${at} > coalesce(releases.preorder_observed_at, '')`;
  const conflict = `(${at} = releases.preorder_observed_at and ${preorder} is not releases.observed_preorder)`;
  // A Page can date publication earlier than the feed Story. A catalog's lower bound
  // cannot override a known publication, or turn the start of a pre-order into its end.
  const onSale = `(case when releases.on_sale_at is null then ${unlessListed(row, 'on_sale_at')}
    when ${row}.announced_at = ${row}.on_sale_at and ${row}.on_sale_at < releases.on_sale_at
      and (releases.preorder_observed_at is null or releases.on_sale_at < releases.released_at)
    then ${row}.on_sale_at else releases.on_sale_at end)`;
  const within = (time: string) => `date(${time}) between date(${row}.release_date) and date(${row}.release_date, '+1 day')`;
  const retract = `(${conflict} or (${newer} and ${preorder} = 1))`;
  const ended = `(${newer} and ${preorder} = 0 and releases.observed_preorder = 1)`;
  const direct = `(${newer} and ${preorder} = 0 and releases.preorder_observed_at is null
    and ${within(onSale)} and ${within(at)})`;
  return `
    observed_preorder = case when ${conflict} then null when ${newer} then ${preorder} else releases.observed_preorder end,
    preorder_observed_at = case when ${newer} then ${at} else releases.preorder_observed_at end,
    preorder_observation_id = case when ${newer} then ${row}.preorder_observation_id else releases.preorder_observation_id end,
    released_at = case when ${retract} then null when ${ended} or ${direct} then ${at} else releases.released_at end,
    on_sale_at = case when ${ended} then ${at} else ${onSale} end,
    released_observation_id = case when ${retract} then null when ${ended} or ${direct} then ${row}.preorder_observation_id
      else releases.released_observation_id end`;
}
