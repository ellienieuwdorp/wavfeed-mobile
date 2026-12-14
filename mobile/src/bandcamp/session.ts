/**
 * The sign-in WebView shares the jar used by `credentials: 'include'`. No call reads a Cookie header. Public calls
 * omit credentials (ADR-0018). One request goes out at a time. Presses jump the queue and skip the 500 to 1000 ms
 * gap. Follow-ups to a heart press keep the gap and precede the gather (ADR-0001, ADR-0016). Aborting withdraws a
 * waiting request or cuts it through `fetch`. Network failures return an answer kind and status without logging
 * (ADR-0003). A failed store check before dispatch rejects the request without sending it.
 */
import {
  BAND_DETAILS_ENDPOINT,
  TRALBUM_DETAILS_ENDPOINT,
  FEED_PAGE_ENDPOINT,
  FEED_UPDATES_ENDPOINT,
  type FeedPageEnvelope,
  FOLLOWING_BANDS_ENDPOINT,
  RELEASE_PAGE_ENDPOINT,
  type ReleaseKey,
  WISHLIST_ITEMS_ENDPOINT,
} from '../domain/endpoints';
import { Platform } from 'react-native';

import { catalogBandId, catalogLink } from '../domain/catalogAddress';
import { utf8Bytes } from '../domain/hash';
import { followBatch, parseFollowingBands } from '../domain/parseFollowingBands';
import { collectionPage, type CollectionPage } from './collection';
import { parseWishlistItems } from '../domain/parseWishlistItems';
import { asCount, asRecord } from '../domain/wire';
import { SAMPLE_MODE } from '../dev/sampleMode';
import { retryAfterMs } from '../lib/retryAfter';
import { readJsonAttribute } from './htmlBlob';
import {
  crumbKeyOf,
  meansAlreadyThere,
  notJsonPayload,
  readErrorText,
  readPageCrumbs,
  readReason,
  readReplayCrumb,
  refusesCrumb,
  toDetail,
  toSaid,
  MAX_CRUMB_REPLAYS,
  type WishlistCrumbSource,
  type WishlistEnd,
  type WishlistItem,
  type WishlistWire,
  type WishlistWriteKind,
  type WishlistWriteOutcome,
  wishlistHeaders,
  wishlistRequestBody,
  withholdsCrumb,
  withoutCrumbs,
} from './wishlist';
import {
  BAND_DETAILS_PATH,
  TRALBUM_DETAILS_PATH,
  type BandcampAnswer,
  type BandcampDocument,
  COLLECT_ITEM_ENDPOINT,
  COLLECT_ITEM_PATH,
  COLLECTION_ITEMS_PATH,
  COLLECTION_SUMMARY_PATH,
  CRUMBS_PAGE_ENDPOINT,
  DEFAULT_BANDCAMP_BASE_URL,
  errorOf,
  FEED_UPDATES_PATH,
  FOLLOWING_BANDS_PATH,
  FORM_CONTENT_TYPE,
  formBody,
  HTML_ACCEPT,
  type Identity,
  isFetchableTarget,
  JSON_ACCEPT,
  JSON_CONTENT_TYPE,
  LOGOUT_PATH,
  MAX_UNIX_SECONDS,
  onBandcampHost,
  originOf,
  parseJson,
  readProbe,
  refusedOrDown,
  UNCOLLECT_ITEM_ENDPOINT,
  UNCOLLECT_ITEM_PATH,
  type Wire,
  WISHLIST_ITEMS_PATH,
} from './wire';

export const PACING_MIN_MS = 500;
export const PACING_MAX_MS = 1000;
const REQUEST_TIMEOUT_MS = 30_000;

/** The sign-in WebView's own browser identity; Bandcamp refuses the wishlist write from React Native's. */
const USER_AGENT = Platform.select({
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  android: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  default: 'Mozilla/5.0 AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
});

/**
 * Release pages alone are asked for as desktop Safari on both platforms: Bandcamp serves a phone a page with no
 * `release_date` or `mod_date` in `current` and no id on a Track that is not out. The request
 * carries no cookie, so no signed-in session is ever seen under this identity.
 */
const RELEASE_PAGE_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

export const FOLLOWING_BANDS_PAGE_SIZE = 500;
export const FOLLOWING_BANDS_MAX_PAGES = 20;
export const WISHLIST_ITEMS_PAGE_SIZE = 100;
export const WISHLIST_ITEMS_MAX_PAGES = 50;

const GONE_STATUSES: readonly number[] = [404, 410];

export type FeedUpdatesPage = {
  readonly document: BandcampDocument;
  readonly entryCount: number;
  readonly oldestStoryDate: number | null;
  readonly newestStoryDate: number | null;
};

/** A paginated walk. `complete` is false when a cap or a stuck cursor ended it: additive only. */
export type ListWalk = {
  readonly pages: number;
  readonly seen: number;
  readonly complete: boolean;
};

