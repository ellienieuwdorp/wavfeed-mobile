/**
 * The New releases view's two halves: the Upcoming band (not out yet) and the released weeks, which include the catalog of followed Pages,
 * the Releases followed Fans bought, and the Drops of Upcoming Releases on their days.
 */
import type { FeedItem, UpcomingRelease } from './views';
import { addStories, buildFeedItem, buildSignal, compareSortKeys, elementSortKey, hasFan, itemKey, type ElementSortKey } from './assemble';
import type { DropRow, FeedStoryRow, UpcomingReleaseRow } from './rows';
import { byReleaseDateAsc, upcomingRelease } from './upcoming';

/** A Release placed in the released weeks, whichever half it came from. `date` is what the week and day label read. */
export type DatedRelease = {
  readonly kind: 'release';
  readonly key: string;
  readonly date: Date;
  readonly release: FeedItem | UpcomingRelease;
};

/** A Drop as the store reads it: its Release, how many of its Tracks play of how many, and its GMT day. */
type Drop = {
  readonly release: UpcomingRelease;
  /** `2026-10-06`. */
  readonly day: string;
  readonly tracksOut: number;
  readonly numTracks: number | null;
  /** The last Track it let out, which its row plays from; null until a release page names its Tracks. */
  readonly newestTrackId: string | null;
};

/** A Drop placed in the released weeks on its day; `releaseDay` is the Release's own, its row's "out Tue 13 Oct". */
export type DatedDrop = {
  readonly kind: 'drop';
  /** One per Release and day: `drop:a:<itemId>:<day>`. */
  readonly key: string;
  readonly date: Date;
  readonly release: UpcomingRelease;
  readonly tracksOut: number;
  readonly numTracks: number | null;
  readonly releaseDay: Date;
  readonly newestTrackId: string | null;
};

export type DatedEntry = DatedRelease | DatedDrop;

type Stories = ReadonlyMap<string, readonly FeedStoryRow[]>;

function buildDrops(drops: readonly DropRow[], stories: Stories): readonly Drop[] {
  const releases = new Map(drops.map((drop) => [itemKey(drop.release), drop.release]));
  const built = new Map([...releases].map(([key, row]) => [key, upcomingRelease(row, stories.get(key) ?? [])]));
  return drops.flatMap((drop) => {
    const release = built.get(itemKey(drop.release));
    if (release === undefined) return [];
    const newestTrackId = drop.newestTrackId === null ? null : String(drop.newestTrackId);
    return [{ release, day: drop.day, tracksOut: drop.tracksOut, numTracks: drop.numTracks, newestTrackId }];
  });
}

/** A Monday-to-Sunday week in local time (ADR-0011), newest first. */
export type NewReleaseWeek = {
  readonly weekStart: Date;
  readonly releases: readonly DatedEntry[];
};

export type NewReleasesView = {
  /** Not out yet, nearest release date first. */
  readonly upcoming: readonly UpcomingRelease[];
  /** Newest week first; weeks with no entries are absent. */
  readonly weeks: readonly NewReleaseWeek[];
};

/** A GMT release day (`2026-09-14...`) as local midnight of that calendar date. */
export function releaseDay(value: string): Date {
  if (value.length < 10 || value.charCodeAt(4) !== 45 || value.charCodeAt(7) !== 45) return new Date(Number.NaN);
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) return new Date(Number.NaN);
  return new Date(year, month - 1, day);
}

