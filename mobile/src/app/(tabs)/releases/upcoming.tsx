/**
 * Every Upcoming Release from New releases, the shelf's "View more" (DESIGN-UI section 3): the weeks read
 * forwards, nearest first, with no quiet gaps, and the rows are the released weeks' own, their day "13 Oct" and
 * the "1/4" on the art once a Track plays. New releases' filter narrows it as it does the
 * shelf, and a filter that keeps nothing says so with "Clear filters".
 */
import { useMemo } from 'react';
import { FlatList } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { FilterEaseCell, useListFilter } from '@/components/filter/FilterEase';
import { NothingMatches } from '@/components/filter/NothingMatches';
import { useDockClearance } from '@/components/player/Dock';
import { keyedRows } from '@/components/rowData';
import { ReleaseRow, ROW_LIST } from '@/components/ReleaseRow';
import { useWeekBands, WeekHead } from '@/components/WeekHead';
import { copy, onDayPhrase, outOnPhrase } from '@/copy';
import type { UpcomingRelease } from '@/domain/views';
import { filterNewReleases } from '@/domain/releaseFilter';
import { releaseDay } from '@/domain/newReleases';
import { dayKey, useNow } from '@/lib/useNow';
import { buildUpcomingWeekSections } from '@/lib/weekSections';
import { isActive, namedFilter, toReleaseFilter } from '@/state/filterSettings';
import { useReleaseFilter } from '@/state/releaseFilter';

type Item =
  | { key: string; kind: 'empty' }
  | { key: string; kind: 'nomatch'; named: string }
  | { key: string; kind: 'week'; heading: string; detail: string }
  | { key: string; kind: 'release'; release: UpcomingRelease; day: string; heardDay: string; tracksOut: number | null; numTracks: number | null; rule: boolean };

function render({ item, index }: { item: Item; index: number }) {
  switch (item.kind) {
    case 'empty':
      return <EmptyState filling={copy.empty.fillingReleases} nothing={copy.empty.nothing} />;
    case 'nomatch':
      return <NothingMatches named={item.named} />;
    case 'week':
      return <WeekHead pushed week={item.heading} range={item.detail} opens={index === 0} />;
    case 'release':
      return <ReleaseRow release={item.release} day={item.day} heardDay={item.heardDay} tracksOut={item.tracksOut} numTracks={item.numTracks} buyers={item.release.buyers} rule={item.rule} />;
  }
}

export default function UpcomingReleases() {
  const clearance = useDockClearance();
  const now = useNow();
  const day = dayKey(now);
  const { loaded, saved, settings, view: all, visit, selection } = useReleaseFilter();
  const view = visit ? selection?.view ?? null : all;
  // The Filters sheet takes a tap at once; this list follows a beat later, eased, as New releases' does.
  const deferred = useListFilter(visit ? saved : settings, loaded);
  const applied = visit ? null : deferred;

  const items = useMemo(() => {
    const list: Item[] = [];
    if (view === null) return list;
    const filtered = filterNewReleases(view, toReleaseFilter(applied));
    const at = new Date(day);
    for (const week of buildUpcomingWeekSections(filtered.view.upcoming, (r) => releaseDay(r.releaseDate), at)) {
      list.push({ key: week.key, kind: 'week', heading: week.heading, detail: week.detail });
      week.entries.forEach((r, n) => {
        const rule = n < week.entries.length - 1;
        // Every row here is upcoming, so the eyebrow drops "out" as R5 names draws it, and the weekday (amended by the author 2026-10-12 and 2026-10-14); the label says both, as an Upcoming card's does.
        const on = releaseDay(r.releaseDate);
        const day = onDayPhrase(on, at);
        const heardDay = outOnPhrase(on, at);
        list.push({ key: `${r.itemType}:${r.itemId}`, kind: 'release', release: r, day, heardDay, tracksOut: r.numStreamableTracks, numTracks: r.numTracks, rule });
      });
    }
    if (list.length === 0) {
      if (applied !== null && isActive(applied) && view.upcoming.length > 0) {
        const named = namedFilter(applied, filtered.tags);
        list.push({ key: 'nomatch', kind: 'nomatch', named: copy.filter.nothingNamed(named.min, named.tags) });
      } else list.push({ key: 'empty', kind: 'empty' });
    }
    return list;
  }, [view, applied, day]);

  const listProps = useMemo(() => keyedRows(items, render), [items]);
  const { bands, fill } = useWeekBands(items, true);

  return (
    <>
      <FlatList
        {...listProps}
        CellRendererComponent={FilterEaseCell}
        {...ROW_LIST}
        {...bands}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 32 + clearance }}
      />
      {fill}
    </>
  );
}
