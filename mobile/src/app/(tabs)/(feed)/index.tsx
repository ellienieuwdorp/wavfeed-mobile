/**
 * Feed, the Curated Feed on the store (DESIGN-UI section 5): new Releases from pages you follow as a cover strip,
 * Releases several people you follow bought as one-up cards, and their own words. A module with nothing in it is
 * not drawn; all three empty draw the view's empty state. Until the first read answers its skeleton stands in, unless the
 * launch cover is still over it.
 */
import { router, useNavigation } from 'expo-router';
import { useLayoutEffect } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { CoverTile, OverlapPanel, QuoteLine, releaseKey } from '@/components/Curated';
import { useAppBar } from '@/components/AppBar';
import { CaptionLevel } from '@/components/CaptionLevel';
import { Discovery } from '@/components/discovery/Discovery';
import { EMPTY_PLACE } from '@/components/EmptyState';
import { FirstLoad } from '@/components/FirstLoad';
import { FirstLoadLanding } from '@/components/filter/FilterEase';
import { ModuleSection } from '@/components/ModuleSection';
import { useDockClearance } from '@/components/player/Dock';
import { ScreenHeader } from '@/components/ScreenHeader';
import { copy } from '@/copy';
import { feedRead, useLaunchFinished } from '@/lib/launch';
import { useNow } from '@/lib/useNow';
import { Invitation } from '@/notifications/ui/Invitation';
import { useLiveQuery } from '@/state/appState';
import { readCurated } from '@/store/queries';
import { useTokens } from '@/theme/tokens';

/** Opens New releases at the top of its stack, taking off the Upcoming list a visit left there. */
function useOpenReleases(): (people: '0' | '1') => void {
  const navigation = useNavigation();
  return (people) => {
    const tab = navigation.getParent()?.getState().routes.find((route) => route.name === 'releases');
    if (tab?.state?.key === undefined) router.navigate(`/releases?people=${people}`);
    else navigation.dispatch({ type: 'NAVIGATE', payload: { name: 'index', params: { people }, pop: true }, target: tab.state.key });
  };
}

export default function Feed() {
  const { type } = useTokens();
  const clearance = useDockClearance();
  const now = useNow();
  const curated = useLiveQuery((db) => readCurated(db));
  const loaded = curated !== null;
  useLayoutEffect(() => {
    if (loaded) return feedRead();
  }, [loaded]);
  const uncovered = useLaunchFinished();
  const appBar = useAppBar();
  const openReleases = useOpenReleases();
  const empty =
    curated !== null && curated.newFromPages.length === 0 && curated.boughtByFollowed.length === 0 && curated.inTheirOwnWords.length === 0;

  return appBar.wrap(
    <Animated.ScrollView
      {...appBar.scroll}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ ...EMPTY_PLACE, paddingBottom: 32 + clearance }}
    >
      <ScreenHeader><Invitation ready={loaded} /></ScreenHeader>
      {curated !== null && !empty ? (
        <FirstLoadLanding view="feed">
          {curated.newFromPages.length > 0 ? (
            <ModuleSection title={copy.feed.fromPages} more={() => openReleases('0')}>
              <CaptionLevel tiles={curated.newFromPages.map(releaseKey)}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: type.gutter }}>
                  {curated.newFromPages.map((item) => (
                    <CoverTile key={releaseKey(item)} item={item} now={now} />
                  ))}
                </ScrollView>
              </CaptionLevel>
            </ModuleSection>
          ) : null}
          {curated.boughtByFollowed.length > 0 ? (
            <ModuleSection title={copy.feed.boughtByFollowed} more={() => openReleases('1')}>
              <View style={{ gap: 12, paddingHorizontal: type.gutter }}>
                {curated.boughtByFollowed.map((item) => (
                  <OverlapPanel key={releaseKey(item)} item={item} since={curated.boughtSince} now={now} />
                ))}
              </View>
            </ModuleSection>
          ) : null}
          {curated.inTheirOwnWords.length > 0 ? (
            <ModuleSection title={copy.feed.ownWords}>
              <View style={{ marginTop: -10 }}>
                {curated.inTheirOwnWords.map((q) => (
                  <QuoteLine key={`${q.fan.fanId}:${q.item.itemType}:${q.item.itemId}`} quote={q} now={now} />
                ))}
              </View>
            </ModuleSection>
          ) : null}
        </FirstLoadLanding>
      ) : null}
      {curated !== null ? <Discovery tab="feed" empty={empty} /> : uncovered ? (
        <View style={EMPTY_PLACE}><FirstLoad view="feed" label={copy.empty.fillingCurated} moving /></View>
      ) : null}
    </Animated.ScrollView>
  );
}
