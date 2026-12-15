/** Search and choose individual alerts without changing who the Fan follows (ADR-0031). */
import { Image } from 'expo-image';
import { type ComponentRef, useRef, useState } from 'react';
import { ActivityIndicator, type FlatList, Platform, Pressable, TextInput, View } from 'react-native';

import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { discoveryCopy } from '@/components/discovery/copy';
import { checkAgain } from '@/components/discovery/guidance';
import { Glyph } from '@/components/Glyph';
import { Group, GroupFoot } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { WideButton } from '@/components/WideButton';
import { complete } from '@/fetcher/sink';
import { fanInitials } from '@/lib/format';
import { useAppState } from '@/state/appState';
import { gatherRunning, useSyncRunning } from '@/state/gather';
import { SCALE_CAP } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

import type { NotificationState } from '../context';
import type { PageMode } from '../types';
import { Reveal } from './Reveal';
import { Options, Row } from './Rows';
import { words } from './copy';
import { pageDetail, selectedFirst } from './followed';
import { portrait, PORTRAIT, useFirstPortraits, type usePageList } from './pageImages';

const modes = [
  { key: 'all', label: words.all },
  { key: 'full', label: words.full },
  { key: 'off', label: words.off },
] as const;

function PageImage({ name, imageId, finish }: { name: string; imageId: number | null; finish?: () => void }) {
  const { c } = useTokens();
  const url = portrait(imageId);
  const size = PORTRAIT;
  return (
    <View aria-hidden style={{ width: size, height: size, marginVertical: Platform.OS === 'ios' ? 11 : 0, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: c.avatarBg }}>
      <Type style={{ fontSize: 15, fontWeight: '600', textTransform: 'uppercase', color: c.avatarInk }}>{fanInitials(name)}</Type>
      {url ? <Image recyclingKey={url} source={{ uri: url }} cachePolicy="memory-disk" onDisplay={finish} onError={finish}
        style={{ position: 'absolute', width: size, height: size, opacity: finish ? 0 : 1 }} /> : null}
    </View>
  );
}

// Selection stays visible when reopening a Page. Only the plus turns into a close control.
function Mark({ selected, open }: { selected: boolean; open: boolean }) {
  const { c } = useTokens();
  const rotate = useAnimatedStyle(() => ({ transform: [{ rotate: withTiming(open ? '45deg' : '0deg', { duration: 200 }) }] }));
  const plus = useAnimatedStyle(() => ({ opacity: withTiming(selected ? 0 : 1, { duration: 160 }) }));
  const check = useAnimatedStyle(() => ({ opacity: withTiming(selected ? 1 : 0, { duration: 160 }) }));
  return (
    <View aria-hidden style={{ width: 20, height: 20 }}>
      <Animated.View style={[rotate, plus]}><Glyph name="plus" size={20} colour={c.accentText} /></Animated.View>
      <Animated.View style={[{ position: 'absolute' }, check]}><Glyph name="copied" size={20} colour={c.accentText} /></Animated.View>
    </View>
  );
}

