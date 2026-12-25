/**
 * Every user-visible string in the phone app. DESIGN-UI section 8 governs them: middots between facts, no em dashes,
 * "pages you follow", and no machine nouns; gather is the verb.
 */
import { Platform } from 'react-native';

import type { FanRef, NewItem } from '@/domain/views';
import type { CreditLine } from '@/domain/credit';
import { CURATED_WINDOW_DAYS } from '@/domain/curate';
import { notOutYet, releaseDay } from '@/domain/newReleases';
import {
  calendarDaysBetween,
  formatDatePart,
  formatDateRange,
  isSameDay,
  startOfWeek,
  toDate,
  weeksBetween,
} from '@/lib/dates';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@/lib/time';

const ios = Platform.OS === 'ios';
export const thisDevice = ios ? 'this iPhone' : 'this phone';
const ThisDevice = ios ? 'This iPhone' : 'This phone';
const store = ios ? 'TestFlight' : 'Google Play';

/** A no-break space before the dot, so a wrapped line never starts with it; a screen reader reads it as a space. */
export const sep = '\u00a0· ';

/** A line that carries the sharing code, as the words before it and after it, so the code can draw on its own. */
export type CodeLine = readonly [before: string, after: string];

/** A `CodeLine` as one string, for a screen reader and the copy tests. */
export function codeSentence(line: CodeLine, code: string): string {
  return `${line[0]}${code}${line[1]}`;
}

const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function joinMiddot(parts: readonly (string | null | undefined)[]): string {
  return parts.filter((part): part is string => Boolean(part)).join(sep);
}

/** No-break spaces, so a wrapping line keeps the words whole; a screen reader reads each as a space. */
function unbroken(text: string): string {
  return text.replace(/ /g, '\u00a0');
}

function elapsedMs(value: string | Date | number, now: Date): number {
  return Math.max(0, now.getTime() - (typeof value === 'number' ? value : toDate(value).getTime()));
}

