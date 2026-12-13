/** Plan a rolling fortnight and the next Bandcamp Friday from verified Release events (ADR-0031). */
import { DAY_MS, HOUR_MS } from '@/lib/time';

import { roundupTimes } from './calendar';
import { roundupCopy } from './roundup/copy';
import type { Notice, Preferences, ReleaseFact } from './types';

function matches(facts: readonly ReleaseFact[], from: number | null, friday: string | null, at: number, checked: number | null) {
  const out = new Set<string>();
  const upcoming = new Set<string>();
  const onFriday = new Set<string>();
  if (checked === null) return { out, upcoming, onFriday };
  const day = new Date(at).toISOString().slice(0, 10);
  // Allow a late confirmation from the GMT day before the interval, without counting catalog backfill.
  const earliest = from === null ? null : new Date(from - DAY_MS).toISOString().slice(0, 10);
  for (const { key, followed, day: date, announcedAt, releasedAt, preorder } of facts) {
    if (!followed || date === null) continue;
    if (date > day) {
      if (from !== null && announcedAt !== null && announcedAt >= from && announcedAt <= checked) upcoming.add(key);
      continue;
    }
    if (preorder !== false || releasedAt === null || releasedAt > checked) continue;
    if (from !== null && earliest !== null && date >= earliest && releasedAt >= from) out.add(key);
    if (date === friday) onFriday.add(key);
  }
  for (const key of out) upcoming.delete(key);
  for (const key of onFriday) upcoming.delete(key);
  return { out, upcoming, onFriday };
}

export function planRoundups(
  prefs: Preferences, facts: readonly ReleaseFact[], now: Date, freshAt: number | null, observedAt = freshAt,
): readonly Notice[] {
  const notices: Notice[] = [];
  for (const { id, at, from, friday } of roundupTimes(prefs, now)) {
    const checked = freshAt !== null && observedAt !== null && observedAt <= now.getTime() &&
      freshAt <= observedAt && at - freshAt <= 3 * HOUR_MS ? observedAt : null;
    const { out, upcoming, onFriday } = matches(facts, from, friday, at, checked);
    const keys = [...new Set([...out, ...onFriday, ...upcoming])].sort();
    if (checked !== null && !keys.length && friday === null) continue;
    const { title, body, label } = roundupCopy({
      weekly: prefs.frequency === 'weekly', friday, at, checked,
      out: out.size, upcoming: upcoming.size, onFriday: onFriday.size,
      subset: [...onFriday].every((key) => out.has(key)),
    });
    notices.push({ id, at, title, body, artId: null, target: { kind: 'releases', keys, label } });
  }
  return notices;
}
