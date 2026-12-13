/** A first sign-in edits a private draft. Settings applies each change to the signed-in Fan immediately (ADR-0031). */
import { openSettings } from 'expo-linking';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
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
import { selected, NO_REMINDERS, type Preferences } from '@/notifications/types';
import { Controls, Row } from '@/notifications/ui/Controls';
import { words } from '@/notifications/ui/copy';
import { Pages } from '@/notifications/ui/Pages';
import { Preview } from '@/notifications/ui/Preview';
import type { Example } from '@/notifications/ui/example';
import { useAppState } from '@/state/appState';
import { standingOf } from '@/state/standing';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const feed = () => router.dismissTo('/');

function Header({ setup, pages, busy }: { setup: boolean; pages: boolean; busy: boolean }) {
  const { c } = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, minHeight: ios ? 48 : 56 }}>
      {!setup ? (
        <Pressable onPress={closeSheet} accessibilityLabel={words.back} accessibilityRole="button"
          android_ripple={ripple(c.track, 22)}
          style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
          <View style={{ transform: [{ rotate: '180deg' }] }}><Glyph name="chevron" size={ios ? 20 : 26} colour={ios ? c.accentText : c.ink} /></View>
        </Pressable>
      ) : null}
      <Type accessibilityRole="header" scale="head"
        style={{ flex: 1, paddingLeft: setup ? 12 : 0, fontSize: ios ? 17 : 22, fontWeight: ios ? '600' : '400', color: c.ink }}>
        {pages ? words.pages : words.title}
      </Type>
      {setup ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={feed} android_ripple={ripple(c.track)}
          style={({ pressed }) => ({ minHeight: 48, paddingHorizontal: 12, justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
          <Type style={{ fontSize: 16, color: c.accentText }}>{words.skip}</Type>
        </Pressable>
      ) : null}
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
  const { loaded, permission, preferences, update } = useNotifications();
  const [draft, setDraft] = useState(NO_REMINDERS);
  const [kind, setKind] = useState<Example>('wishlist');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const p = setup ? draft : preferences;
  const change = (patch: Partial<Preferences>) => {
    if (busy) return;
    setFailed(false);
    if (!setup) {
      void update(patch).catch(() => setFailed(true));
      return;
    }
    setDraft((old) => ({ ...old, ...patch }));
    if ('wishlist' in patch) setKind('wishlist');
    else if ('minute' in patch) setKind(p.frequency === 'off' ? 'friday' : 'roundup');
    else setKind('friday' in patch || 'fridayMinute' in patch ? 'friday' : 'roundup');
  };
  const enabled = selected(draft);
  const confirm = () => {
    if (!enabled) return feed();
    setBusy(true);
    const { wishlist, frequency, weekday, minute, friday, fridayMinute } = draft;
    void update({ wishlist, frequency, weekday, minute, friday, fridayMinute }).then(feed, () => {
      setBusy(false);
      setFailed(true);
    });
  };
  const bottom = insets.bottom + 28;
  const blocked = permission === 'unavailable' || permission === 'denied';
  return (
    <View style={{ flex: 1, backgroundColor: dark ? c.bg : c.raised, paddingTop: insets.top }}>
      <Header setup={setup} pages={pages} busy={busy} />
      {!setup && !loaded ? <ActivityIndicator /> : pages ? (
        <Pages bottom={bottom} permission={<Permission />} />
      ) : (
        <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 560, alignSelf: 'center', flexGrow: 1, paddingBottom: bottom }}>
          {setup ? (
            <>
              <Type accessibilityRole="header" scale="head"
                style={{ paddingHorizontal: 20, paddingTop: 12, fontSize: ios ? 32 : 30, lineHeight: 37, letterSpacing: -0.5, fontWeight: ios ? '700' : '500', color: c.ink }}>
                {words.setup}
              </Type>
              <Preview kind={kind} p={p} now={now} />
            </>
          ) : <Permission />}
          <Controls setup={setup} p={p} now={now} change={change} />
          {!setup ? (
            <>
              <GroupHead label={words.pages} />
              <Group>
                <Row title={words.select} detail={words.count(Object.keys(p.pages).length)} onPress={() => router.push('/notifications?pages=1')} />
              </Group>
              <GroupFoot text={words.pageHelp} />
              <GroupFoot text={words.background} />
            </>
          ) : (
            <View style={{ flexGrow: 1, justifyContent: 'flex-end', paddingTop: 16 }}>
              <GroupFoot text={words.lock} />
              {loaded && blocked ? <GroupFoot text={permission === 'denied' ? words.denied : words.unavailable} /> : null}
            </View>
          )}
          {failed ? <Type accessibilityRole="alert" style={{ color: c.danger, paddingHorizontal: 24, paddingTop: 12 }}>{words.failed}</Type> : null}
          {setup ? (
            <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
              <WideButton kind="filled" label={!enabled ? words.continue : blocked ? words.save : words.confirm}
                busy={busy} disabled={enabled && !loaded} onPress={confirm} />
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
