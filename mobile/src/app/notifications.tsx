/** A first sign-in edits a private draft. Settings applies each change to the signed-in Fan immediately (ADR-0031). */
import { applicationId } from 'expo-application';
import { openSettings } from 'expo-linking';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, Pressable, ScrollView, type ScrollViewInstance, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { Type } from '@/components/Type';
import { WelcomeHeading } from '@/components/WelcomeHeading';
import { WideButton } from '@/components/WideButton';
import { closeSheet } from '@/lib/sheet';
import { useNow } from '@/lib/useNow';
import { useNotifications } from '@/notifications/context';
import { ScheduleError, pageChoices, selected, NO_REMINDERS, type Preferences } from '@/notifications/types';
import { Controls } from '@/notifications/ui/Controls';
import { words } from '@/notifications/ui/copy';
import { Pages } from '@/notifications/ui/Pages';
import { usePageList } from '@/notifications/ui/pageImages';
import { useAppState } from '@/state/appState';
import { useKeepUp } from '@/state/KeepUpProvider';
import { standingOf } from '@/state/standing';
import { onboardingSpace } from '@/theme/textSize';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const feed = () => router.dismissTo('/');

function Header({ back }: { back?: () => void }) {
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

async function notificationSettings() {
  // UIApplication.openNotificationSettingsURLString on iOS 15.4 and later.
  if (ios) {
    await Linking.openURL('app-settings:notifications').catch(() => openSettings());
    return;
  }
  if (Platform.OS === 'android' && Number(Platform.Version) >= 26 && applicationId) {
    await Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
      { key: 'android.provider.extra.APP_PACKAGE', value: applicationId },
    ]).catch(() => openSettings());
    return;
  }
  await openSettings();
}

function Master({ on, toggle, detail, busy }: {
  on: boolean; toggle: (next: boolean) => void; detail?: string; busy: boolean;
}) {
  const { c } = useTokens();
  return (
    <Pressable onPress={() => toggle(!on)} disabled={busy}
      accessibilityRole="switch" accessibilityState={{ checked: on, disabled: busy }}
      accessibilityLabel={words.enable} accessibilityHint={detail} android_ripple={ripple(c.track)}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, paddingHorizontal: 16,
        minHeight: ios ? 62 : 64, paddingVertical: ios ? 12 : 8, backgroundColor: c.surface,
        borderRadius: ios ? 22 : 18, overflow: 'hidden', opacity: pressedOpacity(pressed),
      })}>
      <View style={{ flex: 1, gap: 4 }}>
        <Type style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{words.enable}</Type>
        {detail ? <Type style={{ fontSize: 15, lineHeight: 20, color: c.sub }}>{detail}</Type> : null}
      </View>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <NativeSwitch label={words.enable} value={on} onChange={toggle} />
      </View>
    </Pressable>
  );
}

