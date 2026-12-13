/** A confirmed album can be watched while digital availability is unresolved (ADR-0031). */
import { DAY_MS } from '@/lib/time';
import type { Preferences, ReleaseFact } from '@/notifications/types';

export function watching(prefs: Preferences, key: string): boolean {
  return prefs.wishlist !== 'off' && (prefs.watches[key] ?? prefs.wishlist === 'always');
}

type Album = Pick<ReleaseFact, 'key' | 'wishlisted' | 'preorder' | 'releasedAt' | 'day' | 'total' | 'playing'>;

export function eligibleAlbum(fact: Album, now: number, explicit = false): boolean {
  if (!fact.key.startsWith('a:') || !fact.wishlisted || fact.preorder === false || fact.releasedAt !== null) return false;
  // An explicit choice survives a missing flag. The expected GMT day is still a day to check.
  return explicit || fact.preorder === true || (fact.day !== null && Date.parse(fact.day) + DAY_MS > now)
    || (fact.total !== null && fact.playing !== null && fact.playing < fact.total);
}
