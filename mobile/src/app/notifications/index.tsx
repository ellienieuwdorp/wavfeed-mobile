/** A first sign-in edits a private draft. Settings applies each change to the signed-in Fan immediately (ADR-0031). */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, type ScrollViewInstance, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Type } from '@/components/Type';
import { WelcomeHeading } from '@/components/WelcomeHeading';
import { WideButton } from '@/components/WideButton';
import { useNow } from '@/lib/useNow';
import { Header, useChoices } from '@/notifications/ui/Flow';
import { ScheduleError, selected, type Preferences } from '@/notifications/types';
import { backgroundDetail } from '@/notifications/ui/choices';
import { notificationSettings } from '@/notifications/ui/systemSettings';
import { Controls, Master } from '@/notifications/ui/Controls';
import { words } from '@/notifications/ui/copy';
import { useKeepUp } from '@/state/KeepUpProvider';
import { useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const feed = () => router.dismissTo('/');

export default function Notifications() {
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
  const background = useKeepUp();
  const { setup, draft, setDraft, optIn, intent, enabled, p, loaded, permission, update, request } = useChoices();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'delayed' | 'failed' | null>(null);
  const fail = (error: unknown) => setFailure(error instanceof ScheduleError ? 'delayed' : 'failed');
  const saved = setup && failure === 'delayed';
  const blocked = permission === 'denied' || permission === 'channel';
  const unavailable = loaded && permission === 'unavailable';
  // The setup switch requests opt-in. The separate recovery link only opens Settings.
  const resumeSetup = useRef(false);
  useEffect(() => {
    if (setup && resumeSetup.current && permission === 'granted') {
      resumeSetup.current = false;
      optIn(true);
    }
  }, [setup, permission, optIn]);
  const recover = (resume = false) => {
    resumeSetup.current = resume;
    void notificationSettings(permission === 'channel').catch((error: unknown) => {
      resumeSetup.current = false;
      fail(error);
    });
  };
  const toggle = async (on: boolean, retryOnly = false) => {
    if (busy || saved || !loaded || (on && unavailable)) return;
    if (on && blocked) return recover(setup);
    setBusy(true);
    setFailure(null);
    try {
      if (on && permission !== 'granted' && !await request()) return;
      if (setup) optIn(on);
      else if (on !== intent && !retryOnly) await update({ paused: !on });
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
  const retry = permission === 'retryable' || (intent && permission === 'undetermined');
  const detail = unavailable ? words.unavailable : permission === 'channel' ? words.channel : blocked ? recovery :
    retry ? words.retry : enabled ? backgroundDetail(p, background) : undefined;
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
              <View style={{ paddingHorizontal: 24, paddingTop: 20, paddingBottom: 22 }}>
                <WelcomeHeading title={words.title} sub={words.intro} />
              </View>
            ) : null}
            <View style={{ marginTop: setup ? 0 : 12 }}>
              <Master on={intent} toggle={(on) => void toggle(on)} busy={busy || saved || !loaded || (unavailable && !intent)}
                detail={detail} recover={blocked ? () => recover() : undefined} retry={retry ? () => void toggle(true, p.paused) : undefined} />
            </View>
            <View pointerEvents={!enabled || busy || saved ? 'none' : 'auto'} accessibilityElementsHidden={!enabled || saved}
              importantForAccessibility={!enabled || saved ? 'no-hide-descendants' : 'auto'} style={{ opacity: enabled && !saved ? 1 : 0.78 }}>
              <Controls show={show} p={p} now={now} change={change} choosePages={() => router.push(setup ? '/notifications/pages?setup=1' : '/notifications/pages')} />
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
        </>
      )}
    </View>
  );
}
