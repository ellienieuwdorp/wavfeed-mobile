/** A first sign-in edits a private draft. Settings applies each change to the signed-in Fan immediately (ADR-0031). */
import { applicationId } from 'expo-application';
import { openSettings } from 'expo-linking';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, type ScrollViewInstance, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/Glyph';
import { Group, GroupFoot, GroupHead } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { WelcomeHeading } from '@/components/WelcomeHeading';
import { WideButton } from '@/components/WideButton';
import { copy } from '@/copy';
import { closeSheet } from '@/lib/sheet';
import { useNow } from '@/lib/useNow';
import { useNotifications } from '@/notifications/context';
import { ScheduleError, selected, NO_REMINDERS, type Preferences } from '@/notifications/types';
import { Controls } from '@/notifications/ui/Controls';
import { Row } from '@/notifications/ui/Rows';
import { words } from '@/notifications/ui/copy';
import { Pages } from '@/notifications/ui/Pages';
import { useAppState } from '@/state/appState';
import { useKeepUp } from '@/state/KeepUpProvider';
import { standingOf } from '@/state/standing';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const feed = () => router.dismissTo('/');

function Header({ pages }: { pages: boolean }) {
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
        {pages ? words.pages : words.title}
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

function Permission() {
  const { permission, request, preferences } = useNotifications();
  const [failed, setFailed] = useState(false);
  if (permission === 'granted') return null;
  if (permission === 'unavailable') return <GroupFoot text={words.unavailable} />;
  const denied = permission === 'denied';
  if (!denied && !selected(preferences)) return null;
  const blocked = ios && parseInt(String(Platform.Version), 10) >= 18 ? words.blockedIos : words.blocked;
  const recover = () => {
    setFailed(false);
    void (denied ? notificationSettings() : request()).catch(() => setFailed(true));
  };
  return (
    <>
      {denied ? <GroupFoot text={selected(preferences) ? blocked : words.denied} /> : null}
      <View style={{ marginHorizontal: 16, marginTop: 10 }}>
        <WideButton kind="tonal" label={denied ? copy.settings.openSettings : words.request} onPress={recover} />
      </View>
      {failed ? <GroupFoot text={words.failed} /> : null}
    </>
  );
}

function Screen({ setup, pages }: { setup: boolean; pages: boolean }) {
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
  const { loaded, permission, preferences, update } = useNotifications();
  const [draft, setDraft] = useState(NO_REMINDERS);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'delayed' | 'failed' | null>(null);
  const fail = (error: unknown) => setFailure(error instanceof ScheduleError ? 'delayed' : 'failed');
  const saved = setup && failure === 'delayed';
  const p = setup ? draft : preferences;
  const change = (patch: Partial<Preferences>) => {
    if (busy || saved) return;
    setFailure(null);
    if (!setup) {
      void update(patch).catch(fail);
      return;
    }
    setDraft((old) => ({ ...old, ...patch }));
  };
  const enabled = selected(draft);
  const confirm = () => {
    if (!enabled || busy || !loaded) return;
    setBusy(true);
    const { wishlist, frequency, weekday, minute, friday, fridayMinute } = draft;
    void update({ wishlist, frequency, weekday, minute, friday, fridayMinute }).then(feed, (error: unknown) => {
      setBusy(false);
      fail(error);
    });
  };
  const bottom = insets.bottom + (setup ? 20 : 28);
  const blocked = permission === 'unavailable' || permission === 'denied';
  return (
    <View style={{ flex: 1, backgroundColor: dark ? c.bg : c.raised, paddingTop: insets.top }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {!setup ? <Header pages={pages} /> : null}
      {!setup && !loaded ? <ActivityIndicator /> : pages ? (
        <Pages bottom={bottom} permission={<Permission />} />
      ) : (
        <>
          <ScrollView ref={scroll} style={{ flex: 1 }} onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16} contentContainerStyle={{ width: '100%', maxWidth: setup ? 520 : 560, alignSelf: 'center', paddingBottom: setup ? 16 : bottom }}>
            {setup ? (
              <View style={{ paddingHorizontal: 24, paddingTop: 32, paddingBottom: ios ? 14 : 20 }}>
                <WelcomeHeading title={words.title} sub={words.intro} />
              </View>
            ) : <Permission />}
            <View pointerEvents={busy || saved ? 'none' : 'auto'} accessibilityElementsHidden={saved}
              importantForAccessibility={saved ? 'no-hide-descendants' : 'auto'} style={{ opacity: saved ? 0.6 : 1 }}>
              <Controls show={show} p={p} now={now} change={change} />
            </View>
            {!setup ? (
              <>
                <GroupHead label={words.pages} />
                <Group>
                  <Row title={words.select} detail={words.count(Object.keys(p.pages).length)} onPress={() => router.push('/notifications?pages=1')} />
                </Group>
                <GroupFoot text={words.pageHelp} />
                {!background && selected(p) ? <GroupFoot text={words.background} /> : null}
              </>
            ) : null}
            {!setup && failure ? <Type accessibilityRole="alert" style={{ color: c.danger, paddingHorizontal: 24, paddingTop: 12 }}>{words[failure]}</Type> : null}
          </ScrollView>
          {setup ? (
            <View style={{ alignSelf: 'center', width: '100%', maxWidth: 520, paddingHorizontal: 24, paddingTop: 12, paddingBottom: bottom }}>
              {enabled && loaded && blocked ? (
                <Type style={{ fontSize: 15, color: c.sub, marginBottom: 10 }}>{permission === 'denied' ? words.denied : words.unavailable}</Type>
              ) : null}
              {failure ? <Type accessibilityRole="alert" style={{ color: c.danger, paddingBottom: 8 }}>{words[failure]}</Type> : null}
              <WideButton kind="filled" label={saved ? words.retry : blocked ? words.save : words.confirm}
                busy={busy} disabled={!enabled || !loaded} onPress={confirm} />
              <WideButton kind="plain" label={saved ? words.continue : words.skip} disabled={busy} onPress={feed} />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

export default function Notifications() {
  const { setup, pages } = useLocalSearchParams<{ setup?: string; pages?: string }>();
  const { gather } = useAppState();
  if (standingOf(gather.identity, gather.pausedReason) !== 'connected') return <Redirect href="/" />;
  return <Screen key={gather.identity?.fanId} setup={setup === '1'} pages={pages === '1' && setup !== '1'} />;
}
