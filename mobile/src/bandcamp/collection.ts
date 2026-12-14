/** Keep only ownership and publisher ids. Collection responses can also contain private download links (ADR-0004). */
import { collectionKey } from '../domain/parseWishlistItems';
import { asRecord, readId, readText } from '../domain/wire';

export type CollectionPage = {
  purchases: Record<string, number>;
  next: string | null;
};

export function collectionPage(fanId: number, token: string, value: unknown): CollectionPage | null {
  const body = asRecord(value);
  if (!body || body.error || (body.fan_id !== undefined && readId(body, 'fan_id') !== fanId) || !Array.isArray(body.items) || typeof body.more_available !== 'boolean') return null;
  const next = body.more_available ? readText(body, 'last_token') : null;
  if (next === undefined || next === token) return null;
  const purchases: Record<string, number> = {};
  for (const raw of body.items) {
    const entry = asRecord(raw);
    if (!entry || readId(entry, 'fan_id') !== fanId) return null;
    // Subscriptions are not albums or tracks.
    if (entry.tralbum_type === 's') continue;
    const key = collectionKey(entry);
    const band = readId(entry, 'band_id');
    if (!key || key.itemId <= 0 || !band || band < 0) return null;
    purchases[`${key.itemType}${key.itemId}`] = band;
  }
  return { purchases, next };
}
