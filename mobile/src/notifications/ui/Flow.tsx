/**
 * Keep the setup draft and warmed Page list alive across both native screens, in first-run setup's own stack and in
 * Settings' (ADR-0031). The standalone routes edit the draft while setup is pending. Otherwise they lead to Settings.
 */
import { router, useFocusEffect, usePathname, type Href } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/Glyph';
import { useDockClearance } from '@/components/player/Dock';
import { glassBar } from '@/components/TabStack';
import { Type } from '@/components/Type';
import { closeSheet } from '@/lib/sheet';
import { useAppState } from '@/state/appState';
import { standingOf } from '@/state/standing';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import { NO_REMINDERS, pageChoices, selected, type PageMode } from '../types';
import { words } from './copy';
import { finishSetup } from './firstRun';
import { usePageList } from './pageImages';

const ios = Platform.OS === 'ios';

function useFlow(settings: boolean) {
  const state = useNotifications();
  const { db, gather, settingUp } = useAppState();
  const connected = standingOf(gather.identity, gather.pausedReason) === 'connected';
  // Held for the visit, so finishing setup does not redraw it on the way out.
  const [setup] = useState(!settings && settingUp);
  const [optedIn, optIn] = useState(false);
  const [draft, setDraft] = useState(NO_REMINDERS);
  const [open, setOpen] = useState(0);
  const enter = useCallback(() => {
    setOpen((n) => n + 1);
    return () => setOpen((n) => n - 1);
  }, []);
  const list = usePageList(state.preferences.pages, usePathname().endsWith('/notifications/pages'), open > 0);
  const finish = useCallback(() => {
    void finishSetup(db);
    router.dismissTo('/');
  }, [db]);
  return { ...state, settings, setup, finish, connected, optedIn, optIn, draft, setDraft, list, enter };
}

const Flow = createContext<ReturnType<typeof useFlow> | null>(null);

export function NotificationFlow({ settings = false, children }: { settings?: boolean; children: ReactNode }) {
  return <Flow value={useFlow(settings)}>{children}</Flow>;
}

/** `leave` names where a screen that no longer applies goes: signed out, or a bare link to the setup routes. */
export function useChoices() {
  const flow = useContext(Flow);
  if (!flow) throw new Error('Missing notification flow');
  const { settings, setup, connected, draft, setDraft, preferences, optedIn, loaded, permission, enter } = flow;
  useEffect(enter, [enter]);
  const p = setup ? draft : preferences;
  const intent = setup ? optedIn : p.paused === false || selected(p);
  const enabled = loaded && permission === 'granted' && intent;
  const setPage = setup ? async (id: string, mode: PageMode) => {
    setDraft((old) => ({ ...old, pages: pageChoices(old, id, mode) }));
  } : flow.setPage;
  const home: Href = setup ? '/notifications' : '/settings/notifications';
  const pagesPath: Href = setup ? '/notifications/pages' : '/settings/notifications/pages';
  const signedOut: Href = settings ? '/settings' : '/';
  const leave = !connected ? signedOut : settings || setup ? null : home;
  return { ...flow, intent, enabled, p, setPage, home, pagesPath, leave };
}

/**
 * Pops to `to` once its screen has focus. A replace would leave a second copy of that screen under Back. A link that
 * opened the app has no Settings to pop to, so the anchor builds it under the screen.
 */
export function Return({ to }: { to: Href }) {
  useFocusEffect(useCallback(() => router.dismissTo(to, { withAnchor: true }), [to]));
  return null;
}

/**
 * What covers a choice screen inside Settings: a transparent navigation bar above, and below it the docked player and,
 * on iOS, the tab bar with its accessory, both in the safe area. Android lays the screen out above its tab bar, so
 * `reach` is the height from the native header to the window's edge. `measureInWindow` cannot say: it misses the status
 * bar the native header takes in.
 */
export function useCover() {
  const { settings } = useContext(Flow) ?? {};
  const header = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  const dock = useDockClearance();
  if (!settings) return { top: 0, bottom: 0, dock: 0, reach: null };
  return { top: glassBar ? header : 0, bottom: (ios ? insets.bottom : 0) + dock, dock, reach: ios ? null : frame.height - header };
}

/** Setup's Pages have no native bar, as the step before them has none. */
export function Header() {
  const { c } = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, minHeight: ios ? 48 : 56 }}>
      <Pressable onPress={closeSheet} accessibilityLabel={words.back} accessibilityRole="button"
        android_ripple={ripple(c.track, 22)}
        style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
        <View style={{ transform: [{ rotate: '180deg' }] }}><Glyph name="chevron" size={ios ? 20 : 26} colour={ios ? c.accentText : c.ink} /></View>
      </Pressable>
      <Type accessibilityRole="header" scale="head"
        style={{ flex: 1, textAlign: ios ? 'center' : 'left', marginRight: ios ? 54 : 0, fontSize: ios ? 17 : 22, fontWeight: ios ? '600' : '400', color: c.ink }}>
        {words.pages}
      </Type>
    </View>
  );
}
