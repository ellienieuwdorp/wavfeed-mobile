/**
 * The pure half of the player (DESIGN-UI section 10, ADR-0015): what a press on a row hands over, where the
 * transport may go inside one Release, what play does and says in each state, and
 * the tracklist a play starts from. The tracklist comes off the newest stored release page while that page is young
 * enough, else a fresh page fetch, sent as a press, that lands as a Raw Document before it is read back (ADR-0004); the
 * play does not wait for the Projection to fold it, and draws the held tracklist meanwhile (ADR-0015 amended
 * 2026-12-01). No cookie goes near it: the page fetch is public.
 */
import type { AudioMetadata } from 'expo-audio';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { BandcampSession } from '@/bandcamp/session';
import type { BandcampDocument } from '@/bandcamp/wire';
import type { Track, ReleaseTracks } from '@/domain/views';
import type { ItemType } from '@/domain/types';
import { readTracklist } from '@/store/queries';

import { playerCopy } from './copy';

export type PlayableRelease = {
  itemType: 'album' | 'track';
  itemId: string;
  title: string;
  artist: string;
  url: string;
  artUrl: string | null;
  hue: number;
  /** The label as the row that pressed play held it; null is self-released, absent is not known. */
  label?: string | null | undefined;
  /** The release day as the row held it, an ISO string read with `releaseDay`; absent or null is not known. */
  releaseDate?: string | null | undefined;
};

export type PlayerStatus = 'idle' | 'loading' | 'ready' | 'unplayable' | 'error';

/** The line under the title: the Page, or the note when nothing can play (DESIGN-UI section 10). */
export function playerNote(player: { readonly status: PlayerStatus }): string | null {
  if (player.status === 'unplayable') return playerCopy.unplayable;
  if (player.status === 'error') return playerCopy.error;
  return null;
}

/**
 * What a press on the player's play does (VIS-5): a loaded Release toggles, and a failed load or a stream that died
 * asks again, as a press on the art does; a Release with no preview, a loading one and an empty player take no press.
 */
export function playPress(status: PlayerStatus): 'toggle' | 'retry' | null {
  if (status === 'ready') return 'toggle';
  if (status === 'error') return 'retry';
  return null;
}

export type TransportDeps = {
  readonly db: SQLiteDatabase;
  readonly session: Pick<BandcampSession, 'fetchReleasePage'>;
  readonly putRawFoldLater: (doc: BandcampDocument) => Promise<{ deduped: boolean }>;
};

/** ADR-0015: a stored page is reused under 18 hours old, which leaves at least 6 hours of signature on its URLs. */
export const TRACKLIST_REUSE_MS = 18 * 60 * 60_000;

/** Reads the first letter, so a caller still handing over the store's own 'a' or 't' keys the same item. */
export function storeItemType(itemType: PlayableRelease['itemType']): ItemType {
  return itemType.charAt(0) === 'a' ? 'a' : 't';
}

export function isSameRelease(a: PlayableRelease, b: PlayableRelease): boolean {
  return a.itemType === b.itemType && a.itemId === b.itemId;
}

export function isStreamable(track: Track): boolean {
  return track.streamUrl !== null;
}

export function firstStreamableIndex(tracks: readonly Track[]): number | null {
  const index = tracks.findIndex(isStreamable);
  return index === -1 ? null : index;
}

export function nextStreamableIndex(tracks: readonly Track[], from: number): number | null {
  for (let index = from + 1; index < tracks.length; index += 1) {
    const track = tracks[index];
    if (track !== undefined && isStreamable(track)) return index;
  }
  return null;
}

export function previousStreamableIndex(tracks: readonly Track[], from: number): number | null {
  for (let index = Math.min(from, tracks.length) - 1; index >= 0; index -= 1) {
    const track = tracks[index];
    if (track !== undefined && isStreamable(track)) return index;
  }
  return null;
}

function youngerThan(tracklist: ReleaseTracks, ms: number): boolean {
  return Date.now() - Date.parse(tracklist.fetchedAt) < ms;
}

function storeKey(release: PlayableRelease): { readonly itemType: ItemType; readonly itemId: number } | null {
  const itemId = Number(release.itemId);
  return Number.isSafeInteger(itemId) ? { itemType: storeItemType(release.itemType), itemId } : null;
}

/** The tracklist off the newest stored release page, whatever its age; null when none is held. */
export async function readHeldTracklist(deps: TransportDeps, release: PlayableRelease): Promise<ReleaseTracks | null> {
  const key = storeKey(release);
  return key === null ? null : readTracklist(deps.db, key.itemType, key.itemId);
}

/** The page fetched now as a press, stored verbatim and read back (ADR-0004); null when no page came, or `aborted`. */
export async function fetchTracklist(
  deps: TransportDeps,
  release: PlayableRelease,
  signal: AbortSignal | undefined,
): Promise<ReleaseTracks | null | 'aborted'> {
  const key = storeKey(release);
  if (key === null) return null;
  const answer = await deps.session.fetchReleasePage(release.url, key, { press: true, signal, putRaw: deps.putRawFoldLater });
  if (answer.kind === 'aborted') return 'aborted';
  if (answer.kind !== 'ok' || answer.value.kind !== 'page') return null;
  await deps.putRawFoldLater(answer.value.document);
  return readTracklist(deps.db, key.itemType, key.itemId);
}

/** ADR-0015: whether a play may start off this stored page without reading it afresh. */
export function reusable(held: ReleaseTracks): boolean {
  return youngerThan(held, TRACKLIST_REUSE_MS);
}

/** The page read afresh; when no page comes, the held one while its URLs live (ADR-0015), else null. */
export async function freshTracklist(
  deps: TransportDeps,
  release: PlayableRelease,
  held: ReleaseTracks | null,
  signal?: AbortSignal,
): Promise<ReleaseTracks | null> {
  const fetched = await fetchTracklist(deps, release, signal);
  if (fetched !== null && fetched !== 'aborted') return fetched;
  return held !== null && Date.now() < Date.parse(held.expiresAt) ? held : null;
}

/** DESIGN-UI section 10: the asked-for Track when the held page names it, else the first it streams. */
export function startingIndex(tracks: readonly Track[], wantedTrackId: string | null): number | null {
  const named = wantedTrackId === null ? -1 : tracks.findIndex((track) => track.trackId === wantedTrackId);
  return named === -1 ? firstStreamableIndex(tracks) : named;
}

/** The Track the title lines, the seek line and the marked row name: the one in the transport, else the starting one. */
export function shownTrack(player: { readonly track: Track | null; readonly tracks: readonly Track[]; readonly starting: number | null }): Track | null {
  if (player.track !== null) return player.track;
  return player.starting === null ? null : (player.tracks[player.starting] ?? null);
}

export function lockScreenMetadata(release: PlayableRelease, track: Track): AudioMetadata {
  return {
    title: track.title,
    artist: release.artist,
    albumTitle: release.title,
    ...(release.artUrl === null ? {} : { artworkUrl: release.artUrl }),
  };
}
