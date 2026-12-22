/**
 * The releases tab's stack, for the native header and the filter button over its lists (see TabStack and Dock). It ends
 * a Feed link's visit (state/releaseFilter.ts) when the tab bar selects another tab, by the tab navigator's state: a
 * push within the stack or the Filters sheet over it blurs the tab but leaves it selected.
 */
import { useNavigation, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';

import { FILTERS_ROUTE } from '@/components/filter/FilterButton';
import { TabStack } from '@/components/TabStack';
import { copy } from '@/copy';
import { useTabsWarm } from '@/lib/launch';
import { releaseDayKey, useNow } from '@/lib/useNow';
import { useAppState, useLiveQuery } from '@/state/appState';
import { endLink, publishView, useReleaseFilter } from '@/state/releaseFilter';
import { readNewReleases } from '@/store/queries';

const PUSHED = [{ name: 'upcoming', title: copy.upcoming.title }];

export default function Layout() {
  const navigation = useNavigation();
  const { db } = useAppState();
  // One query serves both lists and stays live behind Filters. Classification changes at GMT midnight (ADR-0017).
  const path = usePathname();
  const filtersOpen = path === FILTERS_ROUTE;
  // The store answers one read at a time. Keep the full history behind Feed's first, at launch and after setup, unless
  // it is the destination. Once started it stays live.
  const due = useTabsWarm() || path.startsWith('/releases') || filtersOpen;
  const [ready, setReady] = useState(due);
  if (due && !ready) setReady(true);
  const releaseDate = releaseDayKey(useNow());
  const { visit } = useReleaseFilter();
  const answer = useLiveQuery(async (store) => ready ? ({
    visit, view: await readNewReleases(store, { now: new Date(), include: visit?.keys }),
  }) : null, `${ready}:${releaseDate}:${visit?.id ?? ''}`, filtersOpen, 'history');
  useEffect(() => {
    if (answer !== null) publishView(db, answer.view, answer.visit);
  }, [db, answer]);
  useEffect(
    () =>
      navigation.addListener('state', ({ data: { state } }) => {
        if (state.routes.findIndex((route) => route.name === 'releases') !== state.index) endLink(db);
      }),
    [navigation, db],
  );
  return <TabStack tab="releases" pushed={PUSHED} />;
}
