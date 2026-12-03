/**
 * Every Upcoming Release from New releases, the shelf's "View more" (DESIGN-UI section 3): the weeks read
 * forwards, nearest first, with no quiet gaps, and the rows are the released weeks' own, their day "13 Oct" and
 * the "1/4" on the art once a Track plays. New releases' filter narrows it as it does the
 * shelf, and a filter that keeps nothing says so with "Clear filters". It hands the Filters sheet
 * its view as New releases does, so the sheet counts even when a link opens this list alone.
 */
import { useEffect, useMemo } from 'react';
import { FlatList } from 'react-native';

import { useAppBarAtRest } from '@/components/AppBar';
import { EmptyState } from '@/components/EmptyState';
import { FilterEaseCell, useListFilter } from '@/components/filter/FilterEase';
import { NothingMatches } from '@/components/filter/NothingMatches';
import { useDockClearance } from '@/components/player/Dock';
import { ReleaseRow, ROW_LIST } from '@/components/ReleaseRow';
import { useWeekBands, WeekHead } from '@/components/WeekHead';
import { copy, onDayPhrase, outOnPhrase } from '@/copy';
import type { UpcomingRelease } from '@/domain/views';
import { filterNewReleases } from '@/domain/releaseFilter';
import { releaseDay } from '@/domain/newReleases';
import { dayKey, releaseDayKey, useNow } from '@/lib/useNow';
import { buildUpcomingWeekSections } from '@/lib/weekSections';
import { useAppState, useLiveQuery } from '@/state/appState';
import { isActive, namedFilter, toReleaseFilter } from '@/state/filterSettings';
import { publishView, useReleaseFilter } from '@/state/releaseFilter';
import { readNewReleases } from '@/store/queries';

type Item =
  | { key: string; kind: 'empty' }
  | { key: string; kind: 'nomatch'; named: string }
  | { key: string; kind: 'week'; heading: string; detail: string }
  | { key: string; kind: 'release'; release: UpcomingRelease; day: string; heardDay: string; tracksOut: number | null; numTracks: number | null; rule: boolean; first: boolean };

function render({ item, index }: { item: Item; index: number }) {
  switch (item.kind) {
    case 'empty':
      return <EmptyState filling={copy.empty.fillingReleases} nothing={copy.empty.nothing} />;
    case 'nomatch':
      return <NothingMatches named={item.named} />;
    case 'week':
      return <WeekHead week={item.heading} range={item.detail} opens={index === 0} />;
    case 'release':
      return <ReleaseRow release={item.release} day={item.day} heardDay={item.heardDay} tracksOut={item.tracksOut} numTracks={item.numTracks} buyers={item.release.buyers} rule={item.rule} first={item.first} last={!item.rule} />;
  }
}

export default function UpcomingReleases() {
  useAppBarAtRest();
  const clearance = useDockClearance();
  const now = useNow();
  const day = dayKey(now);
  // Classification changes at GMT midnight independently of the local-day labels below (ADR-0017).
  const releaseDate = releaseDayKey(now);
  const view = useLiveQuery((db) => readNewReleases(db, { now: new Date() }), releaseDate);
  const { db } = useAppState();
  useEffect(() => {
    if (view !== null) publishView(db, view);
  }, [db, view]);

  const { loaded, settings } = useReleaseFilter();
  // The Filters sheet takes a tap at once; this list follows a beat later, eased, as New releases' does.
  const applied = useListFilter(settings, loaded);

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
        list.push({ key: `${r.itemType}:${r.itemId}`, kind: 'release', release: r, day, heardDay, tracksOut: r.numStreamableTracks, numTracks: r.numTracks, rule, first: n === 0 });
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

  const { bands, fill } = useWeekBands(items, true);

  return (
    <>
      <FlatList
        data={items}
        keyExtractor={(i) => i.key}
        renderItem={render}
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
