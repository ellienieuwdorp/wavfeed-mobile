/** Resolve individual alerts against held music and present the sheet without touching the transport (ADR-0031). */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { RowRelease } from '@/components/playable';
import type { Player, PlayerActions } from '@/components/player/playerState';
import type { ReleaseTracks } from '@/domain/views';
import { firstStreamableIndex, reusable, type PlayableRelease } from '@/player/transport';
import { readTracklist, TRACK_OF_HELD_ALBUM } from '@/store/queries';

type Row = RowRelease & { bandId: string; playing: number | null };
export type Preview = { row: Row; held: ReleaseTracks | null };

export async function readPreview(db: SQLiteDatabase, key: string): Promise<Preview | null> {
  const row = await db.getFirstAsync<Row>(
    `select r.item_type as itemType, cast(r.item_id as text) as itemId, cast(r.band_id as text) as bandId,
            r.title, coalesce(p.name, r.artist_credit, '') as pageName, r.artist_credit as artistCredit, r.url as itemUrl,
            cast(r.art_id as text) as artId, r.label, r.release_date as releaseDate, r.num_streamable_tracks as playing
     from releases r left join pages p using (band_id)
     where r.item_type = ? and r.item_id = ? and not ${TRACK_OF_HELD_ALBUM} and
       (exists (select 1 from follows where band_id = r.band_id)
         or exists (select 1 from wishlist_items w where w.item_type = r.item_type and w.item_id = r.item_id))`,
    [key.slice(0, 1), Number(key.slice(2))],
  );
  if (!row) return null;
  return { row, held: await readTracklist(db, row.itemType, Number(row.itemId)) };
}

export function previewPlayer({ row, held }: Preview, release: PlayableRelease, actions: Pick<PlayerActions, 'play' | 'isPlaying'>): Player {
  const tracks = held?.tracks ?? [];
  const unplayable = held ? reusable(held) && firstStreamableIndex(tracks) === null : row.playing === 0;
  return {
    release, tracks, playing: false, bandId: row.bandId,
    index: null, starting: null, track: null, status: unplayable ? 'unplayable' : 'ready',
    canNext: false, canPrevious: false, previous() {}, next() {}, seek() {},
    play: actions.play, isPlaying: actions.isPlaying,
    toggle: () => { if (!unplayable) actions.play(release); },
    playAt: (i) => {
      const track = tracks[i];
      if (track?.streamUrl) actions.play(release, track.trackId);
    },
  };
}
