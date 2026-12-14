/** A publishing Page on the root stack, with the held catalog, normal Release controls and its own mini player (ADR-0031). */
import { openURL } from 'expo-linking';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Artwork } from '@/components/Artwork';
import { ScreenFailed } from '@/components/Failed';
import { Glyph } from '@/components/Glyph';
import { Notice } from '@/components/Notice';
import { MiniPlayer } from '@/components/player/MiniPlayer';
import { keyedRows } from '@/components/rowData';
import { ReleaseRow, ROW_LIST } from '@/components/ReleaseRow';
import { OnPage } from '@/components/RowMenu';
import { Type } from '@/components/Type';
import { copy, onDayPhrase, outOnPhrase } from '@/copy';
import { isDemoFan } from '@/demo/fan';
import { releaseDay } from '@/domain/newReleases';
import { fanAvatarUrl, fanInitials, hueFor } from '@/lib/format';
import { closeSheet } from '@/lib/sheet';
import { releaseDayKey, useNow } from '@/lib/useNow';
import { pageCopy } from '@/page/copy';
import { pageId, readPage, type Page, type PageRelease } from '@/page/page';
import { PageActions } from '@/page/PageActions';
import { playerCopy } from '@/player/copy';
import { useAppState, useLiveQuery } from '@/state/appState';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
export const ErrorBoundary = ScreenFailed;

function Profile({ page }: { page: Page }) {
  const { c, type } = useTokens();
  const demo = isDemoFan(useAppState().gather.identity?.fanId);
  const size = ios ? 76 : 80;
  return (
    <View style={{ paddingHorizontal: type.gutter, paddingTop: 12, gap: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View aria-hidden>
          {page.imageId ? (
            <Artwork size={size} radius={size / 2} url={fanAvatarUrl(page.imageId)} hue={hueFor(page.bandId)} />
          ) : (
            <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.avatarBg }}>
              <Type scale="fixed" style={{ fontWeight: '600', fontSize: 26, color: c.avatarInk, textTransform: 'uppercase' }}>{fanInitials(page.name)}</Type>
            </View>
          )}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Type accessibilityRole="header" scale="head" style={{ color: c.ink, fontSize: type.viewTitle, fontWeight: ios ? '700' : '500', letterSpacing: ios ? -0.6 : 0 }}>{page.name}</Type>
          {!page.followed && page.url && !demo ? <ExternalLink url={page.url} follow /> : null}
          {page.followed && !demo ? <Type style={{ fontSize: type.sub, color: c.sub }}>{pageCopy.following}</Type> : null}
        </View>
      </View>
      {!page.catalogReadAt && !demo && page.releases.length + page.upcoming.length > 0 ? (
        <Type style={{ fontSize: type.sub, color: c.sub }}>{pageCopy.partial}</Type>
      ) : null}
      <PageActions page={page} />
    </View>
  );
}

function ExternalLink({ url, follow }: { url: string; follow: boolean }) {
  const { c } = useTokens();
  return (
    <Pressable
      onPress={() => void openURL(url).catch(() => undefined)}
      accessibilityRole="link"
      accessibilityLabel={follow ? pageCopy.follow : copy.rowMenu.open}
      android_ripple={ripple(c.track)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: ios ? 44 : 48, gap: 4, paddingHorizontal: follow ? 0 : 8, opacity: pressedOpacity(pressed) })}
    >
      <Type scale="head" style={{ flexShrink: 1, fontSize: 15, fontWeight: '500', color: c.accentText }}>{follow ? pageCopy.follow : playerCopy.bandcampChip}</Type>
      <Glyph name="external" size={ios ? 14 : 18} colour={c.accentText} />
    </Pressable>
  );
}

type Item = { key: string; title: string } | { key: string; release: PageRelease; upcoming: boolean; rule: boolean };

function sections(page: Page): Item[] {
  const items: Item[] = [];
  for (const [title, rows] of [[copy.upcoming.title, page.upcoming], [pageCopy.releases, page.releases]] as const) {
    if (!rows.length) continue;
    items.push({ key: title, title });
    rows.forEach((release, i) => items.push({ key: release.key, release, upcoming: rows === page.upcoming, rule: i + 1 < rows.length }));
  }
  return items;
}

function Browser({ bandId }: { bandId: string | null }) {
  const { c, type } = useTokens();
  const insets = useSafeAreaInsets();
  const [scrolled, setScrolled] = useState(false);
  const day = releaseDayKey(useNow());
  const page = useLiveQuery((db) => bandId ? readPage(db, bandId, new Date(day)) : Promise.resolve(undefined), day);
  const now = releaseDay(new Date(day).toISOString());
  const render = ({ item }: { item: Item }) => {
    if ('title' in item) return (
      <Type scale="head" accessibilityRole="header" style={{ paddingHorizontal: type.gutter, paddingTop: 24, paddingBottom: 8, color: c.ink, fontSize: type.moduleHead, fontWeight: ios ? '700' : '500' }}>{item.title}</Type>
    );
    const r = item.release;
    const date = r.releaseDate ? releaseDay(r.releaseDate) : null;
    const heard = date ? (item.upcoming ? outOnPhrase(date, now) : onDayPhrase(date, now, { weekday: true })) : '';
    return <ReleaseRow release={r} day={date ? onDayPhrase(date, now) : null} heardDay={heard} buyers={r.buyers} tracksOut={item.upcoming ? r.tracksOut : null} numTracks={r.numTracks} rule={item.rule} />;
  };
  const url = page?.url;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: insets.bottom + 8 }} onAccessibilityEscape={closeSheet}>
      <Stack.Screen options={{
        headerShown: true, headerShadowVisible: scrolled, headerStyle: { backgroundColor: c.bg },
        headerTintColor: ios ? c.accent : c.ink, headerTitleStyle: { color: c.ink },
        headerBackButtonDisplayMode: 'minimal', title: scrolled && page ? page.name : '',
        headerLeft: router.canGoBack() ? undefined : () => (
          <Pressable onPress={closeSheet} accessibilityRole="button" accessibilityLabel={pageCopy.back} style={{ width: 48, height: 48, justifyContent: 'center' }}>
            <Glyph name="dismiss" size={20} colour={c.ink} />
          </Pressable>
        ),
        headerRight: url && page.followed ? () => <ExternalLink url={url} follow={false} /> : undefined,
      }} />
      <OnPage value={true}>
        <FlatList
          {...ROW_LIST}
          {...keyedRows(page ? sections(page) : [], render)}
          ListHeaderComponent={page ? <Profile page={page} /> : undefined}
          ListEmptyComponent={page === null ? <ActivityIndicator style={{ marginTop: 40 }} /> : (
            <Type style={{ padding: type.gutter, color: c.sub, fontSize: type.body }}>{!page ? pageCopy.missing : page.catalogReadAt ? pageCopy.empty : pageCopy.notHeld}</Type>
          )}
          contentContainerStyle={{ paddingBottom: 24 }}
          onScroll={(event) => setScrolled(event.nativeEvent.contentOffset.y > 92)}
          scrollEventThrottle={64}
        />
      </OnPage>
      <Notice foot={8} />
      <MiniPlayer />
    </View>
  );
}

export default function PageScreen() {
  const bandId = pageId(useLocalSearchParams().bandId);
  return <Browser key={bandId} bandId={bandId} />;
}
