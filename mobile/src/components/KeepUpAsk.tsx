/** Android asks once after sign-in. Settings repeats the disclosure in a dialog (ADR-0029). */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, type ReactNode } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { copy } from '@/copy';
import { useTokens } from '@/theme/tokens';

import { ConfirmDialog } from './ConfirmDialog';
import { Glyph } from './Glyph';
import { Type } from './Type';
import { WelcomeHeading } from './WelcomeHeading';
import { WideButton } from './WideButton';

export function KeepUpAsk({ onboarding, onAnswer }: { onboarding?: boolean; onAnswer: (on: boolean) => void }) {
  const { c, dark } = useTokens();
  const answered = useRef(false);
  const s = copy.keepUpAsk;
  if (!onboarding) return <ConfirmDialog {...s} onAnswer={onAnswer} />;
  const answer = (on: boolean) => {
    if (answered.current) return;
    answered.current = true;
    onAnswer(on);
  };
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
    <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => answer(false)}>
      <SafeAreaProvider style={{ backgroundColor: dark ? c.bg : c.raised }}>
        <SafeAreaView style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24 }}>
            <WelcomeHeading title={s.title} sub={s.intro} />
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
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
