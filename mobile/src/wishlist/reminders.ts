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

export type ReminderAlbums = {
  owner: number | null;
  checkedAt: number;
  facts: ReadonlyMap<string, Album & { title: string }>;
};

/** Keep the menu context stable when a fold only adds unrelated music. An undated pre-order
 * and an explicit watch can remain eligible after a GMT day changes. */
export function reminderAlbums(previous: ReminderAlbums, owner: number, checkedAt: number, rows: readonly ReleaseFact[]): ReminderAlbums {
  const facts = new Map<string, ReleaseFact>();
  let changed = owner !== previous.owner || Math.floor(checkedAt / DAY_MS) !== Math.floor(previous.checkedAt / DAY_MS);
  for (const row of rows) {
    if (!eligibleAlbum(row, checkedAt, true)) continue;
    facts.set(row.key, row);
    const old = previous.facts.get(row.key);
    if (!old || old.title !== row.title || old.day !== row.day || old.preorder !== row.preorder ||
      old.total !== row.total || old.playing !== row.playing) changed = true;
  }
  return changed || facts.size !== previous.facts.size ? { owner, checkedAt, facts } : previous;
}
