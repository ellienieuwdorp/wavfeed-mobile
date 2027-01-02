/** Save the opaque OS identifier and destination before submission. A retry replaces the same request (ADR-0031). */
import { DAY_MS } from '@/lib/time';

import type { Notice, Preferences } from './types';

type Entry = { token: string; notice: Notice; submitted: boolean; opened?: boolean };
export type Ledger = {
  owner: number;
  entries: Entry[];
  /** Routing is gone even when the OS still owes us a successful cancellation. */
  cleanup?: 'all' | string[];
};
export type Delivery = {
  pending(): Promise<readonly string[]>;
  cancel(id: string): Promise<void>;
  schedule(id: string, notice: Notice): Promise<void>;
};

export function consume(ledger: Ledger, token: string, now: number) {
  const entry = ledger.entries.find((e) => e.token === token);
  if (!entry || entry.opened || entry.notice.at > now || entry.notice.at < now - 7 * DAY_MS) return null;
  entry.opened = true;
  return entry.notice.target;
}

/** The last Bandcamp Friday the system accepted and whose time has come. */
export function sentFriday(ledger: Ledger, now: number) {
  const sent = ledger.entries.filter((e) => e.submitted && e.notice.at <= now && e.notice.id.startsWith('friday:'));
  const last = sent.sort((a, b) => b.notice.at - a.notice.at)[0]?.notice;
  return last ? { day: last.id.slice('friday:'.length), at: last.at } : null;
}

export function stillWanted(n: Notice, prefs: Preferences) {
  if (n.target.kind === 'releases') {
    // Revoke placeholders from older builds even when the OS permission check fails (ADR-0031).
    if (n.id.startsWith('friday:')) return prefs.friday;
    return prefs.frequency !== 'off' && n.target.keys.length > 0;
  }
  const page = n.pageId && prefs.pages[n.pageId];
  return page === 'all' || (page === 'full' && n.id.startsWith('out:')) ||
    (!!n.wishlistMatch && prefs.wishlist !== 'off' && (prefs.watches[n.target.key] ?? prefs.wishlist === 'always'));
}

/** Keep sent identifiers long enough for taps and replay protection, leaving room under the iOS pending limit. */
export async function deliver(
  os: Delivery, ledger: Ledger, notices: readonly Notice[], now: number, uuid: () => string,
  save: () => Promise<void>, active: () => Promise<boolean>,
  keep: (notice: Notice) => boolean = () => true,
  eligible: (notice: Notice) => Promise<boolean> = async () => true,
) {
  const pending = new Set(await os.pending());
  const sent = ledger.entries.filter((e) => e.submitted && e.notice.at <= now);
  const recent = sent.filter((e) => e.notice.at >= now - 7 * DAY_MS && keep(e.notice)).sort((a, b) => b.notice.at - a.notice.at).slice(0, 256);
  const seen = new Set(sent.map((e) => e.notice.id));
  const planned = notices.filter((n) => !seen.has(n.id)).slice(0, 48);
  const next = planned.map((notice) => {
    const old = ledger.entries.find((e) => e.notice.id === notice.id);
    // The OS keeps a request held for later when the same token is posted at once. A new token makes the held one obsolete.
    const token = old && !(notice.at <= now && pending.has(old.token)) ? old.token : uuid();
    const submitted = !!old?.submitted && pending.has(token) && JSON.stringify(old.notice) === JSON.stringify(notice);
    return { token, notice, submitted };
  });
  const retained = new Set([...recent, ...next].map((e) => e.token));
  const obsolete = new Set([...pending, ...ledger.entries.map((e) => e.token)].filter((token) => !retained.has(token)));
  for (const token of obsolete) await os.cancel(token);
  ledger.entries = [...recent, ...next];
  await save();
  for (const e of next) {
    if (e.submitted) continue;
    if (!(await active())) return;
    if (!(await eligible(e.notice))) {
      await os.cancel(e.token);
      continue;
    }
    // A one-shot due now leaves the OS queue as soon as it is accepted. Claim it before crossing the bridge.
    const immediate = e.notice.at <= now;
    e.submitted = true;
    if (immediate) await save();
    try {
      await os.schedule(e.token, e.notice);
    } catch (error) {
      e.submitted = false;
      await save();
      throw error;
    }
  }
  await save();
}
