/**
 * A Page's discography names each Release by its ids and gives no link (ADR-0030). Until a source states one, such a
 * Release is addressed by its Page's music list with those ids in the fragment: a link that opens, and all the session
 * needs to ask Bandcamp for the real one.
 */
import { isFetchableTarget } from '../bandcamp/wire';
import type { ReleaseKey } from './endpoints';
import { asRecord, readId, readText } from './wire';
import type { ItemType } from './types';

const MARK = '/music#';

export function catalogAddress(pageUrl: string, release: { readonly itemType: ItemType; readonly itemId: number; readonly bandId: number }): string | null {
  try {
    return `${new URL(pageUrl.replace(/^http:/, 'https:')).origin}${MARK}${release.itemType}-${release.itemId}-${release.bandId}`;
  } catch {
    return null;
  }
}

/** The Page id such an address carries; null for a Release's own address. */
export function catalogBandId(url: string): number | null {
  const band = /\/music#[at]-\d+-(\d+)$/.exec(url)?.[1];
  return band === undefined ? null : Number(band);
}

/** SQL for the address `held` keeps when `stated` arrives: only a catalog address gives way. */
export function keepAddress(held: string, stated: string): string {
  return `case when instr(${held}, '${MARK}') > 0 then coalesce(${stated}, ${held}) else ${held} end`;
}

/** Only Bandcamp's own answer for the requested item can replace its local address (ADR-0030). */
export function catalogLink(payload: unknown): (ReleaseKey & { url: string }) | null {
  const root = asRecord(payload);
  const details = asRecord(root?.details);
  if (!root || !details) return null;
  const itemType = root.itemType;
  const itemId = readId(root, 'itemId');
  if (itemId === undefined || (itemType !== 'a' && itemType !== 't')) return null;
  if (details.id !== undefined && readId(details, 'id') !== itemId) return null;
  const url = readText(details, 'bandcamp_url')?.replace(/^http:/, 'https:');
  if (!url || !/^https:\/\/[^/\s]+\/(album|track)\/[^\s]+$/i.test(url)) return null;
  if (!isFetchableTarget(url, 'https://bandcamp.com')) return null;
  return { itemType, itemId, url };
}
