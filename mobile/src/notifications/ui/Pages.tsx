/** Search and choose individual alerts without changing who the Fan follows (ADR-0031). */
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';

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
  const results = useRef<FlatList>(null);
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
    void setPage(id, mode).catch(() => setFailed(id));
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ flex: 1 }}>
        <FlatList
          ref={results} style={{ flex: 1 }} initialNumToRender={count} windowSize={3}
          onScrollBeginDrag={holdOrder} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingVertical: 24, gap: 4 }}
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
                  trailing={<Glyph name={open === id ? 'expand' : value === 'off' ? 'plus' : 'copied'} size={20} colour={c.accentText} />} />
                {open === id ? <Options title={name} items={modes} value={value} choose={(mode) => change(id, mode)} /> : null}
                {failed === id ? <Type accessibilityRole="alert" style={{ padding: 16, color: c.danger }}>{words.failed}</Type> : null}
              </Group>
            );
          }}
        />
        {(['top', 'bottom'] as const).map((edge) => (
          <View key={edge} pointerEvents="none" style={{
            position: 'absolute', [edge]: 0, left: 0, right: 0, height: 28,
            backgroundImage: `linear-gradient(to ${edge}, ${bg}00, ${bg} 96%)`,
          }} />
        ))}
      </View>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: Math.max(10, bottom) }}>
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
    </KeyboardAvoidingView>
  );
}
