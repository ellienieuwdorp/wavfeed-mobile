/** A confirmed release supersedes its pending announcement. Page and wishlist matches share a delivery (ADR-0031). */
import { DAY_MS } from '@/lib/time';

import { afterQuietHours } from './calendar';
import type { Selection } from './preferences';
import type { Notice, ReleaseFact } from './types';

export function individuals(
  saved: Selection, facts: readonly ReleaseFact[], names: ReadonlyMap<string, string>, now: Date,
): Notice[] {
  const { prefs, pagesSince, watchesSince, alwaysSince } = saved;
  const quietEnd = afterQuietHours(now);
  const notices = new Map<string, Notice>();
  for (const f of facts) {
    const out = f.preorder === false && f.releasedAt !== null;
    const when = out ? f.releasedAt : f.announcedAt;
    if (when === null || when <= (saved.baseline ?? 0) || when > now.getTime() || when < now.getTime() - DAY_MS) continue;
    const page = prefs.pages[f.bandId];
    const byPage = f.followed && when > (pagesSince[f.bandId] ?? Infinity) && (page === 'all' || (page === 'full' && out));
    const watch = prefs.watches[f.key];
    const byWishlist = prefs.wishlist !== 'off' && out && f.wishlisted && f.key.startsWith('a:') &&
      (watch === undefined ? prefs.wishlist === 'always' && when > alwaysSince : watch && when > (watchesSince[f.key] ?? Infinity));
    if (!byPage && !byWishlist) continue;
    const name = byPage ? names.get(f.bandId) : undefined;
    const title = out ? (name ? `Out now on ${name}` : 'Out now') : (name ? `New from ${name}` : 'New release');
    const body = f.artist ? `${f.artist} · ${f.title}` : f.title;
    const id = `${out ? 'out' : 'announced'}:${f.key}`;
    notices.set(id, {
      id, title, body, artId: f.artId, at: quietEnd === now ? when : quietEnd.getTime(),
      pageId: byPage ? f.bandId : undefined, wishlistMatch: byWishlist,
      target: { kind: 'player', key: f.key },
    });
  }
  return [...notices.values()].sort((a, b) => b.at - a.at);
}
