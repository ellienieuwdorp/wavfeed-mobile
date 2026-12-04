/**
 * Feed, the Curated Feed on the store (DESIGN-UI section 5): new Releases from pages you follow as a cover strip,
 * Releases several people you follow bought as one-up cards, and their own words. A module with nothing in it is
 * not drawn; all three empty draw the view's empty state.
 */
import { router, useNavigation } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import { CoverTile, ModuleHead, OverlapPanel, QuoteLine, releaseKey } from '@/components/Curated';
import { useAppBar } from '@/components/AppBar';
import { CaptionLevel } from '@/components/CaptionLevel';
import { EMPTY_PLACE, EmptyState } from '@/components/EmptyState';
import { FirstLoadLanding } from '@/components/filter/FilterEase';
import { useDockClearance } from '@/components/player/Dock';
import { ScreenHeader } from '@/components/ScreenHeader';
import { copy } from '@/copy';
import { useNow } from '@/lib/useNow';
import { useLiveQuery } from '@/state/appState';
import { useRefresh } from '@/state/refresh';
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
  const { c, type } = useTokens();
  const clearance = useDockClearance();
  const now = useNow();
  const curated = useLiveQuery((db) => readCurated(db));
  const { refreshing, onRefresh } = useRefresh('feed');
  const appBar = useAppBar();
  const openReleases = useOpenReleases();
  const empty =
    curated !== null && curated.newFromPages.length === 0 && curated.boughtByFollowed.length === 0 && curated.inTheirOwnWords.length === 0;

  return (
    <ScrollView
      {...appBar.scroll}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ ...EMPTY_PLACE, paddingBottom: empty ? 0 : 32 + clearance }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[c.accent]} progressBackgroundColor={c.surface} progressViewOffset={appBar.refreshOffset} />}
    >
      <ScreenHeader />
      {curated !== null && !empty ? (
        <FirstLoadLanding view="feed" style={{ gap: 24, paddingTop: 4 }}>
          {curated.newFromPages.length > 0 ? (
            <View>
              {/* New releases with the people filter off, the Fan's tags and minimum kept. */}
              <ModuleHead title={copy.feed.fromPages} more={() => openReleases('0')} />
              <CaptionLevel tiles={curated.newFromPages.map(releaseKey)}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: type.gutter }}>
                  {curated.newFromPages.map((item) => (
                    <CoverTile key={releaseKey(item)} item={item} now={now} />
                  ))}
                </ScrollView>
              </CaptionLevel>
            </View>
          ) : null}
          {curated.boughtByFollowed.length > 0 ? (
            <View>
              {/* New releases with the people filter on at 1+, the Fan's tags kept. */}
              <ModuleHead title={copy.feed.boughtByFollowed} more={() => openReleases('1')} />
              <View style={{ gap: 12, paddingHorizontal: type.gutter }}>
                {curated.boughtByFollowed.map((item) => (
                  <OverlapPanel key={releaseKey(item)} item={item} since={curated.boughtSince} now={now} />
                ))}
              </View>
            </View>
          ) : null}
          {curated.inTheirOwnWords.length > 0 ? (
            <View>
              <ModuleHead title={copy.feed.ownWords} />
              {/* A quote's own 12pt padding sits in the head's 12pt margin, so the first art starts 12 under the head and its press area stays whole. */}
              <View style={{ marginTop: -12 }}>
                {curated.inTheirOwnWords.map((q) => (
                  <QuoteLine key={`${q.fan.fanId}:${q.item.itemType}:${q.item.itemId}`} quote={q} now={now} />
                ))}
              </View>
            </View>
          ) : null}
        </FirstLoadLanding>
      ) : null}
      {empty ? (
        <View style={EMPTY_PLACE}>
          <EmptyState skeleton="feed" filling={copy.empty.fillingCurated} nothing={copy.empty.curated} />
        </View>
      ) : null}
    </ScrollView>
  );
}
