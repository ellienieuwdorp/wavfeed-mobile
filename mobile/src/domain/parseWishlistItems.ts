/**
 * The parser for a `wishlist_items` Raw Document: one page of the Fan's own wishlist, stamped with the walk's start (ADR-0016).
 */
import { DEFAULT_BANDCAMP_BASE_URL, isFetchableTarget } from '../bandcamp/wire';
import { catalogAddress } from './catalogAddress';
import type { ItemType, ParsedPage, ParsedWishlistItem, ParsedWishlistItems, ParsedWishlistRelease } from './types';
import { noSkips } from './types';
import { asRecord, asTralbumType, readDate, readId, readText } from './wire';

export class WishlistItemsPayloadError extends Error {
  override readonly name = 'WishlistItemsPayloadError';
}

/** The record (`tralbum_*`) is what a heart is drawn for; the collection entry (`item_*`) is the fallback. */
export function collectionKey(entry: Record<string, unknown>): { readonly itemType: ItemType; readonly itemId: number } | undefined {
  const tralbumType = asTralbumType(readText(entry, 'tralbum_type'));
  const tralbumId = readId(entry, 'tralbum_id');
  if (tralbumType !== undefined && tralbumId !== undefined) return { itemType: tralbumType, itemId: tralbumId };
  const itemType = asTralbumType(readText(entry, 'item_type'));
  const itemId = readId(entry, 'item_id');
  return itemType !== undefined && itemId !== undefined ? { itemType, itemId } : undefined;
}

/** Membership needs only a key. The extra fields let the phone ask for a wishlist-only Release's page (ADR-0031). */
function readRelease(entry: Record<string, unknown>, item: ParsedWishlistItem, pages: Map<number, ParsedPage>): ParsedWishlistRelease | null {
  const { itemType, itemId, bandId } = item;
  const albumTitle = readText(entry, 'album_title') ?? null;
  const title = readText(entry, 'tralbum_title') ?? (itemType === 'a' ? albumTitle : null) ?? readText(entry, 'item_title');
  if (bandId === null || !title) return null;
  const artistCredit = readText(entry, 'artist') ?? readText(entry, 'item_artist') ?? readText(entry, 'band_name') ?? null;
  const name = readText(entry, 'band_name') ?? artistCredit;
  const bandUrl = readText(entry, 'band_url')?.replace(/^http:/, 'https:');
  const pageUrl = bandUrl && isFetchableTarget(bandUrl, DEFAULT_BANDCAMP_BASE_URL) ? bandUrl : null;
  if (name) pages.set(bandId, { bandId, name, url: pageUrl, imageId: null, genreId: null });
  const stated = (readText(entry, 'tralbum_url') ?? readText(entry, 'item_url'))?.replace(/^http:/, 'https:');
  const url = stated && isFetchableTarget(stated, DEFAULT_BANDCAMP_BASE_URL)
    ? stated : catalogAddress(pageUrl ?? DEFAULT_BANDCAMP_BASE_URL, { itemType, itemId, bandId });
  if (!url) return null;
  return {
    itemType, itemId, bandId, title, url, artistCredit, albumTitle,
    albumId: readId(entry, 'album_id') ?? null,
    artId: readId(entry, 'item_art_id') ?? readId(entry, 'art_id') ?? readId(asRecord(entry.item_art) ?? {}, 'art_id') ?? null,
    isPreorder: typeof entry.is_preorder === 'boolean' ? entry.is_preorder : null,
  };
}

/**
 * Parses `{ url, snapshot_started_at, request, response }`. Only
 * `more_available: false` makes a page terminal; an empty page is not an end.
 */
export function parseWishlistItems(payload: unknown): ParsedWishlistItems {
  const root = asRecord(payload);
  const response = asRecord(root?.response);
  if (root === undefined || response === undefined) {
    throw new WishlistItemsPayloadError('payload is not a wishlist_items document: no response object in it');
  }
  const snapshotStartedAt = readDate(root, 'snapshot_started_at');
  if (snapshotStartedAt === undefined) {
    throw new WishlistItemsPayloadError('wishlist_items document carries no readable snapshot_started_at');
  }
  const entries = response.items;
  if (!Array.isArray(entries)) {
    throw new WishlistItemsPayloadError('wishlist_items response carries no items array');
  }

  const skipped = noSkips();
  const items: ParsedWishlistItem[] = [];
  const pages = new Map<number, ParsedPage>();
  const releases = new Map<string, ParsedWishlistRelease>();
  const seen = new Set<string>();
  for (const raw of entries) {
    const entry = asRecord(raw);
    const key = entry === undefined ? undefined : collectionKey(entry);
    if (entry === undefined || key === undefined) {
      skipped.unparsable += 1;
      continue;
    }
    const dedupeKey = `${key.itemType}:${key.itemId}`;
    const item = {
      itemType: key.itemType,
      itemId: key.itemId,
      bandId: readId(entry, 'band_id') ?? null,
      addedAt: readDate(entry, 'added') ?? null,
    };
    const release = readRelease(entry, item, pages);
    if (release) releases.set(dedupeKey, release);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    items.push(item);
  }

  return { snapshotStartedAt, items, pages: [...pages.values()], releases: [...releases.values()], terminal: response.more_available === false, skipped };
}
