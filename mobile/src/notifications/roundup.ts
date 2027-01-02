/** Plan a digest for the current interval's verified Release events and the next Bandcamp Friday (ADR-0031). */
import { DAY_MS, HOUR_MS } from '@/lib/time';

import { roundupTimes } from './calendar';
import type { Ledger } from './ledger';
import { roundupCopy } from './roundup/copy';
import type { Notice, Preferences, ReleaseFact } from './types';

function matches(
  facts: readonly ReleaseFact[], since: number, fridaySince: number, from: number | null,
  friday: string | null, at: number, checked: number | null, pending?: ReadonlySet<string>,
) {
  const out = new Set<string>();
  const upcoming = new Set<string>();
  const onFriday = new Set<string>();
  if (checked === null) return { out, upcoming, onFriday };
  const day = new Date(at).toISOString().slice(0, 10);
  // Allow a late confirmation from the GMT day before the interval, without counting catalog backfill.
  const earliest = from === null ? null : new Date(from - DAY_MS).toISOString().slice(0, 10);
  for (const { key, followed, day: date, announcedAt, releasedAt, onSaleAt, preorder, replayed } of facts) {
    if (!followed || date === null || (replayed && !pending?.has(key))) continue;
    if (date > day) {
      if (releasedAt === null && from !== null && announcedAt !== null && announcedAt >= from && announcedAt <= checked) {
        upcoming.add(key);
      }
      continue;
    }
    if (preorder !== false || releasedAt === null || releasedAt > checked || onSaleAt === null) continue;
    // Confirmation selects the interval. The sale itself must also postdate opt-in.
    if (from !== null && earliest !== null && date >= earliest && releasedAt >= from && onSaleAt >= since) out.add(key);
    if (date === friday && releasedAt >= fridaySince && onSaleAt >= fridaySince) onFriday.add(key);
  }
  for (const key of out) upcoming.delete(key);
  for (const key of onFriday) upcoming.delete(key);
  return { out, upcoming, onFriday };
}

export function planRoundups(
  prefs: Preferences, facts: readonly ReleaseFact[], now: Date, oldest: number | null, newest = oldest,
  { baseline = 0, ledger, hours24 }: { baseline?: number; ledger?: Ledger; hours24?: boolean } = {},
): readonly Notice[] {
  const notices: Notice[] = [];
  // Recovery limits the music included in a Friday reminder without moving its scheduled time.
  const fridaySince = Math.max(prefs.fridaySince ?? prefs.since, baseline);
  const since = Math.max(prefs.since, baseline);
  const latest = newest !== null && newest <= now.getTime() && (oldest === null || oldest <= newest) ? newest : null;
  for (const { id, at, from, friday } of roundupTimes(prefs, now)) {
    // Future intervals keep only the event reminder. Friday counts start on the named GMT day.
    const checked = from !== null && from > now.getTime() ? null : latest;
    if (friday === null && (checked === null || from === null || checked < from)) continue;
    const event = friday && checked !== null && checked >= Date.parse(friday) ? friday : null;
    const complete = checked !== null && oldest !== null && oldest >= at - 3 * HOUR_MS;
    const pending = checked === null ? null : ledger?.entries.find((entry) => entry.notice.id === id)?.notice.target;
    const start = from === null ? null : Math.max(from, since);
    const { out, upcoming, onFriday } = matches(facts, since, fridaySince, start, event, at, checked,
      pending?.kind === 'releases' ? new Set(pending.keys) : undefined);
    const keys = [...new Set([...out, ...onFriday, ...upcoming])].sort();
    if (!keys.length && friday === null) continue;
    const { title, body, label } = roundupCopy({
      weekly: prefs.frequency === 'weekly', friday, at, checked, complete,
      out: out.size, upcoming: upcoming.size, onFriday: onFriday.size,
      subset: [...onFriday].every((key) => out.has(key)), hours24,
    });
    notices.push({ id, at, title, body, artId: null, target: { kind: 'releases', keys, label } });
  }
  return notices;
}
