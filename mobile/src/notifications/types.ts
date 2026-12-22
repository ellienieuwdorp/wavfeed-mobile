/** On-device reminder settings, dated evidence and delivery intents (ADR-0031). Times are Unix milliseconds. */
export class ScheduleError extends Error {}

export const CHANNEL = 'reminders';
export type Permission = 'granted' | 'denied' | 'undetermined' | 'unavailable' | 'retryable' | 'channel' | 'unknown';

export type PageMode = 'all' | 'full' | 'off';

export type Preferences = {
  readonly paused?: boolean;
  readonly frequency: 'off' | 'daily' | 'weekly';
  readonly weekday: number;
  readonly minute: number;
  readonly friday: boolean;
  readonly fridayDay?: number;
  readonly fridayMinute: number | null;
  readonly since: number;
  readonly fridaySince?: number;
  /** The digest day and cutoff already passed at `until`, the last Friday edit or pause. A new digest schedule drops it. */
  readonly settled?: { readonly day: string; readonly at: number; readonly until: number } | null;
  /** The last Bandcamp Friday whose reminder went out. Clearing the ledger must not allow a second one. */
  readonly reminded?: { readonly day: string; readonly at: number };
  readonly wishlist: 'off' | 'ask' | 'always';
  readonly pages: Readonly<Record<string, Exclude<PageMode, 'off'>>>;
  readonly watches: Readonly<Record<string, boolean>>;
};

export const NO_REMINDERS: Preferences = {
  frequency: 'off',
  weekday: 5,
  minute: 600,
  friday: false,
  fridayMinute: null,
  since: 0,
  wishlist: 'off',
  pages: {},
  watches: {},
};

export type ReleaseFact = {
  readonly key: string;
  readonly title: string;
  readonly artist: string;
  readonly bandId: string;
  readonly artId: string | null;
  readonly day: string | null;
  readonly announcedAt: number | null;
  /** The read that first confirmed the release. Cutoffs and the age limit use it. */
  readonly releasedAt: number | null;
  /** The earliest the confirmed release can have gone on sale. Only opt-in times use it. */
  readonly onSaleAt: number | null;
  /** Delivery can refresh an existing request for this event, but cannot create one from replay. */
  readonly replayed?: true;
  readonly followed: boolean;
  readonly wishlisted: boolean;
  readonly preorder: boolean | null;
  readonly observedAt: number | null;
  readonly url: string;
  readonly playing: number | null;
  readonly total: number | null;
};

export type Notice = {
  readonly id: string;
  readonly at: number;
  readonly title: string;
  readonly body: string;
  readonly artId: string | null;
  /** Local eligibility for clearing delivered alerts when only one subscription is disabled. */
  readonly pageId?: string;
  readonly wishlistMatch?: boolean;
  readonly target:
    | { readonly kind: 'releases'; readonly keys: readonly string[]; readonly label: string }
    | { readonly kind: 'player'; readonly key: string };
};

export function pageChoices(p: Preferences, id: string, mode: PageMode) {
  const pages = { ...p.pages };
  if (mode === 'off') delete pages[id];
  else pages[id] = mode;
  return pages;
}

export function selected(p: Preferences) {
  if (p.paused) return false;
  return p.wishlist !== 'off' || p.frequency !== 'off' || p.friday ||
    Object.keys(p.pages).length > 0 || Object.values(p.watches).some(Boolean);
}
