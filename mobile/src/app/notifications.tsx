/** A first sign-in edits a private draft. Settings applies each change to the signed-in Fan immediately (ADR-0031). */
import { openSettings } from 'expo-linking';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/Glyph';
import { Group, GroupFoot, GroupHead } from '@/components/SettingsList';
import { Type } from '@/components/Type';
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

function Permission() {
  const { permission, request, preferences } = useNotifications();
  const [failed, setFailed] = useState(false);
  if (permission === 'granted') return null;
  if (permission === 'unavailable') return <GroupFoot text={words.unavailable} />;
  const denied = permission === 'denied';
  if (!denied && !selected(preferences)) return null;
  const recover = () => {
    setFailed(false);
    void (denied ? openSettings() : request()).catch(() => setFailed(true));
  };
  return (
    <>
      {denied ? <GroupFoot text={words.blocked} /> : null}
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
  const bottom = insets.bottom + 28;
  const blocked = permission === 'unavailable' || permission === 'denied';
  return (
    <View style={{ flex: 1, backgroundColor: dark ? c.bg : c.raised, paddingTop: insets.top }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {!setup ? <Header pages={pages} /> : null}
      {!setup && !loaded ? <ActivityIndicator /> : pages ? (
        <Pages bottom={bottom} permission={<Permission />} />
      ) : (
        <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 560, alignSelf: 'center', flexGrow: 1, paddingBottom: bottom }}>
          {setup ? (
            <View style={{ alignItems: 'center', justifyContent: 'center', paddingTop: 32, paddingBottom: 28, gap: 18, flexGrow: 1 }}>
              <View style={{ backgroundColor: c.tint, width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' }}>
                <Glyph name="bellOn" size={36} colour={c.accentText} />
              </View>
              <Type accessibilityRole="header" scale="head"
                style={{ paddingHorizontal: 20, fontSize: ios ? 34 : 32, textAlign: 'center', letterSpacing: -0.5, fontWeight: ios ? '700' : '500', color: c.ink }}>
                {words.title}
              </Type>
            </View>
          ) : <Permission />}
          <View pointerEvents={busy || saved ? 'none' : 'auto'} accessibilityElementsHidden={saved}
            importantForAccessibility={saved ? 'no-hide-descendants' : 'auto'} style={{ opacity: saved ? 0.6 : 1 }}>
            <Controls p={p} now={now} change={change} />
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
          ) : (
            <View style={{ flexGrow: 1, justifyContent: 'flex-end', paddingTop: 16 }}>
              {enabled && loaded && blocked ? <GroupFoot text={permission === 'denied' ? words.denied : words.unavailable} /> : null}
            </View>
          )}
          {failure ? <Type accessibilityRole="alert" style={{ color: c.danger, paddingHorizontal: 24, paddingTop: 12 }}>{words[failure]}</Type> : null}
          {setup ? (
            <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
              <WideButton kind="filled" label={saved ? words.retry : blocked ? words.save : words.confirm}
                busy={busy} disabled={!enabled || !loaded} onPress={confirm} />
              <WideButton kind="plain" label={saved ? words.continue : words.skip} disabled={busy} onPress={feed} />
            </View>
          ) : null}
        </ScrollView>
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
