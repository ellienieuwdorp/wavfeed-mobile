/** A confirmed release supersedes its pending announcement. Page and wishlist matches share a delivery (ADR-0031). */
import { DAY_MS } from '@/lib/time';

import { afterQuietHours } from './calendar';
import type { Selection } from './preferences';
import type { Notice, ReleaseFact } from './types';

export function individuals(
  saved: Selection, facts: readonly ReleaseFact[], names: ReadonlyMap<string, string>, now: Date,
  pending?: ReadonlySet<string>,
): Notice[] {
  const { prefs, pagesSince, watchesSince, alwaysSince } = saved;
  const baseline = Math.max(saved.baseline ?? 0, saved.individualSince ?? 0);
  const quietEnd = afterQuietHours(now);
  const notices = new Map<string, Notice>();
  for (const f of facts) {
    const out = f.preorder === false && f.releasedAt !== null;
    const when = out ? f.releasedAt : f.announcedAt;
    // A sale that began before the opt-in is history, even if a later read confirmed it.
    const began = out ? f.onSaleAt : when;
    if (when === null || began === null || began <= baseline || when > now.getTime() || when < now.getTime() - DAY_MS) continue;
    const page = prefs.pages[f.bandId];
    const byPage = f.followed && began > (pagesSince[f.bandId] ?? Infinity) && (page === 'all' || (page === 'full' && out));
    const watch = prefs.watches[f.key];
    const byWishlist = prefs.wishlist !== 'off' && out && f.wishlisted && f.key.startsWith('a:') &&
      (watch === undefined ? prefs.wishlist === 'always' && began > alwaysSince : watch && began > (watchesSince[f.key] ?? Infinity));
    if (!byPage && !byWishlist) continue;
    const name = byPage ? names.get(f.bandId) : undefined;
    const title = out ? (name ? `Out now on ${name}` : 'Out now') : (name ? `New from ${name}` : 'New release');
    const body = f.artist ? `${f.artist} · ${f.title}` : f.title;
    const id = `${out ? 'out' : 'announced'}:${f.key}`;
    if (f.replayed && !pending?.has(id)) continue;
    notices.set(id, {
      id, title, body, artId: f.artId, at: quietEnd === now ? when : quietEnd.getTime(),
      pageId: byPage ? f.bandId : undefined, wishlistMatch: byWishlist,
      target: { kind: 'player', key: f.key },
    });
  }
  return [...notices.values()].sort((a, b) => b.at - a.at);
}
