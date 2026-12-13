/** The followed Page's notification choices and the unfollowed Page's one-shot public read (ADR-0031). */
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { WideButton } from '@/components/WideButton';
import { copy } from '@/copy';
import { announce } from '@/lib/a11y';
import { useNotifications } from '@/notifications/context';
import { words } from '@/notifications/ui/copy';
import type { PageMode } from '@/notifications/types';
import { useAppState } from '@/state/appState';
import { standingOf } from '@/state/standing';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { loadCatalog } from './catalog';
import { pageCopy } from './copy';
import type { Page } from './page';

const ios = Platform.OS === 'ios';
const choices: readonly PageMode[] = ['off', 'all', 'full'];

function Bell({ bandId, name }: Pick<Page, 'bandId' | 'name'>) {
  const { preferences, setPage, loaded, permission } = useNotifications();
  const mode = preferences.pages[bandId] ?? 'off';
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const problem = preferences.paused ? words.paused : permission === 'unavailable' ? words.unavailable : mode !== 'off' && permission === 'denied' ? words.blocked : null;
  const { c, type } = useTokens();
  const choose = async (choice: PageMode) => {
    if (busy) return;
    if (choice === mode) {
      setExpanded(false);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await setPage(bandId, choice);
      setExpanded(false);
    } catch {
      setFailed(true);
      announce(words.failed);
    } finally {
      setBusy(false);
    }
  };
  if (!loaded) return null;
  return (
    <View style={{ backgroundColor: c.raised, borderRadius: ios ? 14 : 20, overflow: 'hidden' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={pageCopy.alertsFor(name)}
        accessibilityValue={{ text: pageCopy.modes[mode] }}
        accessibilityState={{ expanded, busy, disabled: busy }}
        onPress={() => setExpanded(!expanded)}
        disabled={busy}
        android_ripple={ripple(c.track)}
        style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', gap: 12, paddingVertical: 10, paddingHorizontal: 16, alignItems: 'center', opacity: pressedOpacity(pressed) })}
      >
        <Glyph name={mode === 'off' ? 'bell' : 'bellOn'} colour={mode === 'off' ? c.sub : c.accentText} size={ios ? 20 : 24} />
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8, rowGap: 2, alignItems: 'center' }}>
          <Type style={{ fontSize: type.body, color: c.ink }}>{pageCopy.alerts}</Type>
          <Type style={{ fontSize: type.fact, color: c.sub }}>{pageCopy.modes[mode]}</Type>
        </View>
        <View style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}>
          <Glyph name="expand" size={ios ? 14 : 20} colour={c.sub} />
        </View>
      </Pressable>
      {expanded ? choices.map((choice) => (
        <Pressable
          key={choice}
          accessibilityRole="radio"
          accessibilityState={{ checked: mode === choice, disabled: busy }}
          onPress={() => void choose(choice)}
          disabled={busy}
          android_ripple={ripple(c.track)}
          style={({ pressed }) => ({ minHeight: 48, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressedOpacity(pressed) })}
        >
          <View style={{ width: 24, alignItems: 'center' }}>
            {mode === choice ? <Glyph name="copied" colour={c.accentText} size={ios ? 17 : 22} /> : null}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Type style={{ fontSize: type.body, color: c.ink }}>{pageCopy.modes[choice]}</Type>
            {choice === 'off' ? null : <Type style={{ fontSize: type.sub, color: c.sub }}>{choice === 'all' ? pageCopy.allDetail : pageCopy.fullDetail}</Type>}
          </View>
        </Pressable>
      )) : null}
      {failed || problem ? (
        <Type accessibilityRole="alert" style={{ color: c.sub, fontSize: type.sub, paddingHorizontal: 16, paddingBottom: 12 }}>{failed ? words.failed : problem}</Type>
      ) : null}
    </View>
  );
}

function CatalogButton({ bandId }: { bandId: string }) {
  const app = useAppState();
  const { c, type } = useTokens();
  const [state, setState] = useState<'loading' | Awaited<ReturnType<typeof loadCatalog>> | null>(null);
  const read = async () => {
    setState('loading');
    const outcome = await loadCatalog(app, bandId);
    setState(outcome);
    announce(pageCopy[outcome]);
  };
  return (
    <View style={{ gap: 8 }}>
      {state && state !== 'loading' ? <Type style={{ fontSize: type.sub, color: c.sub }}>{pageCopy[state]}</Type> : null}
      {state === 'loaded' || state === 'unavailable' ? null : (
        <WideButton kind="filled" busy={state === 'loading'} label={state === 'loading' ? pageCopy.loading : state === 'failed' ? copy.failed.tryAgain : pageCopy.catalog} onPress={() => void read()} />
      )}
    </View>
  );
}

export function PageActions({ page }: { page: Page }) {
  const { gather } = useAppState();
  const standing = standingOf(gather.identity, gather.pausedReason);
  if (standing === 'demo') return null;
  if (!page.followed) return <CatalogButton bandId={page.bandId} />;
  return standing === 'connected' ? <Bell bandId={page.bandId} name={page.name} /> : null;
}
