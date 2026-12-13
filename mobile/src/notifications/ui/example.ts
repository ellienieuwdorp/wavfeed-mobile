/** A preview uses one verified example or a named Release from the Demo, never a simulated membership (ADR-0031). */
import { DAY_MS } from '@/lib/time';

import { roundupTimes } from '../calendar';
import { roundupCopy } from '../roundup/copy';
import type { Preferences, ReleaseFact } from '../types';
import { occurrence, words } from './copy';

export type Example = 'wishlist' | 'roundup' | 'friday';

const samples = {
  wishlist: { artist: 'Sylvie', title: 'New Season', artId: '3723565042' },
  roundup: { artist: 'Lusine', title: 'Melting Days', artId: '3098374836' },
};

export function preview(kind: Example, p: Preferences, now: Date, facts: readonly ReleaseFact[], previous?: string) {
  if (kind === 'friday') {
    const [event] = roundupTimes({ ...p, frequency: 'off', friday: true, fridaySince: now.getTime() }, now);
    if (!event) return { title: words.friday, body: words.fridayDetail, artId: null, key: null, caption: words.example, delivery: null };
    const { title, body } = roundupCopy({ ...event, weekly: false, checked: null, out: 0, upcoming: 0, onFriday: 0, subset: false });
    return { title, body, artId: null, key: null, caption: words.preview, delivery: occurrence(new Date(event.at)) };
  }

  const wishlist = kind === 'wishlist';
  const today = now.toISOString().slice(0, 10);
  const from = now.getTime() - (p.frequency === 'daily' ? 1 : 7) * DAY_MS;
  const earliest = new Date(from).toISOString().slice(0, 10);
  let picked: ReleaseFact | undefined;
  for (const f of facts) {
    if (!f.artist.trim() || !f.title.trim() || !f.day) continue;
    if (wishlist) {
      if (!f.wishlisted || !f.key.startsWith('a:') || f.preorder !== true || f.day <= today ||
        !f.playing || !f.total || f.playing >= f.total) continue;
    } else if (!f.followed || f.day < earliest || f.day > today || f.preorder !== false ||
      f.releasedAt === null || f.releasedAt < from || f.releasedAt > now.getTime()) continue;
    if (!picked || (!picked.artId && f.artId) || (f.key === previous && (!picked.artId || f.artId))) picked = f;
  }
  const { artist, title, artId } = picked ?? samples[kind];
  const next = wishlist ? null : roundupTimes({ ...p, friday: false }, now)[0];
  return {
    title: wishlist ? words.out : p.frequency === 'daily' ? words.day : words.week,
    body: `${artist} · ${title}`, artId, key: picked?.key ?? null,
    caption: picked ? words.preview : words.example,
    delivery: next ? occurrence(new Date(next.at)) : null,
  };
}