/** "12 min ago", "3 hours ago", "just now": the tail of every freshness line. */
function agoPhrase(value: string | Date | number, now: Date): string {
  const ms = elapsedMs(value, now);
  if (ms < MINUTE_MS) return 'just now';
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)} min ago`;
  if (ms < DAY_MS) {
    const hours = Math.floor(ms / HOUR_MS);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  const days = Math.floor(ms / DAY_MS);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function sameWeek(a: Date, b: Date): boolean {
  return startOfWeek(a).getTime() === startOfWeek(b).getTime();
}

// Weeks (web weekCopy.ts).

const NUMBER_WORDS = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

export function quietWeeksPhrase(weeks: number): string {
  if (weeks === 1) return 'a quiet week';
  return `${NUMBER_WORDS[weeks] ?? weeks} quiet weeks`;
}

/** A quiet run between New releases' weeks: its dates and its length. */
export function gapLabel(start: Date, end: Date, weeks: number, now: Date): string {
  return `${formatDateRange(start, end, now)}${sep}${quietWeeksPhrase(weeks)}`;
}

function weekOf(start: Date, now: Date): string {
  return `Week of ${formatDatePart(start, { year: start.getFullYear() !== now.getFullYear() })}`;
}

export function weekHeading(start: Date, now: Date): string {
  const distance = weeksBetween(start, startOfWeek(now));
  if (distance === -1) return 'Next week';
  if (distance === 0) return 'This week';
  if (distance === 1) return 'Last week';
  return weekOf(start, now);
}

export const UPCOMING_HEAD = 'Upcoming';

/** The same week said forwards: the days of this week not yet out are "Later this week". */
export function upcomingWeekHeading(start: Date, now: Date): string {
  const distance = weeksBetween(start, startOfWeek(now));
  if (distance === 0) return 'Later this week';
  if (distance === -1) return 'Next week';
  return weekOf(start, now);
}

export function weekDetail(start: Date, end: Date, now: Date): string {
  return formatDateRange(start, end, now, { weekday: true });
}

/** "Today", "Wed 19", "Tue 21 Jul". */
export function dayLabel(value: string | Date, now: Date): string {
  const date = toDate(value);
  if (isSameDay(date, now)) return 'Today';
  return formatDatePart(date, {
    month: date.getMonth() !== now.getMonth() || date.getFullYear() !== now.getFullYear(),
    weekday: true,
    year: date.getFullYear() !== now.getFullYear(),
  });
}

/**
 * "1 of 4 tracks": the Tracks of an Upcoming Release that play, once one does and the total is known; a total under the count is not a known one. Counted by the total, so "1 of 1 track". A screen reader
 * hears it where a row, a card or the Feed's art draws tracksOutBadge.
 */
export function tracksOutPhrase(out: number | null, total: number | null): string | null {
  if (out === null || total === null || out < 1 || out > total) return null;
  return `${out} of ${total} ${total === 1 ? 'track' : 'tracks'}`;
}

/** "1/4", the same count as the badge on the art's bottom-left corner (PlayArt `badge`). */
export function tracksOutBadge(out: number | null, total: number | null): string | null {
  return tracksOutPhrase(out, total) === null ? null : `${out}/${total}`;
}

/**
 * "13 Oct", "Today" on the day: the day an Upcoming card or list row draws, with no weekday on a day not out yet and
 * always the month, as in outOnPhrase. `weekday` adds the day's name for a screen reader. Another year is named,
 * "13 Jan 2027", except on a card's art (`year: false`), where it would run under the faces.
 */
export function onDayPhrase(value: string | Date, now: Date, { weekday = false, year = true }: { weekday?: boolean; year?: boolean } = {}): string {
  if (isSameDay(value, now)) return 'Today';
  const date = toDate(value);
  return formatDatePart(date, { weekday, year: year && date.getFullYear() !== now.getFullYear() });
}

/**
 * "out Tue 13 Oct", "out today" on the day: the day a Drop's row, an Upcoming card and an
 * Upcoming list row say to a screen reader. No row draws it since the author's request of 2026-10-15. The month always shows, unlike in dayLabel, since a Drop row sits under the week it was let out in,
 * often another month's (finding VIS-6).
 */
export function outOnPhrase(value: string | Date, now: Date): string {
  return isSameDay(value, now) ? 'out today' : `out ${onDayPhrase(value, now, { weekday: true })}`;
}

/**
 * The player sheet's line under its title: the artist, then the Release's title unless the title line already says it,
 * as it does before a Track loads and for a single named like its Release (finding VIS-17).
 */
export function sheetSubtitle(artist: string, releaseTitle: string, trackTitle: string | null): string {
  const same = trackTitle === null || trackTitle.trim().toLowerCase() === releaseTitle.trim().toLowerCase();
  return same ? artist : artist + sep + releaseTitle;
}

/** "Jay Mitta · Nyege Nyege Tapes": one line, so the name after the separator truncates first. */
export function creditText(line: CreditLine): string {
  return line.extra === null ? line.artist : line.artist + sep + line.extra;
}

/** The facts a play control speaks after its title, comma separated as speech reads them. */
export function spokenFacts(parts: readonly (string | null | undefined)[]): string {
  return parts.filter((part): part is string => Boolean(part)).join(', ');
}

// Signal sentences (web lib/format.ts and browseCopy.ts).

export const NAMED_FANS_LIMIT = 2;

export function fanName(fan: FanRef): string {
  return fan.username;
}

export function describeFans(fans: readonly FanRef[]): string | null {
  const first = fans[0];
  if (first === undefined) return null;
  if (fans.length > NAMED_FANS_LIMIT) return `${fans.length} you follow`;
  const others = fans.length - 1;
  if (others === 0) return fanName(first);
  return `${fanName(first)} and ${others} ${others === 1 ? 'other' : 'others'}`;
}

/** "bought by dj_okonkwo and 1 other": what a row's or a card's faces say to a screen reader. */
export function boughtByPhrase(fans: readonly FanRef[]): string | null {
  const buyers = describeFans(fans);
  return buyers === null ? null : `bought by ${buyers}`;
}

export const SELF_RELEASED = 'self-released';

// The Curated Feed (web curatedCopy.ts).

/** Named from the oldest and newest purchases counted; a window that starts further back than its 14 days, on data not gathered lately, is named by its first day. */
export function purchaseWindowPhrase(firstBoughtAt: string | Date, lastBoughtAt: string | Date, since: string | Date, now: Date): string {
  if (calendarDaysBetween(since, now) > CURATED_WINDOW_DAYS) return `since ${unbroken(humanDayPhrase(since, now))}`;
  const days = calendarDaysBetween(firstBoughtAt, now);
  if (days <= 0) return 'today';
  const weekend = (value: string | Date) => [6, 0].includes(toDate(value).getDay()) && calendarDaysBetween(value, now) > 0;
  const today = now.getDay();
  if (days < 7 && weekend(firstBoughtAt) && weekend(lastBoughtAt) && (today === 1 || today === 2)) return 'over the weekend';
  if (days < 7) return 'in the past week';
  return 'in the past two weeks';
}

export function followedBuyersPhrase(count: number): string {
  return `${count} ${count === 1 ? 'person' : 'people'} you follow`;
}

export function buyersPhrase(fans: readonly FanRef[]): string {
  if (fans.length > NAMED_FANS_LIMIT) return followedBuyersPhrase(fans.length);
  const [first, second] = fans;
  if (first === undefined) return followedBuyersPhrase(0);
  if (second === undefined) return fanName(first);
  return `${fanName(first)} and ${fanName(second)}`;
}

export function boughtThisPhrase(firstBoughtAt: string | Date, lastBoughtAt: string | Date, since: string | Date, now: Date): string {
  return ` bought this ${purchaseWindowPhrase(firstBoughtAt, lastBoughtAt, since, now)}`;
}

function absoluteDayPhrase(then: Date, now: Date): string {
  const year = then.getFullYear() === now.getFullYear() ? '' : ` ${then.getFullYear()}`;
  return `${SHORT_WEEKDAYS[then.getDay()] ?? ''} ${then.getDate()} ${SHORT_MONTHS[then.getMonth()] ?? ''}${year}`;
}

export function humanDayPhrase(value: string | Date, now: Date): string {
  const then = toDate(value);
  const days = calendarDaysBetween(then, now);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (sameWeek(then, now)) return LONG_WEEKDAYS[then.getDay()] ?? '';
  return absoluteDayPhrase(then, now);
}

function upcomingDayPhrase(then: Date, now: Date): string {
  const days = calendarDaysBetween(then, now);
  if (days >= 0) return 'today';
  if (days === -1) return 'tomorrow';
  if (sameWeek(then, now)) return LONG_WEEKDAYS[then.getDay()] ?? '';
  return absoluteDayPhrase(then, now);
}

/** "released Wed 19 Aug", or "releases Fri 18 Sep" on the GMT day New releases holds as upcoming; undated, the announcement's day, or nothing for a pre-order. */
export function releasedOnPhrase(item: Pick<NewItem, 'releaseDate' | 'isPreorder' | 'announcedAt'>, now: Date): string | null {
  if (item.releaseDate === null) return item.isPreorder ? null : `released ${unbroken(humanDayPhrase(item.announcedAt, now))}`;
  const then = releaseDay(item.releaseDate);
  if (notOutYet(item, now)) return `releases ${unbroken(upcomingDayPhrase(then, now))}`;
  return `released ${unbroken(humanDayPhrase(then, now))}`;
}

/** "bought Thu 24 Sep" kept whole, so a wrapping quote line moves it as one. */
export function boughtOnPhrase(value: string | Date, now: Date): string {
  return unbroken(`bought ${humanDayPhrase(value, now)}`);
}

export function quotedReview(text: string): string {
  return `“${text.trim()}”`;
}

// The catch-up and freshness line (web syncCopy.ts and useCatchUp.ts).

/** The freshness label at the end of the title bar. */
export function updatedAgo(at: number, now: Date): string {
  return `Updated ${agoPhrase(at, now)}`;
}

export function soFar(count: number): string {
  return `${new Intl.NumberFormat().format(count)} so far`;
}

/** Local Story dates, including the year even in the compact title (ADR-0011). */
function monthYear(unixSeconds: number, compact: boolean): string {
  const date = new Date(unixSeconds * 1000);
  return `${(compact ? SHORT_MONTHS : LONG_MONTHS)[date.getMonth()] ?? ''} ${date.getFullYear()}`;
}

export function backTo(unixSeconds: number, compact = false): string {
  return `back to ${monthYear(unixSeconds, compact)}`;
}

/** The spoken count and month reached. */
export function catchUpHeader(primary: string, secondary: string | null): string {
  const line = secondary === null ? primary : `${primary}, ${secondary}`;
  return raised(line);
}

export function raised(line: string): string {
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// New releases' filter.

function grouped(n: number): string {
  return new Intl.NumberFormat('en-GB').format(n);
}

/** "310 releases", "1 release": a count of Releases, in the header and the sheet's title. */
export function releasesCount(n: number): string {
  return `${grouped(n)} ${n === 1 ? 'release' : 'releases'}`;
}

/** "a", "a or b", "a, b or c". */
function orList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/** "Filtered by 2+ you follow · ambient, dub"; `min` is null with the people switch off. */
function filteredBy(min: number | null, tags: readonly string[]): string {
  return `Filtered by ${joinMiddot([min === null ? null : `${min}+ you follow`, tags.length === 0 ? null : tags.join(', ')])}`;
}

/** "Nothing tagged idm or piano that 5 people you follow bought.", naming only what is chosen. */
function nothingNamed(min: number | null, tags: readonly string[]): string {
  const who = min === null ? null : min === 1 ? 'that someone you follow bought' : `that ${min} people you follow bought`;
  const tagged = tags.length === 0 ? null : `tagged ${orList(tags)}`;
  return `${['Nothing', tagged, who].filter(Boolean).join(' ')}.`;
}

/** One address for feedback and erasure requests, the privacy page's. */
export const FEEDBACK_ADDRESS = 'hi@wavfeed.com';
export const PRIVACY_URL = 'https://wavfeed.com/privacy.html';
export const TERMS_URL = 'https://wavfeed.com/terms.html';
/** The privacy page's section on counts, where the ask's link lands: what is sent and what is never sent. */
export const PRIVACY_COUNTS_URL = `${PRIVACY_URL}#counts`;