/** Called before the next request goes out, so a failed walk keeps what it fetched. */
export type OnDocument = (document: BandcampDocument) => Promise<void>;

export type BandDetails =
  | { readonly kind: 'details'; readonly document: BandcampDocument; readonly bandDetails: unknown }
  | { readonly kind: 'gone'; readonly status: number };

export type ReleasePage =
  | { readonly kind: 'page'; readonly document: BandcampDocument }
  | { readonly kind: 'gone'; readonly status: number }
  | { readonly kind: 'unparsable' }
  | { readonly kind: 'refused' };

/** Its signal aborted before the answer arrived: never sent, or cut on the wire. */
export type Aborted = { readonly kind: 'aborted' };

/** One heart press spans any Release lookup, a crumb page and the write, including retries (ADR-0016). */
export type WishlistPress = { started: boolean };
type SendRequest = {
  readonly press?: boolean | WishlistPress;
  readonly signal?: AbortSignal;
  /** Recheck a cooldown. Null blocks the read, otherwise commit the check only if this request still goes first. */
  readonly beforeSend?: () => Promise<(() => void) | null>;
};
type PageRequest = SendRequest & { readonly putRaw?: (document: BandcampDocument) => Promise<unknown> };
type Address = string | Exclude<ReleasePage, { kind: 'page' }>;

/**
 * A crumb page read: `crumbs` is null when the page carried no readable `#js-crumbs-data` map, and `onBandcamp` says
 * the page was served from a host the jar sends the session to, the only kind whose map speaks for it.
 */
type CrumbPage =
  | {
      readonly kind: 'page';
      readonly status: number;
      readonly ok: boolean;
      readonly onBandcamp: boolean;
      readonly crumbs: Readonly<Record<string, string>> | null;
      readonly document: BandcampDocument;
    }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'refused' };

const WISHLIST_CRUMB_KEYS: readonly string[] = [crumbKeyOf(COLLECT_ITEM_PATH), crumbKeyOf(UNCOLLECT_ITEM_PATH)];

type Credentials = 'include' | 'omit';

type SendSpec = {
  readonly method?: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly credentials: Credentials;
  /** Only `fetchReleasePage` names one; every other request goes as the sign-in WebView's browser. */
  readonly userAgent?: string;
};

type Ticket = {
  readonly url: string;
  readonly spec: SendSpec;
  readonly beforeSend: SendRequest['beforeSend'];
  readonly reject: (error: unknown) => void;
  readonly priority: 'press' | 'continuation' | 'ordinary';
  readonly signal: AbortSignal | undefined;
  readonly settle: (sent: Wire | null | 'aborted') => void;
  readonly withdraw: () => void;
};

function pacingGap(): number {
  return PACING_MIN_MS + Math.floor(Math.random() * (PACING_MAX_MS - PACING_MIN_MS));
}