function Screen({ setup }: { setup: boolean }) {
  const { c, dark } = useTokens();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const show = (edge: number, animated: boolean) => {
    scroll.current?.measureInWindow((_, top, __, height) => {
      const by = edge + 16 - top - height;
      if (by > 0) scroll.current?.scrollTo({ y: offset.current + by, animated });
    });
  };
  const background = useKeepUp().on;
  const { loaded, permission, preferences, update, request, setPage } = useNotifications();
  const { height, width, fontScale } = useWindowDimensions();
  // On narrow phones the topic descriptions wrap beside the switches.
  const wrapAllowance = Math.min(60, Math.max(0, 410 - width) * 3);
  const space = setup ? onboardingSpace(height - insets.top - insets.bottom - wrapAllowance, fontScale) : 0;
  const spacing = 14 + space * 1.5;
  const [pages, openPages] = useState(false);
  const [optedIn, optIn] = useState(false);
  const [draft, setDraft] = useState(NO_REMINDERS);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'delayed' | 'failed' | null>(null);
  const fail = (error: unknown) => setFailure(error instanceof ScheduleError ? 'delayed' : 'failed');
  const saved = setup && failure === 'delayed';
  const p = setup ? draft : preferences;
  const list = usePageList(p.pages, pages);
  const active = setup ? optedIn : !p.paused && (optedIn || selected(p) || p.paused === false);
  const enabled = loaded && permission === 'granted' && active;
  const blocked = permission === 'denied';
  const unavailable = loaded && permission === 'unavailable';
  const toggle = async (on: boolean) => {
    if (busy || saved || !loaded || unavailable) return;
    setBusy(true);
    setFailure(null);
    try {
      optIn(on);
      if (on && blocked) await notificationSettings();
      else if (on && permission !== 'granted') await request();
      if (!setup) await update({ paused: !on });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const change = (patch: Partial<Preferences>) => {
    if (busy || saved || !enabled) return;
    setFailure(null);
    if (!setup) {
      void update(patch).catch(fail);
      return;
    }
    setDraft((old) => ({ ...old, ...patch }));
  };
  const activate = enabled && selected(draft);
  const confirm = () => {
    if (busy || !loaded) return;
    if (!activate || saved) {
      feed();
      return;
    }
    setBusy(true);
    const { wishlist, frequency, weekday, minute, friday, fridayDay, fridayMinute, pages: choices } = draft;
    void update({ wishlist, frequency, weekday, minute, friday, fridayDay, fridayMinute, pages: choices, paused: false }).then(feed, (error: unknown) => {
      setBusy(false);
      fail(error);
    });
  };
  const bottom = insets.bottom + (setup ? 20 : 28);
  const recovery = ios && parseInt(String(Platform.Version), 10) >= 18 ? words.allowIos : words.allow;
  const detail = unavailable ? words.unavailable : blocked ? recovery : !setup && !background && selected(p) ? words.background : undefined;
  const bg = dark ? c.bg : c.raised;
  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {!setup ? <Header /> : null}
      {!setup && !loaded ? <ActivityIndicator /> : (
        <>
          <ScrollView ref={scroll} style={{ flex: 1 }} onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16} contentContainerStyle={{ width: '100%', maxWidth: setup ? 520 : 560, alignSelf: 'center', paddingBottom: setup ? 16 : bottom }}>
            {setup ? (
              <View style={{ paddingHorizontal: 24, paddingTop: spacing, paddingBottom: spacing }}>
                <WelcomeHeading title={words.title} sub={words.intro} />
              </View>
            ) : null}
            <View style={{ marginTop: setup ? 0 : 12, marginBottom: setup ? spacing / 2 : 12 }}>
              <Master on={enabled} toggle={(on) => void toggle(on)} busy={busy || saved || !loaded || unavailable} detail={detail} />
            </View>
            <View pointerEvents={!enabled || busy || saved ? 'none' : 'auto'} accessibilityElementsHidden={!enabled || saved}
              importantForAccessibility={!enabled || saved ? 'no-hide-descendants' : 'auto'} style={{ opacity: enabled && !saved ? 1 : 0.78 }}>
              <Controls space={space} show={show} p={p} now={now} change={change} choosePages={() => openPages(true)} />
            </View>
            {!setup && failure ? <Type accessibilityRole="alert" style={{ color: c.danger, paddingHorizontal: 24, paddingTop: 12 }}>{words[failure]}</Type> : null}
          </ScrollView>
          {setup ? (
            <View style={{ alignSelf: 'center', width: '100%', maxWidth: 520, paddingHorizontal: 24, paddingTop: 12, paddingBottom: bottom }}>
              {failure ? <Type accessibilityRole="alert" style={{ color: c.danger, paddingBottom: 8 }}>{words[failure]}</Type> : null}
              <WideButton kind="filled" label={activate && !saved ? words.confirm : words.continue}
                busy={busy} disabled={!loaded} onPress={confirm} />
            </View>
          ) : null}
          {pages && enabled ? (
            <Modal statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => openPages(false)}>
              <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
                <Header back={() => openPages(false)} />
                <Pages list={list} bottom={insets.bottom} pages={p.pages} setPage={setup ? async (id, mode) => {
                  setDraft((old) => ({ ...old, pages: pageChoices(old, id, mode) }));
                } : setPage} />
              </View>
            </Modal>
          ) : null}
        </>
      )}
    </View>
  );
}

export default function Notifications() {
  const { setup } = useLocalSearchParams<{ setup?: string }>();
  const { gather } = useAppState();
  if (standingOf(gather.identity, gather.pausedReason) !== 'connected') return <Redirect href="/" />;
  return <Screen key={gather.identity?.fanId} setup={setup === '1'} />;
}
