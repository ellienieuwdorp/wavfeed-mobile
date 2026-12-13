/** The first screen for an empty store. Sign-in and the Demo each open the tabs by writing a Fan (ADR-0020). */
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, type GlyphName } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { WelcomeHeading } from '@/components/WelcomeHeading';
import { WideButton } from '@/components/WideButton';
import { copy } from '@/copy';
import { loadDemo } from '@/demo/demo';
import { welcomeLaidOut, welcomeMarkDisplayed } from '@/lib/launch';
import { useAppState } from '@/state/appState';
import { loadGatherState } from '@/state/gatherSink';
import { connectHref } from '@/tally/actions';
import { onboardingSpace } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';

function Step({ space, icon, title, detail }: { space: number; icon: GlyphName; title: string; detail: string }) {
  const { c } = useTokens();
  const badge = 36 + space;
  return (
    <View accessible style={{ flexDirection: 'row', gap: 10 + space / 3 }}>
      <View aria-hidden style={{ width: badge, height: badge, borderRadius: badge / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint }}>
        <Glyph name={icon} size={20 + space / 3} weight="medium" colour={c.accentText} />
      </View>
      <View style={{ flex: 1, gap: 3 + space / 4 }}>
        <Type scale="head" style={{ fontSize: (ios ? 17 : 16) + space / 12, fontWeight: ios ? '600' : '500', color: c.ink }}>{title}</Type>
        <Type style={{ fontSize: 15 + space / 12, lineHeight: 21 + space / 6, color: c.sub }}>{detail}</Type>
      </View>
    </View>
  );
}

export default function Welcome() {
  const { c } = useTokens();
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const space = onboardingSpace(height - insets.top - insets.bottom, fontScale);
  const app = useAppState();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const w = copy.welcome;

  const lookAround = () => {
    setLoading(true);
    setFailed(false);
    void (async () => {
      await loadDemo(app.db);
      // The Demo Fan in the gather state is what opens the guard.
      await loadGatherState(app);
      app.invalidate();
    })()
      .catch((error: unknown) => {
        // A failure is never silent (DESIGN-UI section 12, finding FLOW-17): a line under the buttons says so.
        console.warn('the Demo did not load:', error instanceof Error ? error.message : String(error));
        setFailed(true);
      })
      .finally(() => setLoading(false));
  };

  return (
    <ScrollView
      onLayout={welcomeLaidOut}
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ flexGrow: 1, alignSelf: 'center', width: '100%', maxWidth: 520, paddingHorizontal: 24, paddingTop: insets.top + 14 + space * 1.5, paddingBottom: insets.bottom + 12 + space * 2 / 3 }}
    >
      <WelcomeHeading title={w.title} sub={w.sub} onMarkDisplayed={welcomeMarkDisplayed} />
      <View style={{ flexGrow: 1, justifyContent: 'space-evenly', paddingVertical: 24 + space, gap: 16 }}>
        <Step space={space} icon="phone" title={w.account} detail={w.custody} />
        <Step space={space} icon="mail" title={w.email} detail={w.confirm} />
        <Step space={space} icon="history" title={w.history} detail={w.progress} />
      </View>
      <View style={{ gap: 10 }}>
        <WideButton label={w.signIn} kind="filled" disabled={loading} onPress={() => router.push(connectHref('first_run'))} />
        <WideButton label={w.lookAround} kind="tonal" busy={loading} onPress={lookAround} />
      </View>
      {failed ? (
        <Type accessibilityRole="alert" style={{ fontSize: 15, lineHeight: 21, color: c.ink, textAlign: 'center', paddingTop: 16 }}>
          {w.demoFailed}
        </Type>
      ) : null}
    </ScrollView>
  );
}