/** Both days are GMT days; an unreadable date is not claimed to be out. */
export function isOutYet(releaseDate: string, now: Date): boolean {
  const day = Date.parse(`${releaseDate.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(day)) return false;
  return day <= Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/** A Feed Item not out yet: dated after today, or a pre-order no page has dated. */
export function notOutYet(item: Pick<FeedItem, 'releaseDate' | 'isPreorder'>, now: Date): boolean {
  return item.releaseDate === null ? item.isPreorder : !isOutYet(item.releaseDate, now);
}

export function startOfWeek(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate() - ((value.getDay() + 6) % 7));
}

/**
 * Where a Feed Item sits in the released weeks: on its release day when the feed stated it or the Release was held
 * before it, else on its anchor. A reissue whose page states a day years before its Story
 * keeps the Story's place.
 */
function placedOn(element: FeedItem): Date {
  return element.releaseDate !== null && element.onReleaseDay ? releaseDay(element.releaseDate) : new Date(element.anchorDate);
}

/**
 * A Feed Item dated ahead of its release day belongs to the band only, and so does a pre-order no page has dated yet. Catalog and bought Releases without a new-release Story sit on their release day, once.
 * A bought Release with no release day stays out. A Drop sits on its own day beside them, unless the Release's own row is on that day.
 */
function* buildNewReleases(
  elements: readonly { item: FeedItem; key: ElementSortKey }[],
  releases: readonly UpcomingReleaseRow[],
  now: Date,
  drops: readonly DropRow[],
  stories: Stories,
): Generator<void, NewReleasesView> {
  const upcoming: UpcomingRelease[] = [];
  let work = 0;
  const dated: DatedEntry[] = [];
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dateOutYet = (d: Date) => !Number.isNaN(d.getTime()) && Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) <= todayUtc;
  /** Each Release's own row by its key, and where it sits: local midnight when on its release day. */
  const drawn = new Map<string, number>();
  for (const { item: element } of elements) {
    if (++work % 64 === 0) yield;
    if (notOutYet(element, now)) continue;
    const date = placedOn(element);
    dated.push({ kind: 'release', key: `item:${element.itemType}:${element.itemId}`, date, release: withSignal(element, stories) });
    drawn.set(`${element.itemType}:${element.itemId}`, date.getTime());
  }
  for (const row of [...releases].sort(byReleaseDateAsc)) {
    if (++work % 64 === 0) yield;
    const key = itemKey(row);
    const out = dateOutYet(row.releaseDate);
    if (out && drawn.has(key)) continue;
    const release = upcomingRelease(row, stories.get(key) ?? []);
    if (!out) {
      upcoming.push(release);
      continue;
    }
    const date = releaseDay(release.releaseDate);
    dated.push({ kind: 'release', key: `upcoming:${key}`, date, release });
    drawn.set(key, date.getTime());
  }
  for (const [key, rows] of stories) {
    if (++work % 64 === 0) yield;
    if (drawn.has(key) || !rows.some((row) => row.storyType === 'purchase' && hasFan(row))) continue;
    const release = buildFeedItem(rows);
    if (release.releaseDate === null || !isOutYet(release.releaseDate, now)) continue;
    const date = releaseDay(release.releaseDate);
    dated.push({ kind: 'release', key: `bought:${key}`, date, release });
    drawn.set(key, date.getTime());
  }
  if (drops.length) yield;
  for (const drop of buildDrops(drops, stories)) {
    if (++work % 64 === 0) yield;
    const release = drop.release;
    const key = `${release.itemType}:${release.itemId}`;
    const date = releaseDay(drop.day);
    // On its release day the Release's own row stands for it; earlier Drops stay where they happened.
    if (drawn.get(key) === date.getTime()) continue;
    dated.push({
      kind: 'drop',
      key: `drop:${key}:${drop.day}`,
      date,
      release,
      tracksOut: drop.tracksOut,
      numTracks: drop.numTracks,
      releaseDay: releaseDay(release.releaseDate),
      newestTrackId: drop.newestTrackId,
    });
  }

  const buckets = new Map<number, { readonly weekStart: Date; readonly releases: DatedEntry[] }>();
  for (const placed of dated) {
    if (++work % 64 === 0) yield;
    if (Number.isNaN(placed.date.getTime())) continue;
    const weekStart = startOfWeek(placed.date);
    const bucket = buckets.get(weekStart.getTime());
    if (bucket === undefined) buckets.set(weekStart.getTime(), { weekStart, releases: [placed] });
    else bucket.releases.push(placed);
  }
  const weeks = [...buckets.values()]
    .sort((a, b) => b.weekStart.getTime() - a.weekStart.getTime())
    .map((week) => ({
      weekStart: week.weekStart,
      releases: [...week.releases].sort((a, b) => b.date.getTime() - a.date.getTime()),
    }));
  return { upcoming, weeks };
}

/** A Feed Item with the buyers, wishlisters and reviews all its Stories give, its anchor and placement kept. */
function withSignal(element: FeedItem, stories: Stories): FeedItem {
  const signal = buildSignal(stories.get(`${element.itemType}:${element.itemId}`) ?? []);
  return { ...element, buyers: signal.buyers, wishlisters: signal.wishlisters, reviews: signal.reviews };
}

export type NewReleasesInput = {
  /** Every Story of each Release the view could draw, early Track Stories already on their albums. */
  readonly stories: readonly FeedStoryRow[];
  readonly upcoming: readonly UpcomingReleaseRow[];
  readonly drops: readonly DropRow[];
  readonly now: Date;
};

/**
 * The whole view from flat rows: the new-release Feed Items are assembled and placed by their new-release Stories
 * alone, then carry the signal of every Story of theirs; each Release a named Fan bought joins
 * the weeks.
 */
export function* releaseSteps(input: NewReleasesInput): Generator<void, NewReleasesView> {
  const byItem = new Map<string, FeedStoryRow[]>();
  for (let i = 0; i < input.stories.length; i += 512) {
    addStories(byItem, input.stories.slice(i, i + 512));
    yield;
  }
  // Announcements cannot form a Fan burst (ADR-0005). Reuse the groups needed
  // for buyers, and calculate each anchor and tie-break once, between yields.
  const elements: { item: FeedItem; key: ElementSortKey }[] = [];
  let work = 0;
  for (const rows of byItem.values()) {
    if (++work % 64 === 0) yield;
    const announced = rows.filter((row) => row.storyType === 'new_release');
    if (!announced.length) continue;
    const item = buildFeedItem(announced);
    elements.push({ item, key: elementSortKey(item, 'anchor') });
  }
  elements.sort((a, b) => compareSortKeys(a.key, b.key));
  yield;
  return yield* buildNewReleases(elements, input.upcoming, input.now, input.drops, byItem);
}

/** Small inputs finish in one pass. Longer reads use the same steps between turns of the event loop. */
export function newReleasesOf(input: NewReleasesInput): NewReleasesView {
  const steps = releaseSteps(input);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