/** What a feedback mail carries under the tester's words: the build, the OS and, while sharing is on, the code. */
export type FeedbackFacts = { readonly version: string; readonly build: string; readonly os: string; readonly code: string | null };

const versionLine = (version: string, build: string) => build === version || build === '?' ? `Version ${version}` : `Version ${version} (${build})`;

export const copy = {
  views: {
    feed: 'Feed',
    releases: 'New releases',
    settings: 'Settings',
  },
  catchUp: {
    refresh: 'Refresh',
    updating: 'Updating',
    history: 'Loading history',
    account: 'Checking account',
    lists: 'Checking lists',
    feed: 'Checking feed',
    recent: 'Latest activity',
    dates: 'Release dates',
    catalog: 'Checking pages',
    finding: (step: number, total: number) => `Finding start ${step}/${total}`,
    reached: (cursor: number) => monthYear(cursor, true),
    range: (cursor: number, floor: number) => {
      const from = monthYear(cursor, true);
      const to = monthYear(floor, true);
      return from === to ? raised(backTo(cursor, true)) : `${from} → ${to}`;
    },
    estimatedStart: (floor: number) => `Estimated start ${monthYear(floor, false)}`,
    unreachable: 'No response',
    stalled: 'Update paused',
    pending: 'Feed incomplete',
    signedOut: 'Signed out',
    pages: (done: number, total: number) => `${done}/${total} pages`,
    checking: (done: number, total: number) => `Checking pages you follow, ${done} of ${total}`,
    label: 'Catching up on your Bandcamp history',
    keepOpen: 'Keep wavfeed open while it catches up',
    /** Spoken to a screen reader once, when the first walk ends or a sign-out stops it (VIS-2). */
    finished: 'Caught up on your Bandcamp history',
    paused: 'Catching up paused until you sign in again',
    stopped: 'Update paused. Pull down to try again',
  },
  empty: {
    nothing: 'Nothing here yet.',
    fillingReleases: 'Filling in. Releases land here as your history arrives.',
    fillingCurated: 'Filling in. This grows as your history arrives.',
    curated: 'Nothing here yet. It fills in as the pages and people you follow release and buy music.',
    signIn: 'Sign in to Bandcamp',
  },
  feed: {
    fromPages: 'New from pages you follow',
    boughtByFollowed: 'Bought by people you follow',
    ownWords: 'In their own words',
    viewMore: 'View more',
    /** "View more, New from pages you follow": the link as a screen reader names it. */
    viewMoreOf: (module: string) => `View more, ${module}`,
    quoteOn: ' on ',
    quoted: quotedReview,
  },
  /** The Upcoming shelf's head and the title of its full list (DESIGN-UI section 3). */
  upcoming: {
    title: UPCOMING_HEAD,
  },
  /** `facts` from spokenFacts, as an Upcoming card or a Drop row adds its count and release day. */
  play: (title: string, facts = '') => (facts === '' ? `Play ${title}` : `Play ${title}, ${facts}`),
  pause: (title: string, facts = '') => (facts === '' ? `Pause ${title}` : `Pause ${title}, ${facts}`),
  /** A row's title as VoiceOver hears the iOS row, before its facts (VIS-9). */
  titleBy: (title: string, artist: string) => `${title} by ${artist}`,
  more: (n: number) => `+${n}`,
  heart: {
    add: (title: string) => `Add ${title} to your Bandcamp wishlist`,
    remove: (title: string) => `Remove ${title} from your Bandcamp wishlist`,
    /** After the facts on a row VoiceOver meets as one element, standing for the heart it hides (VIS-9). */
    on: 'on your Bandcamp wishlist',
  },
  /** The long-press menu on a row, the canvas's four items (sections 6, 7 and 8). */
  rowMenu: {
    play: 'Play',
    pause: 'Pause',
    add: 'Add to your Bandcamp wishlist',
    remove: 'Remove from your Bandcamp wishlist',
    open: 'Open on Bandcamp',
    share: 'Share',
    more: 'More actions',
    cancel: 'Cancel',
  },
  /** The row's wishlist swipe: the panel's word past the commit point, and Android's snackbar. */
  swipe: {
    add: 'Wishlist',
    remove: 'Remove',
    added: 'Added to your Bandcamp wishlist',
    removed: 'Removed from your Bandcamp wishlist',
    undo: 'Undo',
  },
  /**
   * New releases' filter: the floating button, the
   * "Filtered by" pill, the sheet, nothing matching.
   */
  filter: {
    button: (active: boolean) => (active ? 'Filters, active' : 'Filters, none active'),
    filteredBy,
    openHint: 'Opens the filters',
    title: 'Filters',
    /** The sheet's top-left button: the people switch off and no tags, as "Clear filters" does. */
    clearAll: 'Clear',
    done: 'Done',
    people: 'Bought by people you follow',
    atLeast: 'At least',
    peopleWord: (n: number) => (n === 1 ? 'person' : 'people'),
    /** The number row as one sentence for a screen reader, the stepper's value inside it. */
    minimum: (n: number) => `At least ${n} ${n === 1 ? 'person' : 'people'} you follow`,
    /** The stepper's name to a screen reader; its value is `minimum`. */
    minimumLabel: 'Minimum',
    tags: 'Tags',
    anyOf: 'Any of these',
    search: (n: number) => `Search ${n} ${n === 1 ? 'tag' : 'tags'}`,
    showAll: (n: number) => `Show all ${n}`,
    noTags: 'No tags match',
    count: releasesCount,
    nothing: 'Nothing matches',
    nothingNamed,
    clear: 'Clear filters',
  },
  boughtBy: {
    title: 'Bought by',
    stack: (names: string) => `Bought by ${names}`,
    hint: 'Shows who bought it',
    fanPage: (username: string) => `Open ${username} on Bandcamp`,
    close: 'Close',
  },
  settings: {
    account: 'Bandcamp',
    accountLabel: 'Bandcamp account',
    bandcampLabel: 'Bandcamp: ',
    signedInAs: (name: string) => `Signed in as ${name}`,
    signedIn: 'Signed in to Bandcamp',
    signedOut: 'Signed out on Bandcamp',
    lastUpdated: (at: number, now: Date) => `last updated ${agoPhrase(at, now)}`,
    notConnected: 'Not connected',
    notGathering: `${thisDevice} is not gathering`,
    signIn: 'Sign in to Bandcamp',
    signOut: 'Sign out of Bandcamp',
    heldHead: `On ${thisDevice}`,
    /** A count and the words under it. */
    heldPages: (n: number) => ({ count: grouped(n), label: n === 1 ? 'Page you follow' : 'Pages you follow' }),
    heldReleases: (n: number) => ({ count: grouped(n), label: n === 1 ? 'Release' : 'Releases' }),
    lastChecked: 'Last checked',
    checkedAgo: (at: number, now: Date) => raised(agoPhrase(at, now)),
    signOutDetail: 'Updates stop until you sign in again.',
    signOutTitle: 'Sign out of Bandcamp?',
    signOutBody: 'Signing out clears your notification choices, and deleting history also removes your settings. Your Bandcamp collection won’t change.',
    keepHistory: 'Sign out and keep history',
    deleteHistory: 'Sign out and delete history',
    /** Proposed copy (review REL-3, DESIGN-UI section 8). */
    actionFailed: {
      signOut: 'Couldn’t confirm you signed out of Bandcamp. Check your connection and try again.',
      signOutBoth: 'Couldn’t confirm you signed out of Bandcamp, so nothing was deleted. Check your connection and try again.',
      unsaved: 'You signed out of Bandcamp, but wavfeed couldn’t save the change. Try again in a moment.',
      both: 'You signed out, but wavfeed couldn’t delete your history. Tap Delete local data to try again.',
      remove: 'Couldn’t delete your local data. Tap Delete local data to try again.',
    },
    updatesHead: 'New music',
    notificationPreview: 'Preview only in Expo Go.',
    notificationBlocked: 'Blocked',
    notificationSettings: 'Open notification settings',
    keepUp: 'Background checks',
    /** iOS greys out wavfeed's own switch while the phone's is off or Low Power Mode is on. */
    refreshOff: 'Background App Refresh is off. If its switch for wavfeed is greyed out, check the one under General, and Low Power Mode.',
    openSettings: 'Open the Settings app',
    appearanceHead: 'Appearance',
    appearance: { light: 'Light', dark: 'Dark', follow: 'Follow system theme' },
    removeAll: 'Delete local data',
    removeDetail: `Clears feed, reminders and settings on ${thisDevice}.`,
    removeAllTitle: 'Delete local data?',
    /** The Demo and a signed-out phone have no sign-in to keep. */
    removeAllBody: (signedIn: boolean) =>
      `Your feed, reminders and settings will be removed from ${thisDevice}. ${signedIn ? 'You’ll stay signed in to Bandcamp.' : 'Your Bandcamp collection won’t change.'}`,
    removeAllConfirm: 'Delete local data',
    cancel: 'Cancel',
    usageHead: 'Usage',
    aboutHead: 'About wavfeed',
    share: 'Help improve wavfeed',
    /** Two sentences at most under the switch; where it goes and for how long is on the privacy page. */
    usageFoot: 'Sends usage statistics and crash reports. Does not send your Bandcamp login, name or listening history.',
    /** After the foot while sharing is on, split around the code, which draws bold beside its copy button. */
    yourCode: ['Your code is ', ', please add it if you write to me.'] as const,
    /** In place of `yourCode` just after an off, until Settings is left, so the tester can ask for erasure. */
    turnedOff: ['Turned off. Your code was ', "; send it to me and I'll delete what was sent."] as const,
    copyCode: 'Copy your code',
    copied: 'Copied',
    /** Under the switch when an off did not land (review SEC-2); proposed, DESIGN-UI section 8. */
    turnOffFailed: 'Sharing is still on. Try again in a moment.',
    privacy: 'Privacy',
    terms: 'Terms',
    feedback: 'Send feedback',
    feedbackSubject: 'wavfeed feedback',
    feedbackBody: (facts: FeedbackFacts) =>
      `\n\n${joinMiddot([versionLine(facts.version, facts.build), facts.os, facts.code === null ? null : `code ${facts.code}`])}`,
    version: versionLine,
  },
  /** Android's ask, once by itself and again when the switch is turned on (Play's disclosure for data fetched in the background). */
  keepUpAsk: {
    title: 'Turn on background checks?',
    intro: 'Even when the app is closed, wavfeed can check Bandcamp for new releases.',
    /** In place of `intro` for a no from before release alerts. */
    introAgain: 'You can now choose release alerts. Turn this on and wavfeed can check Bandcamp for new releases even when the app is closed.',
    reads: 'What wavfeed reads',
    feed: 'Your Bandcamp feed',
    wishlist: 'Your wishlist',
    pages: 'Pages you follow',
    privacy: 'This data stays on your phone.',
    reminders: 'If you skip this, scheduled reminders can still arrive. wavfeed will only check for new music while it’s open.',
    later: 'You can change this in Settings.',
    body: 'Even when the app is closed, wavfeed can check your Bandcamp feed, wishlist and the pages you follow for new releases. This data stays on your phone.',
    yes: 'Turn on',
    no: 'Not now',
  },
  /** The one-time ask after a sign-in, in Ellie's own voice; nothing is sent before its yes, and the no is never sent. */
  usageAsk: {
    title: 'Will you help me make wavfeed better?',
    body: [
      "You're one of the first people trying it, and I'd love to know how it holds up on your phone.",
      'If you say yes, the app counts which parts you use and sends me a short report when something breaks, which AI helps me read. Until then it sends nothing.',
      'It never sends your Bandcamp sign-in, your name or what you listen to. You can change your mind any time in Settings.',
    ],
    link: 'See exactly what gets sent',
    yes: 'Yes, happy to help',
    no: 'No thanks',
  },
  /** The first screen, the whole app until a sign-in or the Demo. */
  welcome: {
    mark: 'wavfeed',
    title: 'Discover new music from pages you follow',
    sub: 'Explore releases from your Bandcamp feed and see what people you follow bought.',
    account: 'Use your Bandcamp account',
    email: 'Confirm by email if asked',
    confirm: 'Bandcamp may ask on a new device or network. Open the link, then return to wavfeed.',
    history: 'Watch your feed fill in',
    progress: 'Check the top of Feed for progress. You can listen while your history loads.',
    signIn: 'Sign in to Bandcamp',
    lookAround: 'Look around first',
    /** Under the buttons when the Demo did not load (finding FLOW-17); the same button tries again. */
    demoFailed: 'The sample did not load. Press Look around first to try again.',
    custody: `Your Bandcamp sign-in stays on ${thisDevice}.`,
  },
  connect: {
    cancel: 'Cancel',
    host: 'bandcamp.com',
    refusal: (other: string | null, owner: string) =>
      `That is a different Bandcamp account${other === null ? '' : ` (${other})`}. ${ThisDevice}'s feed belongs to ${owner}.`,
    help: 'Sign-in help',
    check: 'Check sign-in',
    checking: 'Checking…',
    loading: 'Opening Bandcamp…',
    slow: 'Bandcamp is taking a while to open. You can wait or reload.',
    pending: 'Not signed in yet',
    instructions: 'If Bandcamp asks you to confirm by email, open the link and return to wavfeed.',
    confirm: 'If Bandcamp asks, confirm by email and come back here. You may need to sign in again.',
    unreachable: 'Couldn’t reach Bandcamp. Check your connection and try again.',
    unavailable: 'Couldn’t check your sign-in. Try again in a moment.',
    saveFailed: 'wavfeed couldn’t save your sign-in. Try checking again.',
    pageFailed: 'Bandcamp’s sign-in page didn’t load.',
    reload: 'Reload page',
    signInAgain: 'Sign in again',
    switchAccount: 'Sign out and try again',
    signingOut: 'Signing out…',
    signOutFailed: 'Couldn’t sign out. Check your connection and try again.',
  },
  /** The Demo's own lines: under each large title, and Settings' status and foot while the store holds it. */
  demo: {
    header: 'A sample feed of real releases',
    status: 'Looking at a sample',
    statusSub: 'Real releases, made-up people',
    foot: 'Sign in and your own feed replaces the sample.',
  },
  notice: {
    signedOut: `Bandcamp signed you out on ${thisDevice}, so your feed has stopped updating.`,
    signInAgain: 'Sign in again',
    unreachable: "Couldn't reach Bandcamp",
    dismiss: 'Dismiss',
  },
  /** The store build banner: build numbers, never "version". */
  update: {
    title: `A newer wavfeed is on ${store}`,
    line: (mine: number, newest: number) => `${ThisDevice} has build ${mine}. Update to build ${newest} in ${store}.`,
    open: `Open ${store}`,
    openHint: `Opens ${store}`,
    openFailed: `${store} did not open. Find wavfeed in the ${ios ? 'TestFlight' : 'Play Store'} app to update.`,
    hide: 'Hide until the next build',
    /** The website APK's banner, which installs the next APK itself. */
    apkTitle: 'A newer wavfeed is ready to install',
    apkLine: (mine: number, newest: number) => `This phone has build ${mine}. Build ${newest} downloads from wavfeed.com and replaces it. Your feed stays.`,
    install: (newest: number) => `Install build ${newest}`,
    installHint: 'Downloads the new build and asks Android to install it',
    download: (newest: number) => `Download build ${newest}`,
    downloadHint: 'Opens the download in the browser',
    downloading: (percent: number) => `Downloading, ${percent}%`,
    confirm: 'Android asks you to confirm the install. Allow wavfeed to install apps if it asks.',
    damaged: 'The download was damaged. Try again in a moment.',
    downloadFailed: 'The download did not finish. Try again in a moment.',
  },
  /** The launch after an update whose parser change replays the history, shown once it takes over a second (ARCH-1). */
  replay: {
    title: 'Bringing your history up to date',
    body: 'This update reads your history again. Keep wavfeed open until it finishes.',
    done: (percent: number) => `${percent}% done`,
  },
  /**
   * What shows in place of what failed: a tab's screen that could not draw, the whole app when
   * the root could not, and the store that would not open, which sends nothing by itself. Its title,
   * body and start-over lines are proposed copy (review REL-4, DESIGN-UI section 8).
   */
  failed: {
    screenTitle: 'This screen did not load',
    screenBody: 'Trying again usually helps. The other tabs still work.',
    appTitle: 'wavfeed did not load',
    appBody: 'Trying again usually helps. If it keeps happening, close wavfeed and open it again.',
    tryAgain: 'Try again',
    storeTitle: 'wavfeed could not open your feed',
    storeBody: 'Try again once. If it still fails, send a report so I can look into it, or start over with an empty feed.',
    sendReport: 'Send a report by email',
    reportSubject: 'wavfeed could not open',
    /** The cause is the Error Report's scrubbed name and message, in a mail the person reads before sending. */
    reportBody: (facts: FeedbackFacts, cause: { readonly name: string; readonly message: string } | null) =>
      `\n\n${joinMiddot([
        'store_open_failed',
        cause === null ? null : [cause.name, cause.message].filter(Boolean).join(': '),
        versionLine(facts.version, facts.build),
        facts.os,
      ])}`,
    startOver: 'Start over',
    startOverTitle: `Start over on ${thisDevice}?`,
    startOverBody: `This deletes everything wavfeed gathered on ${thisDevice} and takes you back to the first screen. Bandcamp is not touched.`,
    startOverConfirm: 'Start over',
    startOverFailed: 'That did not work either. Close and reopen wavfeed, then press Start over again.',
    cancel: 'Cancel',
  },
  /** Dev builds only, never a release screen: the author's view of what the store holds (settings/index.tsx). */
  dev: {
    held: (
      held: { readonly documents: number; readonly stories: number; readonly releases: number; readonly follows: number },
      lastError: string | null,
    ) =>
      joinMiddot([
        `${held.documents.toLocaleString('en-GB')} raw documents`,
        `${held.stories.toLocaleString('en-GB')} stories`,
        `${held.releases.toLocaleString('en-GB')} releases`,
        `${held.follows.toLocaleString('en-GB')} pages you follow`,
        lastError === null ? null : `last error ${lastError.replaceAll('_', ' ')}`,
      ]),
  },
  player: {
    open: (title: string) => `Open the player for ${title}`,
    play: 'Play',
    pause: 'Pause',
    previous: 'Previous track',
    next: 'Next track',
    trackTitle: (n: number, title: string) => `${n}. ${title}`,
    openOnBandcamp: (title: string) => `Open ${title} on Bandcamp`,
    /** The iOS bar's accessory before anything has played, Apple Music's "Not Playing". */
    nothingPlaying: 'Nothing playing',
  },
} as const;
