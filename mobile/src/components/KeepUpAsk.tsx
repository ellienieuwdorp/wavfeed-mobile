/**
 * Android asks once after sign-in: setup draws the question as its own first step, and an install past setup gets it in
 * a window over the tabs. A Modal is laid out short of the system bars first and resized once it shows, and setup would
 * show empty as that window closes. `again` leads with release alerts for a no from before them. Settings repeats the
 * disclosure in a dialog (ADR-0029).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, type ReactNode } from 'react';
import { BackHandler, Modal, ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { copy } from '@/copy';
import { useTokens } from '@/theme/tokens';

import { ConfirmDialog } from './ConfirmDialog';
import { Glyph } from './Glyph';
import { Type } from './Type';
import { WelcomeHeading } from './WelcomeHeading';
import { WideButton } from './WideButton';

type Answer = (on: boolean) => void;

/** Only the first answer counts: a Back that lands after "Turn on" must not undo it. */
function useOneAnswer(onAnswer: Answer): Answer {
  const answered = useRef(false);
  return useCallback((on) => {
    if (answered.current) return;
    answered.current = true;
    onAnswer(on);
  }, [onAnswer]);
}

export function KeepUpAsk({ onboarding, again, onAnswer }: { onboarding?: boolean; again?: boolean; onAnswer: Answer }) {
  const answer = useOneAnswer(onAnswer);
  if (!onboarding) return <ConfirmDialog {...copy.keepUpAsk} onAnswer={onAnswer} />;
  return (
    <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => answer(false)}>
      <SafeAreaProvider>
        <Disclosure again={again} answer={answer} />
      </SafeAreaProvider>
    </Modal>
  );
}

/** Setup's first step, in setup's own screen. Back answers "Not now". */
export function KeepUpStep({ onAnswer }: { onAnswer: Answer }) {
  const answer = useOneAnswer(onAnswer);
  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      answer(false);
      return true;
    });
    return () => back.remove();
  }, [answer]));
  return <Disclosure answer={answer} />;
}

function Disclosure({ again, answer }: { again?: boolean; answer: Answer }) {
  const { c, dark } = useTokens();
  const { top, right, bottom, left } = useSafeAreaInsets();
  const s = copy.keepUpAsk;
  const row = (icon: ReactNode, label: string) => (
    <View accessible style={{
      flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 12,
      minHeight: 52, borderRadius: 6, backgroundColor: c.surface,
    }}>
      <View aria-hidden>{icon}</View>
      <Type style={{ flex: 1, fontSize: 16, lineHeight: 22, color: c.ink }}>{label}</Type>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: dark ? c.bg : c.raised, paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24 }}>
        <WelcomeHeading title={s.title} sub={again ? s.introAgain : s.intro} />
        <View style={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 24 }}>
          <Type accessibilityRole="header" style={{ fontSize: 15, fontWeight: '500', color: c.sub, marginBottom: 8 }}>{s.reads}</Type>
          <View style={{ gap: 2, borderRadius: 20, overflow: 'hidden' }}>
            {row(<Glyph name="refresh" size={22} colour={c.sub} />, s.feed)}
            {row(<Ionicons name="heart-outline" size={22} color={c.sub} />, s.wishlist)}
            {row(<Glyph name="people" size={22} colour={c.sub} />, s.pages)}
          </View>
          <Type style={{ color: c.sub, fontSize: 14, lineHeight: 20, marginTop: 10 }}>{s.privacy}</Type>
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 22 }}>
            <Glyph name="bell" size={20} colour={c.sub} />
            <Type style={{ flex: 1, color: c.sub, fontSize: 15, lineHeight: 21 }}>{s.reminders}</Type>
          </View>
        </View>
        <View style={{ gap: 10 }}>
          <WideButton kind="filled" label={s.yes} onPress={() => answer(true)} />
          <WideButton kind="tonal" label={s.no} onPress={() => answer(false)} />
          <Type style={{ fontSize: 14, color: c.sub, textAlign: 'center' }}>{s.later}</Type>
        </View>
      </ScrollView>
    </View>
  );
}
