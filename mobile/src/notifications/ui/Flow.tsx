/** Keep the setup draft and warmed Page list alive across both native screens (ADR-0031). */
import { useLocalSearchParams, usePathname } from 'expo-router';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { closeSheet } from '@/lib/sheet';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import { NO_REMINDERS, pageChoices, selected, type PageMode } from '../types';
import { words } from './copy';
import { usePageList } from './pageImages';

const ios = Platform.OS === 'ios';

function useFlow() {
  const state = useNotifications();
  const [optedIn, optIn] = useState(false);
  const [draft, setDraft] = useState(NO_REMINDERS);
  const list = usePageList(state.preferences.pages, usePathname() === '/notifications/pages');
  return { ...state, optedIn, optIn, draft, setDraft, list };
}

const Flow = createContext<ReturnType<typeof useFlow> | null>(null);

export function NotificationFlow({ children }: { children: ReactNode }) {
  return <Flow value={useFlow()}>{children}</Flow>;
}

export function useChoices() {
  const setup = useLocalSearchParams<{ setup?: string }>().setup === '1';
  const flow = useContext(Flow);
  if (!flow) throw new Error('Missing notification flow');
  const { draft, setDraft, preferences, optedIn, loaded, permission } = flow;
  const p = setup ? draft : preferences;
  const active = setup ? optedIn : !p.paused && (optedIn || selected(p) || p.paused === false);
  const enabled = loaded && permission === 'granted' && active;
  const setPage = setup ? async (id: string, mode: PageMode) => {
    setDraft((old) => ({ ...old, pages: pageChoices(old, id, mode) }));
  } : flow.setPage;
  return { ...flow, setup, enabled, p, setPage };
}

export function Header({ back }: { back?: () => void }) {
  const { c } = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, minHeight: ios ? 48 : 56 }}>
      <Pressable onPress={back ?? closeSheet} accessibilityLabel={words.back} accessibilityRole="button"
        android_ripple={ripple(c.track, 22)}
        style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
        <View style={{ transform: [{ rotate: '180deg' }] }}><Glyph name="chevron" size={ios ? 20 : 26} colour={ios ? c.accentText : c.ink} /></View>
      </Pressable>
      <Type accessibilityRole="header" scale="head"
        style={{ flex: 1, textAlign: ios ? 'center' : 'left', marginRight: ios ? 54 : 0, fontSize: ios ? 17 : 22, fontWeight: ios ? '600' : '400', color: c.ink }}>
        {back ? words.pages : words.title}
      </Type>
    </View>
  );
}
