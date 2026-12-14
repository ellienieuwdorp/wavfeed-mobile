/** Release lists hand FlatList just the keys. Passing the whole history through each native scroll
 * wrapper also makes React's development profiler walk every nested buyer and tag on each refresh. */
import type { FanRef } from '@/domain/views';
import type { RowRelease } from './playable';

export function keyedRows<T extends { key: string }, R>(rows: readonly T[], render: (at: { item: T; index: number }) => R) {
  return {
    data: rows.map((row) => row.key),
    keyExtractor: (key: string) => key,
    renderItem: ({ index }: { index: number }) => {
      const item = rows[index];
      return item === undefined ? null : render({ item, index });
    },
  };
}

export type RowProps = {
  release: RowRelease;
  /** The eyebrow, "13 Oct" from onDayPhrase, in the full Upcoming list only; null in the released weeks. */
  day: string | null;
  /** The day as the label says it: "Wed 7" from dayLabel, "out Tue 13 Oct" with its weekday. */
  heardDay: string;
  /** The Tracks of a Drop or an Upcoming Release that play, and how many it has: the "1/4" badge on the art's corner. */
  tracksOut?: number | null;
  numTracks?: number | null;
  /** The people you follow who bought it, as the faces. */
  buyers: readonly FanRef[];
  /** The Track a press starts at; the first that streams when absent. */
  from?: string | null;
  /** The iOS hairline under the row; false above a week head or anything else that is not a row. */
  rule: boolean;
};

// A fold rebuilds Release objects even when the words, actions and faces of this row all stayed the same.
export function sameRow(a: RowProps, b: RowProps): boolean {
  const x = a.release;
  const y = b.release;
  return a.rule === b.rule && a.day === b.day && a.heardDay === b.heardDay && a.from === b.from &&
    a.tracksOut === b.tracksOut && a.numTracks === b.numTracks &&
    (x === y || (x.itemType === y.itemType && x.itemId === y.itemId && x.title === y.title &&
      x.pageName === y.pageName && x.artistCredit === y.artistCredit && x.label === y.label &&
      x.releaseDate === y.releaseDate && x.artId === y.artId && x.itemUrl === y.itemUrl &&
      ('bandId' in x ? 'bandId' in y && x.bandId === y.bandId : !('bandId' in y)))) &&
    (a.buyers === b.buyers || (a.buyers.length === b.buyers.length && a.buyers.every((fan, i) => {
      const other = b.buyers[i];
      return fan.fanId === other?.fanId && fan.name === other.name && fan.username === other.username && fan.imageId === other.imageId;
    })));
}
