/**
 * The parser for a `following_bands` Raw Document: one page of a follow-list walk in, Page membership and profiles out (ADR-0017).
 */
import type { ParsedFollowingBands, ParsedPage } from './types';
import { noSkips } from './types';
import { asCount, asId, asRecord, readDate, readId, readText } from './wire';

export class FollowingBandsPayloadError extends Error {
  override readonly name = 'FollowingBandsPayloadError';
}

type FollowBatch =
  | { kind: 'first'; cache: Record<string, unknown> }
  | { kind: 'list'; items: readonly unknown[] };

/** Bandcamp spells the field `followeers`. Stored pages can also use `items`. */
export function followBatch(body: Record<string, unknown> | undefined): FollowBatch | undefined {
  if (body === undefined) return undefined;
  const cache = asRecord(asRecord(body.item_cache)?.following_bands);
  if (!('followeers' in body || 'items' in body)) return cache && { kind: 'first', cache };
  if (cache !== undefined || ('followeers' in body && 'items' in body)) return undefined;
  const items = 'followeers' in body ? body.followeers : body.items;
  return Array.isArray(items) ? { kind: 'list', items } : undefined;
}

/** Parses `{ fanId, page, snapshotStartedAt, followingBands }` in either of its two shapes. */
export function parseFollowingBands(payload: unknown): ParsedFollowingBands {
  const root = asRecord(payload);
  const followingBands = asRecord(root?.followingBands);
  if (root === undefined || followingBands === undefined) {
    throw new FollowingBandsPayloadError('payload is not a following_bands document: no followingBands object in it');
  }
  const batch = followBatch(followingBands);
  const page = readId(root, 'page') ?? null;
  if (batch === undefined || (batch.kind === 'first' && page !== null && page !== 1)) {
    throw new FollowingBandsPayloadError('following_bands document has no unambiguous batch for this page');
  }

  const skipped = noSkips();
  const bandIds = new Set<number>();
  const pages = new Map<number, ParsedPage>();
  function add(id: number | undefined, entry: Record<string, unknown> | undefined) {
    if (id === undefined) {
      skipped.unparsable += 1;
      return;
    }
    bandIds.add(id);
    if (!entry) return;
    const name = readText(entry, 'name') ?? readText(entry, 'band_name');
    if (!name) return;
    const image = readId(entry, 'image_id');
    const host = asRecord(entry.url_hints)?.subdomain;
    const url = typeof host === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host)
      ? `https://${host}.bandcamp.com` : null;
    pages.set(id, { bandId: id, name, imageId: image && image > 0 ? image : null, url, genreId: null });
  }
  let terminal: boolean;
  if (batch.kind === 'first') {
    for (const [key, value] of Object.entries(batch.cache)) {
      const entry = asRecord(value);
      add((entry && readId(entry, 'band_id')) ?? asId(key), entry);
    }
    terminal = bandIds.size === asCount(asRecord(followingBands.following_bands)?.item_count);
  } else {
    for (const value of batch.items) {
      const entry = asRecord(value);
      add(entry && (readId(entry, 'band_id') ?? readId(entry, 'id')), entry);
    }
    terminal = followingBands.more_available === false;
  }
  return {
    fanId: readId(root, 'fanId') ?? null,
    page,
    snapshotStartedAt: readDate(root, 'snapshotStartedAt') ?? null,
    bandIds: [...bandIds],
    pages: [...pages.values()],
    terminal,
    skipped,
  };
}
