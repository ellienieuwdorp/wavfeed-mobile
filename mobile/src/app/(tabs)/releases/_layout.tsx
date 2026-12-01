/**
 * The releases tab's stack, for the native header and the filter button over its lists (see TabStack and Dock). It ends
 * a Feed link's visit (state/releaseFilter.ts) when the tab bar selects another tab, by the tab navigator's state: a
 * push within the stack or the Filters sheet over it blurs the tab but leaves it selected.
 */
import { useNavigation } from 'expo-router';
import { useEffect } from 'react';

import { TabStack } from '@/components/TabStack';
import { copy } from '@/copy';
import { useAppState } from '@/state/appState';
import { endLink } from '@/state/releaseFilter';

const PUSHED = [{ name: 'upcoming', title: copy.upcoming.title }];

export default function Layout() {
  const navigation = useNavigation();
  const { db } = useAppState();
  useEffect(
    () =>
      navigation.addListener('state', ({ data: { state } }) => {
        if (state.routes.findIndex((route) => route.name === 'releases') !== state.index) endLink(db);
      }),
    [navigation, db],
  );
  return <TabStack title={copy.views.releases} pushed={PUSHED} filter />;
}