export function Pages({ list, bottom, pages, setPage }: {
  list: ReturnType<typeof usePageList>;
  bottom: number; pages: NotificationState['preferences']['pages']; setPage: NotificationState['setPage'];
}) {
  const { c, dark } = useTokens();
  const bg = dark ? c.bg : c.raised;
  const app = useAppState();
  const busy = useSyncRunning();
  const { rows, count, retryQuery } = list;
  const incomplete = !complete(app.gather.followsStatus);
  const results = useRef<FlatList<Parameters<typeof pageDetail>[0]>>(null);
  const viewport = useRef<ComponentRef<typeof View>>(null);
  // The keyboard height is negative and already covers the home indicator.
  const { height } = useReanimatedKeyboardAnimation();
  const clearance = useAnimatedStyle(() => ({ paddingBottom: Math.max(10, bottom, 6 - height.get()) }));
  // A list can overflow before its first scroll and shrink to a single match while stationary.
  const offset = useSharedValue(0);
  const content = useSharedValue(0);
  const visible = useSharedValue(0);
  const scroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.y);
  });
  const top = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, offset.get() / 10)) }));
  const end = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, (content.get() - visible.get() - offset.get()) / 6)) }));
  function show(edge: number, animated: boolean) {
    viewport.current?.measureInWindow((_, y, __, h) => {
      const by = edge + 30 - y - h;
      if (by > 0) results.current?.scrollToOffset({ offset: offset.get() + by, animated });
    });
  }
  const canRetry = !busy && app.gather.lastError !== 'other_fan';
  const retry = () => {
    if (rows === false) retryQuery();
    else void checkAgain(app, gatherRunning).catch(() => undefined);
  };
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [initial] = useState(pages);
  const [order, setOrder] = useState<Map<string, number>>();
  // Allow the first results to improve until interaction. Append later arrivals below the rows in use.
  function holdOrder() {
    if (!order && rows && rows.length) setOrder(new Map(rows.map(({ id }, index) => [id, index])));
  }
  const term = query.trim().toLocaleLowerCase();
  const matches = rows ? selectedFirst(rows.filter(({ name, url }) => `${name} ${url ?? ''}`.toLocaleLowerCase().includes(term)), initial, order) : [];
  const { ready, finish } = useFirstPortraits(matches, count);
  const change = (id: string, mode: PageMode) => {
    setFailed(null);
    void setPage(id, mode).then(() => setOpen((current) => current === id ? null : current), () => setFailed(id));
  };
  return (
    <Animated.View style={[{ flex: 1 }, clearance]}>
      <View ref={viewport} style={{ flex: 1 }}>
        <Animated.FlatList
          onScroll={scroll} scrollEventThrottle={16}
          onContentSizeChange={(_, h) => content.set(h)} onLayout={(e) => visible.set(e.nativeEvent.layout.height)}
          ref={results} style={{ flex: 1 }} initialNumToRender={count} windowSize={3}
          onScrollBeginDrag={holdOrder} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingTop: 10, paddingBottom: 6, gap: 4 }}
          data={matches} keyExtractor={(item) => item.id}
          ListEmptyComponent={rows === null ? <ActivityIndicator /> : rows && rows.length ? <GroupFoot text={words.noResults} /> : (
            <>
              <GroupFoot text={rows === false ? words.failedPages : busy ? discoveryCopy.checking : words.empty} />
              {canRetry ? (
                <View style={{ padding: 16 }}>
                  <WideButton kind="tonal" label={rows === false ? discoveryCopy.retry : discoveryCopy.recheck} onPress={retry} />
                </View>
              ) : null}
            </>
          )}
          renderItem={({ item }) => {
            const { id, name, imageId } = item;
            const { key: value, label: mode } = modes.find(({ key }) => key === pages[id]) ?? modes[2];
            const detail = pageDetail(item, value === 'off' ? undefined : mode);
            return (
              <Group>
                <Row leading={<PageImage name={name} imageId={imageId} finish={ready ? undefined : () => finish(id)} />} title={name} detail={detail} onPress={() => { holdOrder(); setOpen(open === id ? null : id); }}
                  trailing={<Mark open={open === id} selected={value !== 'off'} />} />
                <Reveal on={open === id} show={show} lazy>
                  <Options title={name} items={modes} value={value} choose={(mode) => change(id, mode)} />
                </Reveal>
                {failed === id ? <Type accessibilityRole="alert" style={{ padding: 16, color: c.danger }}>{words.failed}</Type> : null}
              </Group>
            );
          }}
        />
        {(['top', 'bottom'] as const).map((edge) => (
          <Animated.View key={edge} pointerEvents="none" style={[{
            position: 'absolute', [edge]: -1, left: 0, right: 0, height: 34,
            backgroundImage: `linear-gradient(to ${edge}, ${bg}00, ${bg}66 35%, ${bg}eb 75%, ${bg} 88%, ${bg})`,
          }, edge === 'top' ? top : end]} />
        ))}
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <View style={{ paddingLeft: 14, paddingRight: 6, gap: 8, flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface, borderRadius: 24 }}>
          <Glyph name="search" size={20} colour={c.sub} />
          <TextInput
            accessibilityLabel={words.search} placeholder={rows && rows.length ? words.searchCount(rows.length) : words.search} placeholderTextColor={c.sub}
            style={{ flex: 1, color: c.ink, fontSize: 16, minHeight: 48, paddingVertical: 8, paddingRight: 6 }}
            maxFontSizeMultiplier={SCALE_CAP.row} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing"
            returnKeyType="search" value={query} onFocus={holdOrder}
            onChangeText={(text) => {
              setQuery(text);
              results.current?.scrollToOffset({ offset: 0, animated: false });
            }}
          />
          {rows && rows.length > 0 && incomplete && canRetry ? (
            <Pressable accessibilityRole="button" accessibilityLabel={discoveryCopy.recheck} onPress={retry}
              style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}>
              <Glyph name="refresh" size={20} colour={c.accentText} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
}
