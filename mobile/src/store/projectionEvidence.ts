/** Notification evidence retains its original Raw Document observation, including on replay (ADR-0031). */
import { storedTralbum } from '../domain/releasePage';
import type { ParsedCatalogRelease, ParsedReleasePage } from '../domain/types';
import { asRecord, asTralbumType, readId, readText } from '../domain/wire';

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

/** Only a subsequent complete read of the same Page can supply a catalog discovery. */
export function catalogDiscovery(release: ParsedCatalogRelease, previous: string | null, seenAt: string): string | null {
  if (!previous || previous >= seenAt || !release.releaseDate) return null;
  return release.releaseDate.toISOString().slice(0, 10) >= seenAt.slice(0, 10) ? seenAt : null;
}

type Row = 'excluded' | 'incoming';

/** Enrichment and repeat reads cannot announce an existing catalog entry. SQLite sees the pre-update row. */
function announcement(row: Row): string {
  return `(case when releases.first_catalog_observation_id is null then ${row}.announced_at end)`;
}

export function announcementSet(row: Row): string {
  const takes = `${announcement(row)} is not null and (releases.announced_at is null or ${row}.announced_at < releases.announced_at)`;
  return `announced_at = case when ${takes} then ${row}.announced_at else releases.announced_at end,
    announced_observation_id = case when ${takes} then ${row}.announced_observation_id else releases.announced_observation_id end`;
}

/**
 * A later explicit false confirms a held pre-order, even before its advertised day. A Release that went
 * straight on sale needs a publication on its release day and explicit confirmation. Silent reads never
 * freshen a flag. Conflicting reads at the same instant leave availability unknown.
 */
export function evidenceSet(row: Row): string {
  const at = `${row}.preorder_observed_at`;
  const preorder = `${row}.observed_preorder`;
  const newer = `${at} > coalesce(releases.preorder_observed_at, '')`;
  const conflict = `(${at} = releases.preorder_observed_at and ${preorder} is not releases.observed_preorder)`;
  const announced = `coalesce(releases.announced_at, ${announcement(row)})`;
  const retract = `(${conflict} or (${newer} and ${preorder} = 1))`;
  const ended = `(${newer} and ${preorder} = 0 and releases.observed_preorder = 1)`;
  const direct = `(${newer} and ${preorder} = 0 and releases.preorder_observed_at is null
    and date(${announced}) = date(${row}.release_date) and date(${announced}) = date(${at}))`;
  return `
    observed_preorder = case when ${conflict} then null when ${newer} then ${preorder} else releases.observed_preorder end,
    preorder_observed_at = case when ${newer} then ${at} else releases.preorder_observed_at end,
    preorder_observation_id = case when ${newer} then ${row}.preorder_observation_id else releases.preorder_observation_id end,
    released_at = case when ${retract} then null when ${ended} then ${at} when ${direct} then ${announced} else releases.released_at end,
    released_observation_id = case when ${retract} then null when ${ended} or ${direct} then ${row}.preorder_observation_id
      else releases.released_observation_id end`;
}
