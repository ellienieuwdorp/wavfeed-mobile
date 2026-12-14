/**
 * The releases tab's stack, for the native header and the filter button over its lists (see TabStack and Dock). It ends
 * a Feed link's visit (state/releaseFilter.ts) when the tab bar selects another tab, by the tab navigator's state: a
 * push within the stack or the Filters sheet over it blurs the tab but leaves it selected.
 */
import { useNavigation, usePathname } from 'expo-router';
import { useEffect } from 'react';

import { FILTERS_ROUTE } from '@/components/filter/FilterButton';
import { TabStack } from '@/components/TabStack';
import { copy } from '@/copy';
import { useLaunchSettled } from '@/lib/launch';
import { releaseDayKey, useNow } from '@/lib/useNow';
import { useAppState, useLiveQuery } from '@/state/appState';
import { endLink, publishView } from '@/state/releaseFilter';
import { readNewReleases } from '@/store/queries';

const PUSHED = [{ name: 'upcoming', title: copy.upcoming.title }];

export default function Layout() {
  const navigation = useNavigation();
  const { db } = useAppState();
  // One query serves both lists and stays live behind Filters. Classification changes at GMT midnight (ADR-0017).
  const path = usePathname();
  const filtersOpen = path === FILTERS_ROUTE;
  const ready = useLaunchSettled() || path.startsWith('/releases') || filtersOpen;
  const releaseDate = releaseDayKey(useNow());
  const view = useLiveQuery(async (store) => ready ? readNewReleases(store, { now: new Date() }) : null,
    `${ready}:${releaseDate}`, filtersOpen);
  useEffect(() => {
    if (view !== null) publishView(db, view);
  }, [db, view]);
  useEffect(
    () =>
      navigation.addListener('state', ({ data: { state } }) => {
        if (state.routes.findIndex((route) => route.name === 'releases') !== state.index) endLink(db);
      }),
    [navigation, db],
  );
  return <TabStack tab="releases" pushed={PUSHED} />;
}
