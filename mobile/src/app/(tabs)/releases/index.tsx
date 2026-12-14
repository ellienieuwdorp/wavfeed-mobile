/**
 * New releases on the store: the Upcoming shelf, then the released weeks and the quiet gaps between them, newest
 * first (DESIGN-UI section 3). A released row is its title and credit line with the faces of who bought it,
 * its week head dating it. A Drop is the same row
 * on its day, with no day line, its count "1/4" on its art saying it is not all out (the author's request of
 * 2026-10-15), and its art plays the Release from the newest Track it let out. The filter narrows the shelf and the weeks; the title counts the view at rest,
 * while a filter is active the "Filtered by" pill stands there, and a filter that keeps nothing says so with "Clear
 * filters". The filter button floats over the list (see Dock). A link to
 * `/releases?people=1` shows the people filter on at 1+ and `?people=0` off, each keeping the tags, for this visit.
 */
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useEffectEvent, useMemo } from 'react';
import { FlatList } from 'react-native';
import { createAnimatedComponent } from 'react-native-reanimated';

import { useAppBar, useAppBarAtRest } from '@/components/AppBar';
import { Discovery } from '@/components/discovery/Discovery';
import { EMPTY_PLACE, EmptyState } from '@/components/EmptyState';
import { useListFilter, useReleaseCells } from '@/components/filter/FilterEase';
import { NothingMatches } from '@/components/filter/NothingMatches';
import { GapRow } from '@/components/GapRow';
import { useDockClearance } from '@/components/player/Dock';
import type { RowRelease } from '@/components/playable';
import { keyedRows } from '@/components/rowData';
import { MIN_HEIGHT, ReleaseRow, ROW_LIST } from '@/components/ReleaseRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import { UpcomingShelf, type ShelfCard } from '@/components/UpcomingShelf';
import { useWeekBands, WeekHead } from '@/components/WeekHead';
import { copy, dayLabel, onDayPhrase, outOnPhrase } from '@/copy';
import type { FanRef } from '@/domain/views';
import { filterNewReleases } from '@/domain/releaseFilter';
import { releaseDay } from '@/domain/newReleases';
import { dayKey, useNow } from '@/lib/useNow';
import { buildSectionsFromWeeks, narrowSections } from '@/lib/weekSections';
import { useAppState } from '@/state/appState';
import { isActive, namedFilter, toReleaseFilter } from '@/state/filterSettings';
import { endLink, followLink, useReleaseFilter } from '@/state/releaseFilter';

type Row = RowRelease & { readonly buyers: readonly FanRef[] };

type Item =
  | { key: string; kind: 'header'; filteredBy: string | null; clear?: () => void; explanation?: string | null }
  | { key: string; kind: 'nomatch'; named: string }
  | { key: string; kind: 'shelf'; cards: readonly ShelfCard[] }
  | { key: string; kind: 'week'; heading: string; detail: string }
  | { key: string; kind: 'release'; release: Row; heardDay: string; rule: boolean }
  | { key: string; kind: 'drop'; release: Row; heardDay: string; tracksOut: number; numTracks: number | null; from: string | null; rule: boolean }
  | { key: string; kind: 'gap'; text: string };

function ReleaseHeader({ item }: { item: Extract<Item, { kind: 'header' }> }) {
  useAppBarAtRest();
  return <ScreenHeader filteredBy={item.filteredBy} clear={item.clear} explanation={item.explanation} />;
}

function render({ item }: { item: Item }) {
  switch (item.kind) {
    case 'header':
      return <ReleaseHeader item={item} />;
    case 'nomatch':
      return <NothingMatches named={item.named} />;
    case 'shelf':
      return <UpcomingShelf cards={item.cards} />;
    case 'week':
      return <WeekHead week={item.heading} range={item.detail} />;
    case 'gap':
      return <GapRow text={item.text} />;
    case 'release':
      return <ReleaseRow release={item.release} day={null} heardDay={item.heardDay} buyers={item.release.buyers} rule={item.rule} />;
    case 'drop':
      return <ReleaseRow release={item.release} day={null} heardDay={item.heardDay} tracksOut={item.tracksOut} numTracks={item.numTracks} buyers={item.release.buyers} from={item.from} rule={item.rule} />;
  }
}

// Keep the filter's cell renderer. Reanimated's FlatList replaces it.
const ReleaseList = createAnimatedComponent(FlatList<string>);