function nowIso(): string {
  return new Date().toISOString();
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function looksSignedOut(body: Record<string, unknown> | undefined, text: string): boolean {
  const message = typeof body?.error_message === 'string' ? body.error_message : '';
  if (message.toLowerCase().includes('must be logged in')) return true;
  return body === undefined && /<html|<!doctype/i.test(text.slice(0, 500));
}

/**
 * The page the crumb is read from: the Release's own on a bandcamp.com host, else the store's stand-in on one, since a
 * crumb is per path (ADR-0016 amendment 2026-09-28). With no stand-in held, the Release's own page, whose map reads
 * empty.
 */
function crumbPageOf(item: WishlistItem): string {
  if (onBandcampHost(item.releaseUrl)) return item.releaseUrl;
  return item.standInUrl !== null && onBandcampHost(item.standInUrl) ? item.standInUrl : item.releaseUrl;
}

function extractFollowingBands(html: string): Record<string, unknown> | null {
  const blob = asRecord(readJsonAttribute(html, 'blob', 'pagedata'));
  if (blob === undefined) return null;
  const sequence = asRecord(blob.following_bands_data) ?? asRecord(blob.following_bands);
  const cache = asRecord(asRecord(blob.item_cache)?.following_bands);
  if (sequence === undefined && cache === undefined) return null;
  return {
    ...(cache === undefined ? {} : { item_cache: { following_bands: cache } }),
    ...(sequence === undefined ? {} : { following_bands: sequence }),
  };
}

export class BandcampSession {
  private readonly baseUrl: string;
  private readonly baseOrigin: string;
  private readonly waiting: Ticket[] = [];
  private pumping = false;
  /** When a request that is not a press may next go out; `wake` ends a wait for it early. */
  private readyAt = 0;
  private wake: (() => void) | null = null;
  /**
   * The wishlist paths' crumbs as the last page read or `invalid_crumb` answer gave them, for the app's life: never
   * stored, logged or put in a Raw Document, and cleared on sign-out (ADR-0003, ADR-0016 amendment 2026-09-28).
   */
  private readonly crumbs = new Map<string, string>();

  constructor(baseUrl: string = DEFAULT_BANDCAMP_BASE_URL) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.baseOrigin = originOf(this.baseUrl) ?? DEFAULT_BANDCAMP_BASE_URL;
  }

  private send(url: string, spec: SendSpec, { signal, press, beforeSend }: SendRequest): Promise<Wire | null | 'aborted'> {
    if (signal?.aborted === true) return Promise.resolve('aborted');
    // Only the first send of a heart press skips the gap. Later steps still precede the gather.
    const continuation = typeof press === 'object' && press.started;
    if (typeof press === 'object') press.started = true;
    return new Promise((resolve, reject) => {
      const ticket: Ticket = {
        beforeSend,
        reject,
        url,
        spec,
        priority: continuation ? 'continuation' : press ? 'press' : 'ordinary',
        signal,
        settle: resolve,
        withdraw: () => {
          this.remove(ticket);
          resolve('aborted');
          this.wake?.();
        },
      };
      signal?.addEventListener('abort', ticket.withdraw);
      this.waiting.push(ticket);
      if (ticket.priority === 'press') this.wake?.();
      if (!this.pumping) void this.pump();
    });
  }

  /** Outside playback, a withdrawn request reads as one nobody answered. */
  private async ask(url: string, spec: SendSpec, request: SendRequest): Promise<Wire | null> {
    const wire = await this.send(url, spec, request);
    return wire === 'aborted' ? null : wire;
  }

  private next(): Ticket | undefined {
    return this.waiting.find((waiting) => waiting.priority === 'press')
      ?? this.waiting.find((waiting) => waiting.priority === 'continuation')
      ?? this.waiting[0];
  }

  private remove(ticket: Ticket): void {
    const index = this.waiting.indexOf(ticket);
    if (index >= 0) this.waiting.splice(index, 1);
    ticket.signal?.removeEventListener('abort', ticket.withdraw);
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    try {
      for (;;) {
        const ticket = this.next();
        if (ticket === undefined) return;
        // Never further off than a gap, or a clock set back would hold every request until it caught up.
        this.readyAt = Math.min(this.readyAt, Date.now() + PACING_MAX_MS);
        const wait = this.readyAt - Date.now();
        if (ticket.priority !== 'press' && wait > 0) {
          await this.nap(wait);
          continue;
        }
        if (ticket.beforeSend) {
          try {
            const commit = await ticket.beforeSend();
            // The request may have been withdrawn or overtaken during the store read.
            if (this.next() !== ticket) continue;
            if (!commit) {
              ticket.withdraw();
              continue;
            }
            commit();
          } catch (error) {
            this.remove(ticket);
            ticket.reject(error);
            continue;
          }
        }
        this.remove(ticket);
        ticket.settle(await this.sendNow(ticket.url, ticket.spec, ticket.signal));
      }
    } finally {
      this.pumping = false;
    }
  }

  private nap(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wake = done;
    });
  }

  private async sendNow(url: string, spec: SendSpec, signal: AbortSignal | undefined): Promise<Wire | null | 'aborted'> {
    // The rig's sample Fan and items never reach Bandcamp: every call answers as unreachable (ADR-0001, ADR-0016); the
    // literal `__DEV__` folds the check out of a release bundle (review ARCH-5).
    if (__DEV__ && SAMPLE_MODE) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const cut = (): void => controller.abort();
    signal?.addEventListener('abort', cut);
    try {
      const response = await fetch(url, {
        method: spec.method ?? 'GET',
        headers: { ...spec.headers, 'User-Agent': spec.userAgent ?? USER_AGENT },
        body: spec.body,
        credentials: spec.credentials,
        signal: controller.signal,
      });
      const text = await response.text();
      return {
        status: response.status,
        ok: response.ok,
        contentType: (response.headers.get('content-type') ?? '').toLowerCase(),
        url: response.url,
        text,
        retryAfterMs: retryAfterMs(response.headers.get('retry-after'), Date.now()),
      };
    } catch {
      return signal?.aborted === true ? 'aborted' : null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cut);
      this.readyAt = Date.now() + pacingGap();
    }
  }

  async probeIdentity(request: SendRequest = {}): Promise<BandcampAnswer<Identity>> {
    const wire = await this.ask(`${this.baseUrl}${COLLECTION_SUMMARY_PATH}`, {
      headers: { Accept: JSON_ACCEPT },
      credentials: 'include',
    }, request);
    return readProbe(wire);
  }

  /**
   * The dash feed only regenerates when the feed page is visited. The signed-in page carries the session's crumbs and
   * nothing reads it, so it lands as an extract of its URL, status and UTF-8 byte length (ADR-0004 amendment 2026-09-29).
   */
  async pokeFeedPage(username: string, signal?: AbortSignal): Promise<BandcampAnswer<BandcampDocument>> {
    const url = `${this.baseUrl}/${encodeURIComponent(username)}/feed`;
    const fetchedAt = nowIso();
    const wire = await this.ask(url, { headers: { Accept: HTML_ACCEPT }, credentials: 'include' }, { signal });
    if (wire === null) return { kind: 'unreachable' };
    if (!wire.ok) return errorOf(wire);
    const payload: FeedPageEnvelope = { url, status: wire.status, bytes: utf8Bytes(wire.text).length };
    return { kind: 'ok', value: { endpoint: FEED_PAGE_ENDPOINT, payload, fetchedAt } };
  }

  async fetchFeedUpdates(fanId: number, olderThan: number, signal?: AbortSignal): Promise<BandcampAnswer<FeedUpdatesPage>> {
    if (!Number.isFinite(olderThan) || olderThan <= 0 || olderThan >= MAX_UNIX_SECONDS) {
      return { kind: 'error', status: 0 };
    }
    const fetchedAt = nowIso();
    const wire = await this.ask(`${this.baseUrl}${FEED_UPDATES_PATH}`, {
      method: 'POST',
      headers: { Accept: JSON_ACCEPT, 'Content-Type': FORM_CONTENT_TYPE },
      body: formBody({ fan_id: String(fanId), older_than: String(Math.floor(olderThan)) }),
      credentials: 'include',
    }, { signal });
    if (wire === null) return { kind: 'unreachable' };
    if (!wire.ok) return errorOf(wire);
    // Not JSON reads as signed out, as a dead session's 400 reads as an error; the turn asks the probe.
    if (!wire.contentType.includes('json')) return { kind: 'logged_out' };

    const payload = parseJson(wire.text);
    const stories = asRecord(asRecord(payload)?.stories);
    if (stories === undefined || !Array.isArray(stories.entries)) return { kind: 'error', status: wire.status };
    return {
      kind: 'ok',
      value: {
        document: { endpoint: FEED_UPDATES_ENDPOINT, payload, fetchedAt },
        entryCount: stories.entries.length,
        oldestStoryDate: finiteNumber(stories.oldest_story_date),
        newestStoryDate: finiteNumber(stories.newest_story_date),
      },
    };
  }

  /** The follow page's embedded batch, then the continuation; public, so no credentials (ADR-0017). */
  async fetchFollowingBands(
    fanId: number,
    username: string,
    onDocument: OnDocument,
    signal?: AbortSignal,
    canContinue?: () => boolean,
  ): Promise<BandcampAnswer<ListWalk>> {
    const snapshotStartedAt = nowIso();
    const pageUrl = `${this.baseUrl}/${encodeURIComponent(username)}/following/artists_and_labels`;
    const fetchedAt = nowIso();
    const first = await this.ask(pageUrl, { headers: { Accept: HTML_ACCEPT }, credentials: 'omit' }, { signal });
    if (first === null) return { kind: 'unreachable' };
    if (!first.ok) return { kind: 'error', status: first.status };
    const followingBands = extractFollowingBands(first.text);
    if (followingBands === null) return { kind: 'error', status: first.status };

    const sequence = asRecord(followingBands.following_bands);
    const itemCount = asCount(sequence?.item_count);
    let token = typeof sequence?.last_token === 'string' ? sequence.last_token : null;
    const cache = asRecord(asRecord(followingBands.item_cache)?.following_bands);
    const firstPage = {
      fanId, page: 1, snapshotStartedAt, followingBands,
      snapshotPage: { number: 1, inputToken: null, nextToken: Object.keys(cache ?? {}).length === itemCount ? null : token },
    };
    await onDocument({ endpoint: FOLLOWING_BANDS_ENDPOINT, payload: firstPage, fetchedAt });
    if (cache === undefined || itemCount === undefined) return { kind: 'error', status: first.status };
    const batch = parseFollowingBands(firstPage);
    if (batch.skipped.unparsable > 0) return { kind: 'error', status: first.status };
    const ids = new Set(batch.bandIds);
    let complete = batch.terminal;
    let pages = 1;

    for (let page = 2; page <= FOLLOWING_BANDS_MAX_PAGES && !complete && token !== null; page += 1) {
      if (canContinue && !canContinue()) break;
      const request = { fan_id: fanId, older_than_token: token, count: FOLLOWING_BANDS_PAGE_SIZE };
      const pageFetchedAt = nowIso();
      const wire = await this.ask(`${this.baseUrl}${FOLLOWING_BANDS_PATH}`, {
        method: 'POST',
        headers: { Accept: JSON_ACCEPT, 'Content-Type': JSON_CONTENT_TYPE },
        body: JSON.stringify(request),
        credentials: 'omit',
      }, { signal });
      if (wire === null) return { kind: 'unreachable' };
      if (!wire.ok) return { kind: 'error', status: wire.status };
      const body = asRecord(parseJson(wire.text));
      if (body === undefined) return { kind: 'error', status: wire.status };
      const payload = {
        fanId, page, snapshotStartedAt, followingBands: body, expectedCount: itemCount,
        snapshotPage: { number: page, inputToken: token, nextToken: body.more_available === false ? null : body.last_token ?? null },
      };
      await onDocument({ endpoint: FOLLOWING_BANDS_ENDPOINT, payload, fetchedAt: pageFetchedAt });
      if (followBatch(body)?.kind !== 'list') return { kind: 'error', status: wire.status };
      const parsed = parseFollowingBands(payload);
      for (const id of parsed.bandIds) ids.add(id);
      pages += 1;
      if (parsed.skipped.unparsable > 0) break;
      complete = parsed.terminal && ids.size === itemCount;
      if (body.more_available !== true) break;
      const next = typeof body.last_token === 'string' ? body.last_token : null;
      if (next === null || next === token) break;
      token = next;
    }
    return { kind: 'ok', value: { pages, seen: ids.size, complete } };
  }

  async fetchCollectionPage(fanId: number, cursor: string | null, signal?: AbortSignal): Promise<BandcampAnswer<CollectionPage>> {
    const token = cursor ?? `${Math.floor(Date.now() / 1000)}::a::`;
    const wire = await this.ask(`${this.baseUrl}${COLLECTION_ITEMS_PATH}`, {
      method: 'POST',
      headers: { Accept: JSON_ACCEPT, 'Content-Type': JSON_CONTENT_TYPE },
      body: JSON.stringify({ fan_id: fanId, older_than_token: token, count: 250 }),
      credentials: 'include',
    }, { signal });
    if (!wire) return { kind: 'unreachable' };
    if (!wire.ok) return errorOf(wire);
    const page = collectionPage(fanId, token, parseJson(wire.text));
    return page ? { kind: 'ok', value: page } : errorOf(wire);
  }

  async fetchWishlistItems(fanId: number, onDocument: OnDocument, signal?: AbortSignal, canContinue?: () => boolean): Promise<BandcampAnswer<ListWalk>> {
    const startedAt = new Date();
    const snapshotStartedAt = startedAt.toISOString();
    const url = `${this.baseUrl}${WISHLIST_ITEMS_PATH}`;
    let token = `${Math.floor(startedAt.getTime() / 1000)}::a::`;
    let seen = 0;
    let pages = 0;

    for (let page = 0; page < WISHLIST_ITEMS_MAX_PAGES; page += 1) {
      if (page > 0 && canContinue && !canContinue()) break;
      const request = { fan_id: fanId, older_than_token: token, count: WISHLIST_ITEMS_PAGE_SIZE };
      const fetchedAt = nowIso();
      const wire = await this.ask(url, {
        method: 'POST',
        headers: { Accept: JSON_ACCEPT, 'Content-Type': JSON_CONTENT_TYPE },
        body: JSON.stringify(request),
        credentials: 'include',
      }, { signal });
      if (wire === null) return { kind: 'unreachable' };
      if (refusedOrDown(wire.status)) return { kind: 'error', status: wire.status };
      const body = asRecord(parseJson(wire.text));
      // Status is not the question: a signed-out answer is an error envelope under an HTTP 200.
      if (looksSignedOut(body, wire.text)) return { kind: 'logged_out' };
      if (body === undefined || !Array.isArray(body.items)) return { kind: 'error', status: wire.status };

      const payload = {
        url, snapshot_started_at: snapshotStartedAt, request, response: body,
        snapshotPage: { number: page + 1, inputToken: token, nextToken: body.more_available === false ? null : body.last_token ?? null },
      };
      await onDocument({ endpoint: WISHLIST_ITEMS_ENDPOINT, payload, fetchedAt });
      pages += 1;
      seen += body.items.length;
      if (parseWishlistItems(payload).skipped.unparsable > 0) break;
      // An empty page with more_available is not the end: gifts are filtered server-side.
      if (body.more_available !== true) return { kind: 'ok', value: { pages, seen, complete: body.more_available === false } };
      const next = typeof body.last_token === 'string' ? body.last_token : null;
      if (next === null || next === token) break;
      token = next;
    }
    return { kind: 'ok', value: { pages, seen, complete: false } };
  }

  async fetchBandDetails(bandId: number, request: SendRequest = {}): Promise<BandcampAnswer<BandDetails>> {
    const fetchedAt = nowIso();
    const wire = await this.ask(`${this.baseUrl}${BAND_DETAILS_PATH}?band_id=${bandId}`, {
      headers: { Accept: JSON_ACCEPT },
      credentials: 'omit',
    }, request);
    if (wire === null) return { kind: 'unreachable' };
    if (GONE_STATUSES.includes(wire.status)) return { kind: 'ok', value: { kind: 'gone', status: wire.status } };
    if (!wire.ok) return errorOf(wire);
    const bandDetails = asRecord(parseJson(wire.text));
    if (bandDetails === undefined) return { kind: 'error', status: wire.status };
    return {
      kind: 'ok',
      value: {
        kind: 'details',
        bandDetails,
        document: { endpoint: BAND_DETAILS_ENDPOINT, payload: { bandId, bandDetails }, fetchedAt },
      },
    };
  }

  /** A catalog row has ids but no link. Store the public answer before following its link, even when the next request fails. */
  async resolveReleaseLink(address: string, key: ReleaseKey, request: PageRequest): Promise<BandcampAnswer<Address> | Aborted> {
    const bandId = catalogBandId(address);
    if (bandId === null) return { kind: 'ok', value: address };
    if (!request.putRaw) return { kind: 'ok', value: { kind: 'refused' } };
    const query = `band_id=${bandId}&tralbum_id=${key.itemId}&tralbum_type=${key.itemType}`;
    const wire = await this.send(`${this.baseUrl}${TRALBUM_DETAILS_PATH}?${query}`, { headers: { Accept: JSON_ACCEPT }, credentials: 'omit' }, request);
    if (wire === 'aborted') return { kind: 'aborted' };
    if (wire === null) return { kind: 'unreachable' };
    if (GONE_STATUSES.includes(wire.status)) return { kind: 'ok', value: { kind: 'gone', status: wire.status } };
    if (!wire.ok) return errorOf(wire);
    const payload = { ...key, bandId, details: parseJson(wire.text) };
    await request.putRaw({ endpoint: TRALBUM_DETAILS_ENDPOINT, fetchedAt: nowIso(), payload });
    const link = catalogLink(payload);
    if (!link) return { kind: 'ok', value: { kind: 'unparsable' } };
    return { kind: 'ok', value: link.url };
  }

  /** The page's two Bandcamp-authored blobs, keyed by the Release it was fetched for. */
  async fetchReleasePage(itemUrl: string, key: ReleaseKey, request: PageRequest): Promise<BandcampAnswer<ReleasePage> | Aborted>;
  async fetchReleasePage(itemUrl: string, key: ReleaseKey): Promise<BandcampAnswer<ReleasePage>>;
  async fetchReleasePage(address: string, key: ReleaseKey, request: PageRequest = {}): Promise<BandcampAnswer<ReleasePage> | Aborted> {
    const resolved = await this.resolveReleaseLink(address, key, request);
    if (resolved.kind !== 'ok') return resolved;
    const itemUrl = resolved.value;
    if (typeof itemUrl !== 'string') return { kind: 'ok', value: itemUrl };
    if (!isFetchableTarget(itemUrl, this.baseOrigin)) return { kind: 'ok', value: { kind: 'refused' } };
    const fetchedAt = nowIso();
    const spec: SendSpec = { headers: { Accept: HTML_ACCEPT }, credentials: 'omit', userAgent: RELEASE_PAGE_USER_AGENT };
    const wire = await this.send(itemUrl, spec, request);
    if (wire === 'aborted') return { kind: 'aborted' };
    if (wire === null) return { kind: 'unreachable' };
    // The platform follows redirects itself, so the hop is checked after the fact and its body dropped.
    if (wire.url !== '' && !isFetchableTarget(wire.url, this.baseOrigin)) {
      return { kind: 'ok', value: { kind: 'refused' } };
    }
    if (GONE_STATUSES.includes(wire.status)) return { kind: 'ok', value: { kind: 'gone', status: wire.status } };
    if (!wire.ok) return errorOf(wire);

    const tralbum = readJsonAttribute(wire.text, 'tralbum');
    if (tralbum === undefined || tralbum === null) return { kind: 'ok', value: { kind: 'unparsable' } };
    const band = readJsonAttribute(wire.text, 'band') ?? null;
    return {
      kind: 'ok',
      value: {
        kind: 'page',
        document: {
          endpoint: RELEASE_PAGE_ENDPOINT,
          payload: { itemType: key.itemType, itemId: key.itemId, itemUrl, tralbum, band },
          fetchedAt,
        },
      },
    };
  }

  /**
   * The iOS WebView copies cookies it gains into the app's jar, never ones it loses: this clears the app's. Only a 2xx
   * or an unfollowed 3xx is the logout page answering; no answer, a 4xx such as an edge's 403 or 429, or a 5xx leaves
   * the session in the jar, which is `unreachable`, and Settings keeps the phone signed in (review REL-3). The rig's
   * sample Fan holds no session, so its sign-out is `ok`.
   */
  async signOut(): Promise<'ok' | 'unreachable'> {
    this.crumbs.clear();
    if (SAMPLE_MODE) return 'ok';
    const wire = await this.ask(`${this.baseUrl}${LOGOUT_PATH}`, { headers: { Accept: HTML_ACCEPT }, credentials: 'include' }, { press: true });
    const answered = wire !== null && (wire.ok || (wire.status >= 300 && wire.status < 400));
    return answered ? 'ok' : 'unreachable';
  }

  collectItem(item: WishlistItem, press: WishlistPress = { started: false }): Promise<WishlistWriteOutcome> {
    return this.writeWishlist('add', item, press);
  }

  uncollectItem(item: WishlistItem, press: WishlistPress = { started: false }): Promise<WishlistWriteOutcome> {
    return this.writeWishlist('remove', item, press);
  }

  /**
   * A Release page with the jar's session attached, as the site's heart has it loaded: the crumb map in its `<head>` is
   * read and the page itself is dropped. The target guard runs before and after redirects, as for `fetchReleasePage`;
   * a custom domain passes it but gets no Bandcamp cookie from the jar, so the host it was served from is kept too.
   */
  private async readCrumbPage(url: string, press: WishlistPress): Promise<CrumbPage> {
    if (!isFetchableTarget(url, this.baseOrigin)) return { kind: 'refused' };
    const fetchedAt = nowIso();
    const wire = await this.ask(url, { headers: { Accept: HTML_ACCEPT }, credentials: 'include' }, { press });
    if (wire === null) return { kind: 'unreachable' };
    if (wire.url !== '' && !isFetchableTarget(wire.url, this.baseOrigin)) return { kind: 'refused' };
    const crumbs = wire.ok ? (readPageCrumbs(wire.text) ?? null) : null;
    const paths = crumbs === null ? null : Object.keys(crumbs);
    return {
      kind: 'page',
      status: wire.status,
      ok: wire.ok,
      onBandcamp: onBandcampHost(wire.url === '' ? url : wire.url),
      crumbs,
      document: { endpoint: CRUMBS_PAGE_ENDPOINT, payload: { url, status: wire.status, paths }, fetchedAt },
    };
  }

  /**
   * A bandcamp.com page's map is the truth for the wishlist keys: a key it lacks is forgotten, so a signed-out page
   * empties both. A page off bandcamp.com never reaches here.
   */
  private keepCrumbs(crumbs: Readonly<Record<string, string>> | null) {
    for (const key of WISHLIST_CRUMB_KEYS) {
      const crumb = crumbs?.[key];
      if (crumb === undefined) this.crumbs.delete(key);
      else this.crumbs.set(key, crumb);
    }
  }

  /**
   * The site's own heart (ADR-0016, amended 2026-09-28): the path's crumb from memory or `crumbPageOf`'s page, then the
   * write. A refused crumb is replayed with the fresh one the answer carries, else after one page read, at most
   * `MAX_CRUMB_REPLAYS` times; a page with no crumb goes to the probe, so signed out reads as signed out. Every crumb
   * the press sees is cut out of what it returns.
   */
  private async writeWishlist(action: WishlistWriteKind, item: WishlistItem, press: WishlistPress): Promise<WishlistWriteOutcome> {
    // The rig answers the two writes itself, with no request (dev/sampleWishlist.ts); the literal `__DEV__` folds the
    // branch and its require out of a release bundle (review ARCH-5).
    if (__DEV__ && SAMPLE_MODE) {
      const rig: typeof import('../dev/sampleWishlist') = require('../dev/sampleWishlist');
      const answer = await rig.sampleWishlistWrite();
      if (answer !== null) return answer;
    }
    const path = action === 'add' ? COLLECT_ITEM_PATH : UNCOLLECT_ITEM_PATH;
    const endpoint = action === 'add' ? COLLECT_ITEM_ENDPOINT : UNCOLLECT_ITEM_ENDPOINT;
    const key = crumbKeyOf(path);
    const url = `${this.baseUrl}${path}`;
    const headers = wishlistHeaders(JSON_ACCEPT, this.baseOrigin);
    const documents: BandcampDocument[] = [];
    const seenCrumbs = new Set<string>();
    let crumb = this.crumbs.get(key) ?? null;
    let source: WishlistCrumbSource = crumb === null ? 'none' : 'cached';
    let writes = 0;
    let pages = 0;
    let pageStatus: number | null = null;
    let status: number | null = null;
    let answer: WishlistWire['answer'] = null;
    let said: string | null = null;
    let redirected = false;
    const seen = (end: WishlistEnd): WishlistWire => ({
      status,
      requests: writes,
      answer,
      end,
      said,
      redirected,
      crumb: source,
      pages,
      pageStatus,
    });
    const rejected = (end: WishlistEnd, detail: string, reason: string | null = null): WishlistWriteOutcome => ({
      ok: false,
      failure: 'bandcamp_rejected',
      detail,
      reason,
      wire: seen(end),
      documents,
    });
    const unreachable = (end: WishlistEnd, detail: string): WishlistWriteOutcome => ({
      ok: false,
      failure: 'bandcamp_unreachable',
      detail,
      reason: null,
      wire: seen(end),
      documents,
    });
    // The path's crumb off the page into memory, or the outcome that ends the press without one.
    const readPage = async (): Promise<string | WishlistWriteOutcome> => {
      pages += 1;
      const page = await this.readCrumbPage(crumbPageOf(item), press);
      if (page.kind === 'unreachable') return unreachable('page_no_answer', 'the release page did not come back');
      if (page.kind === 'refused') return rejected('page_refused', 'the release page is not an address to fetch');
      documents.push(page.document);
      pageStatus = page.status;
      if (page.status >= 500 || page.status === 429) return unreachable('page_status', `release page HTTP ${page.status}`);
      if (!page.ok) return rejected('page_status', `release page HTTP ${page.status}`);
      for (const value of Object.values(page.crumbs ?? {})) seenCrumbs.add(value);
      if (page.onBandcamp) this.keepCrumbs(page.crumbs);
      const fresh = this.crumbs.get(key);
      if (fresh !== undefined) return fresh;
      const end = !page.onBandcamp ? 'page_off_bandcamp' : page.crumbs === null ? 'no_crumb_map' : 'no_page_crumb';
      return await this.classifyByProbe(press, documents, seen(end), `the release page carried no ${key} crumb`);
    };

    if (crumb === null) {
      const read = await readPage();
      if (typeof read !== 'string') return read;
      crumb = read;
      source = 'fetched';
    }
    for (let attempt = 0; attempt <= MAX_CRUMB_REPLAYS; attempt += 1) {
      const fetchedAt = nowIso();
      seenCrumbs.add(crumb);
      const wire = await this.ask(url, {
        method: 'POST',
        headers,
        body: wishlistRequestBody(item, crumb),
        credentials: 'include',
      }, { press });
      if (wire === null) return unreachable('no_answer', 'the request did not come back');
      const parsed = parseJson(wire.text);
      const body = asRecord(parsed);
      const isHtml = wire.contentType.includes('html');
      status = wire.status;
      redirected = redirected || (wire.url !== '' && wire.url !== url);
      answer = body !== undefined ? 'json' : isHtml ? 'html' : 'text';
      const errorText = body === undefined ? undefined : readErrorText(body);
      said = toSaid(body);
      writes += 1;
      const replay = readReplayCrumb(wire.status, body);
      if (replay !== null) seenCrumbs.add(replay);
      const payload = body === undefined ? notJsonPayload(wire.text, isHtml) : parsed;
      documents.push({ endpoint, payload: withoutCrumbs(payload, seenCrumbs), fetchedAt });

      if (replay !== null) this.crumbs.set(key, replay);
      if (replay !== null && attempt < MAX_CRUMB_REPLAYS) {
        crumb = replay;
        continue;
      }
      if (replay !== null) return rejected('crumb_replays_spent', 'invalid_crumb');
      // Read before the status: the crash envelope naming the crumb is a refusal to recover from, whatever its code.
      if (refusesCrumb(body)) {
        this.crumbs.delete(key);
        if (pages === 0 && attempt < MAX_CRUMB_REPLAYS) {
          const read = await readPage();
          if (typeof read !== 'string') return read;
          crumb = read;
          continue;
        }
        return withholdsCrumb(body)
          ? rejected('crumb_withheld', 'invalid_crumb, with no crumb to replay')
          : rejected('crumb_refused', toDetail(errorText ?? 'crumb refused'), readReason(body));
      }
      if (wire.status >= 500 || wire.status === 429) return unreachable('server_status', `HTTP ${wire.status}`);
      if (body === undefined || wire.status === 401) {
        return await this.classifyByProbe(
          press, documents,
          seen(body === undefined ? 'not_json' : 'http_401'),
          `HTTP ${wire.status}, non-JSON body`,
        );
      }
      if (body.ok === true) return { ok: true, alreadyThere: false, wire: seen('ok'), documents };
      // A crash envelope's `exception` is Bandcamp talking to itself, so its words never read as "already there".
      const crashed = typeof body.exception === 'string' && errorText === body.exception;
      if (errorText !== undefined && !crashed && meansAlreadyThere(errorText, action)) {
        return { ok: true, alreadyThere: true, wire: seen('already_there'), documents };
      }
      return errorText === undefined
        ? rejected('no_ok_field', `HTTP ${wire.status}, a JSON body with neither ok nor an error in it`)
        : rejected('error_text', toDetail(errorText), readReason(body));
    }
    return rejected('crumb_replays_spent', 'invalid_crumb');
  }

  /** A login page, a bare 401 or a page with no crumb could mean signed out or Bandcamp being strange; the probe decides. */
  private async classifyByProbe(
    press: WishlistPress,
    documents: readonly BandcampDocument[],
    wire: WishlistWire,
    signedInDetail: string,
  ): Promise<WishlistWriteOutcome> {
    const probe = await this.probeIdentity({ press });
    if (probe.kind === 'logged_out') {
      const detail = 'Bandcamp is not signed in on this device';
      return { ok: false, failure: 'logged_out', detail, reason: null, wire, documents };
    }
    if (probe.kind === 'ok') {
      return { ok: false, failure: 'bandcamp_rejected', detail: signedInDetail, reason: null, wire, documents };
    }
    return {
      ok: false,
      failure: 'bandcamp_unreachable',
      detail: `${signedInDetail}, and the sign-in check could not be completed`,
      reason: null,
      wire,
      documents,
    };
  }
}
