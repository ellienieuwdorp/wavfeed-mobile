/** Keep held music above the follow hint. A first walk keeps the regular tab skeleton (ADR-0031). */
import { openURL } from 'expo-linking';
import { Pressable, View } from 'react-native';

import { EMPTY_PLACE, EmptyState } from '@/components/EmptyState';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { useAppState, useLiveQuery } from '@/state/appState';
import { gatherRunning, useSyncRunning } from '@/state/gather';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { discoveryCopy } from './copy';
import { checkAgain, guidance, readDiscovery } from './guidance';

function Action({ label, link = false, onPress }: { label: string; link?: boolean; onPress: () => void }) {
  const { c, type } = useTokens();
  return (
    <Pressable
      accessibilityRole={link ? 'link' : 'button'} onPress={onPress} android_ripple={ripple(c.track)}
      style={({ pressed }) => ({ minHeight: 48, justifyContent: 'center', opacity: pressedOpacity(pressed), maxWidth: '100%' })}
    >
      <Type style={{ fontSize: type.body, fontWeight: '500', color: c.accentText }}>{label}</Type>
    </Pressable>
  );
}

export function Discovery({ tab, empty }: { tab: 'feed' | 'releases'; empty: boolean }) {
  const { c, type } = useTokens();
  const app = useAppState();
  const { gather } = app;
  const busy = useSyncRunning();
  const key = `${gather.followsStatus}:${gather.followsFetchedAt}:${gather.followsAskedAt}:${busy}`;
  const result = useLiveQuery(async (db) => ({ key, facts: busy ? null : await readDiscovery(db).catch(() => false as const) }), key);
  const state = guidance(gather, result?.key === key ? result.facts : null, empty, busy);
  if (!state) {
    if (!empty) return null;
    const feed = tab === 'feed';
    return (
      <View style={EMPTY_PLACE}>
        <EmptyState skeleton={tab} filling={feed ? copy.empty.fillingCurated : copy.empty.fillingReleases} nothing={feed ? copy.empty.curated : copy.empty.nothing} />
      </View>
    );
  }
  const explore = state === 'none' || state === 'people' || state === 'wishlist' || state === 'hint';
  return (
    <View style={{ paddingHorizontal: type.gutter, paddingTop: 16, gap: 4 }}>
      <Type style={{ color: c.sub, fontSize: empty ? type.body : 15 }}>{discoveryCopy[state]}</Type>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 }}>
        {explore ? <Action link label={discoveryCopy.explore} onPress={() => void openURL('https://bandcamp.com/discover').catch(() => undefined)} /> : null}
        {!busy && state !== 'checking' ? (
          <Action label={state === 'offline' || state === 'partial' ? discoveryCopy.retry : discoveryCopy.recheck} onPress={() => void checkAgain(app, gatherRunning).catch(() => undefined)} />
        ) : null}
      </View>
    </View>
  );
}
