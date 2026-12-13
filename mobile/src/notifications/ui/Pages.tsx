/** Search and choose individual alerts without changing who the Fan follows (ADR-0031). */
import { useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, TextInput, View } from 'react-native';

import { discoveryCopy } from '@/components/discovery/copy';
import { checkAgain } from '@/components/discovery/guidance';
import { Glyph } from '@/components/Glyph';
import { Group, GroupFoot } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { WideButton } from '@/components/WideButton';
import { useAppState, useLiveQuery } from '@/state/appState';
import { gatherRunning, useSyncRunning } from '@/state/gather';
import { SCALE_CAP } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import type { PageMode } from '../types';
import { Options, Row } from './Controls';
import { words } from './copy';
import { followedPages } from './followed';

const modes = [
  { key: 'all', label: words.all },
  { key: 'full', label: words.full },
  { key: 'off', label: words.off },
] as const;

export function Pages({ bottom, permission }: { bottom: number; permission: ReactElement }) {
  const { c } = useTokens();
  const app = useAppState();
  const busy = useSyncRunning();
  const [attempt, setAttempt] = useState(0);
  const { preferences: { pages }, setPage } = useNotifications();
  const rows = useLiveQuery((db) => followedPages(db).catch(() => false as const), attempt);
  const retry = () => {
    if (rows === false) setAttempt((n) => n + 1);
    else void checkAgain(app, gatherRunning).catch(() => undefined);
  };
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [initial] = useState(pages);
  const term = query.trim().toLocaleLowerCase();
  const matches = rows ? rows.filter(({ name, url }) => `${name} ${url ?? ''}`.toLocaleLowerCase().includes(term)) : [];
  // Keep the row under the finger when its selection changes.
  matches.sort((a, b) => Number(b.id in initial) - Number(a.id in initial));
  const change = (id: string, mode: PageMode) => {
    setFailed(null);
    void setPage(id, mode).catch(() => setFailed(id));
  };
  return (
    <>
      <View style={{ marginHorizontal: 16, marginTop: 10, paddingHorizontal: 14, gap: 8, flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface, borderRadius: 16 }}>
        <Glyph name="search" size={20} colour={c.sub} />
        <TextInput
          accessibilityLabel={words.search} placeholder={words.search} placeholderTextColor={c.sub}
          style={{ flex: 1, color: c.ink, fontSize: 16, minHeight: 48, paddingVertical: 8 }}
          maxFontSizeMultiplier={SCALE_CAP.row} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing"
          value={query} onChangeText={setQuery}
        />
      </View>
      <GroupFoot text={words.count(Object.keys(pages).length)} />
      <FlatList
        ListHeaderComponent={permission}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingTop: 12, paddingBottom: bottom, gap: 4 }}
        data={matches} keyExtractor={(item) => item.id}
        ListEmptyComponent={rows === null ? <ActivityIndicator /> : rows && rows.length ? <GroupFoot text={words.noResults} /> : (
          <>
            <GroupFoot text={rows === false ? words.failedPages : busy ? discoveryCopy.checking : words.empty} />
            {!busy && app.gather.lastError !== 'other_fan' ? (
              <View style={{ padding: 16 }}>
                <WideButton kind="tonal" label={rows === false ? discoveryCopy.retry : discoveryCopy.recheck} onPress={retry} />
              </View>
            ) : null}
          </>
        )}
        renderItem={({ item: { id, name, url, duplicates } }) => {
          const { key: value, label: mode } = modes.find(({ key }) => key === pages[id]) ?? modes[2];
          const detail = duplicates > 1 ? [url, words.pageId(id), mode].filter(Boolean).join(' · ') : mode;
          return (
            <Group>
              <Row title={name} detail={detail} onPress={() => setOpen(open === id ? null : id)}
                trailing={<Glyph name={open === id ? 'expand' : value === 'off' ? 'plus' : 'copied'} size={20} colour={c.accentText} />} />
              {open === id ? <Options stacked title={name} items={modes} value={value} choose={(mode) => change(id, mode)} /> : null}
              {failed === id ? <Type accessibilityRole="alert" style={{ padding: 16, color: c.danger }}>{words.failed}</Type> : null}
            </Group>
          );
        }}
      />
    </>
  );
}
