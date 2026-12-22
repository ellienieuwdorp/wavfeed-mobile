/**
 * A first sign-in edits a private draft on the whole screen. Settings applies each change to the signed-in Fan
 * immediately, inside its own stack, where the tab bar and the player cover the foot of the list (ADR-0031).
 */
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, ScrollView, type ScrollViewInstance, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeepUpStep } from '@/components/KeepUpAsk';
import { Type } from '@/components/Type';
import { WelcomeHeading } from '@/components/WelcomeHeading';
import { WideButton } from '@/components/WideButton';
import { useLaunchSettled } from '@/lib/launch';
import { useNow } from '@/lib/useNow';
import { useKeepUp } from '@/state/KeepUpProvider';
import { useTokens } from '@/theme/tokens';

import { ScheduleError, selected, type Preferences } from '../types';
import { backgroundDetail } from './choices';
import { Controls, Master } from './Controls';
import { words } from './copy';
import { Return, useChoices, useCover } from './Flow';
import { notificationSettings } from './systemSettings';

export function Notifications() {
  const { c, dark } = useTokens();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const scroll = useRef<ScrollViewInstance>(null);
  const cover = useCover();
  // A list under a transparent bar rests at a negative offset before it sends its first scroll event.
  const offset = useRef(-cover.top);
  const show = (edge: number, animated: boolean) => {
    scroll.current?.measureInWindow((_, top, __, height) => {
      const by = edge + 16 + cover.bottom - top - height;
      if (by > 0) scroll.current?.scrollTo({ y: offset.current + by, animated });
    });
  };
  const background = useKeepUp();
  const { setup, finish, leave, pagesPath, draft, setDraft, optIn, intent, enabled, p, loaded, permission, update, request } = useChoices();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'delayed' | 'failed' | null>(null);
  const fail = (error: unknown) => setFailure(error instanceof ScheduleError ? 'delayed' : 'failed');
  // Android's background question comes before this step, once its answer is read and the launch cover has gone (ADR-0029).
  const waiting = setup && Platform.OS === 'android' && background.answer == null;
  const uncovered = useLaunchSettled();
  const asking = waiting && uncovered && background.answer === null;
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
  // Setup is the only screen in the stack. Back skips it as Continue does with nothing chosen. The question has its own.
  useFocusEffect(useCallback(() => {
    if (!setup || asking) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy && !waiting) finish();
      return true;
    });
    return () => back.remove();
  }, [setup, asking, busy, waiting, finish]));
  // Until the choices are read nothing here can be saved, so Continue only skips.
  const activate = enabled && selected(draft);
  const confirm = () => {
    if (busy) return;
    if (!activate || saved) {
      finish();
      return;
    }
    setBusy(true);
    const { wishlist, frequency, weekday, minute, friday, fridayDay, fridayMinute, pages: choices } = draft;
    void update({ wishlist, frequency, weekday, minute, friday, fridayDay, fridayMinute, pages: choices, paused: false }).then(finish, (error: unknown) => {
      setBusy(false);
      fail(error);
    });
  };
  const retry = permission === 'retryable' || (intent && permission === 'undetermined');
  const detail = unavailable ? words.unavailable : permission === 'channel' ? words.channel : blocked ? words.blocked :
    retry ? words.retry : enabled ? backgroundDetail(p, background) : undefined;
  const bg = dark ? c.bg : c.raised;
  const alert = failure ? <Type accessibilityRole="alert" style={{ color: c.danger }}>{words[failure]}</Type> : null;
  const choices = (
    <>
      <Master on={intent} toggle={(on) => void toggle(on)} busy={busy || saved || !loaded || (unavailable && !intent)}
        detail={detail} recover={blocked ? () => recover() : undefined} retry={retry ? () => void toggle(true, p.paused) : undefined} />
      <View pointerEvents={!enabled || busy || saved ? 'none' : 'auto'} style={{ opacity: enabled && !saved ? 1 : 0.55 }}>
        <Controls disabled={!enabled || saved} show={show} p={p} now={now} change={change} choosePages={() => router.push(pagesPath)} />
      </View>
    </>
  );
  const scrolling = {
    ref: scroll, scrollEventThrottle: 16,
    onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => { offset.current = e.nativeEvent.contentOffset.y; },
  };
  if (leave) return <Return to={leave} />;
  if (asking) return <KeepUpStep onAnswer={background.setOn} />;
  if (waiting) return <View style={{ flex: 1, backgroundColor: bg }} />;
  // The scroll view is the screen's own root so that iOS insets it for the bars and shrinks the tab bar with it.
  if (!setup) {
    return (
      <ScrollView {...scrolling} contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ width: '100%', maxWidth: 560, alignSelf: 'center', paddingTop: 12, paddingBottom: 40 + cover.dock }}>
        {loaded ? choices : <ActivityIndicator />}
        {alert ? <View style={{ paddingHorizontal: 24, paddingTop: 12 }}>{alert}</View> : null}
      </ScrollView>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <ScrollView {...scrolling} style={{ flex: 1 }} contentContainerStyle={{ width: '100%', maxWidth: 520, alignSelf: 'center', paddingBottom: 16 }}>
        <View style={{ paddingHorizontal: 24, paddingTop: 20, paddingBottom: 22 }}>
          <WelcomeHeading title={words.title} sub={words.intro} />
        </View>
        {choices}
      </ScrollView>
      <View style={{ alignSelf: 'center', width: '100%', maxWidth: 520, paddingHorizontal: 24, paddingTop: 12, paddingBottom: insets.bottom + 20 }}>
        {alert ? <View style={{ paddingBottom: 8 }}>{alert}</View> : null}
        <WideButton kind="filled" label={activate && !saved ? words.confirm : words.continue}
          busy={busy} onPress={confirm} />
      </View>
    </View>
  );
}