export default function NewReleases() {
  const clearance = useDockClearance();
  const now = useNow();
  const day = dayKey(now);
  const { db } = useAppState();
  const { loaded, saved, settings, view, visit, selection } = useReleaseFilter();
  // The Filters sheet takes a tap at once; this list follows a beat later, eased (components/filter/FilterEase.tsx).
  const deferred = useListFilter(visit ? saved : settings, loaded);
  const applied = visit ? null : deferred;
  const source = visit ? selection?.view ?? null : view;
  const filtered = useMemo(() => (source === null ? null : filterNewReleases(source, toReleaseFilter(applied))), [source, applied]);
  const appBar = useAppBar(filtered?.matching ?? null);
  // The quiet runs are the whole view's, so a week the filter empties never reads as a quiet one.
  const sections = useMemo(() => (view === null ? null : buildSectionsFromWeeks(view.weeks.map((w) => ({ start: w.weekStart, entries: w.releases })), new Date(day))), [view, day]);

  // Feed's `?people=N` is taken once the saved settings are read, then cleared from the route so no later visit retakes it.
  const { people } = useLocalSearchParams<{ people?: string }>();
  const navigation = useNavigation<{ setParams: (params: { people?: string }) => void }>();
  const takeLink = useEffectEvent((link: string) => {
    if (!visit) followLink(db, link);
    navigation.setParams({ people: undefined });
  });
  useEffect(() => {
    if (loaded && people !== undefined) takeLink(people);
  }, [loaded, people, visit]);

  const items = useMemo(() => {
    const named = applied !== null && isActive(applied) && filtered !== null ? namedFilter(applied, filtered.tags) : null;
    const list: Item[] = [
      {
        key: 'header',
        kind: 'header',
        filteredBy: selection?.label ?? (named === null ? null : copy.filter.filteredBy(named.min, named.tags)),
        clear: visit ? () => endLink(db) : undefined,
        explanation: selection?.explanation,
      },
    ];
    if (filtered === null || view === null || sections === null) return list;
    const shown = filtered.view;
    const at = new Date(day);
    if (shown.upcoming.length > 0) {
      const cards = shown.upcoming.map((r) => {
        const on = releaseDay(r.releaseDate);
        return { key: `${r.itemType}:${r.itemId}`, release: r, day: onDayPhrase(on, at, { year: false }), out: outOnPhrase(on, at), tracksOut: r.numStreamableTracks, numTracks: r.numTracks, buyers: r.buyers };
      });
      list.push({ key: 'shelf', kind: 'shelf', cards });
    }
    let released = sections;
    if (shown !== view) {
      const kept = new Set(shown.weeks.flatMap((w) => w.releases.map((placed) => placed.key)));
      released = narrowSections(sections, (placed) => kept.has(placed.key));
    }
    const days = new Map<number, string>();
    for (const section of released) {
      if (section.kind === 'gap') {
        list.push({ key: section.key, kind: 'gap', text: section.label });
        continue;
      }
      list.push({ key: section.key, kind: 'week', heading: section.heading, detail: section.detail });
      section.entries.forEach((placed, n) => {
        // The last row of a week draws no hairline above the next week's head.
        const rule = n < section.entries.length - 1;
        // A Drop's key names its day, so a Release's Drops and later its own row never share one.
        if (placed.kind === 'drop') {
          const { tracksOut, numTracks } = placed;
          // A Drop draws no day line either; its label says the day it is out (the author's request of 2026-10-15).
          const heardDay = outOnPhrase(placed.releaseDay, at);
          list.push({ key: placed.key, kind: 'drop', release: placed.release, heardDay, tracksOut, numTracks, from: placed.newestTrackId, rule });
        } else {
          // A released row draws no day, its week head dates it; the label still says it (amended by the author 2026-10-14).
          const stamp = placed.date.getTime();
          const heardDay = days.get(stamp) ?? dayLabel(placed.date, at);
          days.set(stamp, heardDay);
          list.push({ key: placed.key, kind: 'release', release: placed.release, heardDay, rule });
        }
      });
    }
    if (list.length === 1 && named !== null && filtered.total > 0) list.push({ key: 'nomatch', kind: 'nomatch', named: copy.filter.nothingNamed(named.min, named.tags) });
    return list;
  }, [view, sections, filtered, applied, day, selection, visit, db]);

  const cells = useReleaseCells(MIN_HEIGHT);
  const listProps = useMemo(() => keyedRows(items, render), [items]);
  const { bands } = useWeekBands(items);
  const empty = filtered !== null && items.length === 1;

  return appBar.wrap(
    <ReleaseList
      key={visit?.id ?? 'ordinary'}
      maintainVisibleContentPosition={visit ? { minIndexForVisible: 0 } : undefined}
      {...listProps}
      {...ROW_LIST}
      {...cells}
      {...bands}
      {...appBar.scroll}
      contentInsetAdjustmentBehavior="automatic"
      ListFooterComponent={filtered !== null && loaded && !isActive(settings) && source === view
        ? <Discovery tab="releases" empty={empty} />
        : empty ? <EmptyState skeleton="releases" filling={copy.empty.fillingReleases} nothing={copy.empty.nothing} /> : undefined}
      ListFooterComponentStyle={EMPTY_PLACE}
      contentContainerStyle={{ ...EMPTY_PLACE, paddingBottom: 32 + clearance }}
    />
  );
}
