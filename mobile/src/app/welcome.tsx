/** The first screen for an empty store. Sign-in and the Demo each open the tabs by writing a Fan (ADR-0020). */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, type GlyphName } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { WideButton } from '@/components/WideButton';
import { copy } from '@/copy';
import { loadDemo } from '@/demo/demo';
import { useAppState } from '@/state/appState';
import { loadGatherState } from '@/state/gatherSink';
import { connectHref } from '@/tally/actions';
import { useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
/** The bare W in white on nothing, tinted with the accent of the theme in force. */
const MARK = require('../../assets/images/splash-icon.png');
const MARK_WIDTH = 76;
const MARK_HEIGHT = Math.round((MARK_WIDTH * 138) / 300);

function Step({ icon, title, detail }: { icon: GlyphName; title: string; detail: string }) {
  const { c } = useTokens();
  return (
    <View accessible style={{ flexDirection: 'row', gap: 10 }}>
      <View aria-hidden style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint }}>
        <Glyph name={icon} size={20} weight="medium" colour={c.accentText} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Type scale="head" style={{ fontSize: ios ? 17 : 16, fontWeight: ios ? '600' : '500', color: c.ink }}>{title}</Type>
        <Type style={{ fontSize: 15, lineHeight: 21, color: c.sub }}>{detail}</Type>
      </View>
    </View>
  );
}

export default function Welcome() {
  const { c } = useTokens();
  const insets = useSafeAreaInsets();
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
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ flexGrow: 1, alignSelf: 'center', width: '100%', maxWidth: 520, paddingHorizontal: 24, paddingTop: insets.top + 32, paddingBottom: insets.bottom + 20 }}
    >
      <Image source={MARK} tintColor={c.accent} accessible accessibilityLabel={w.mark} style={{ width: MARK_WIDTH, height: MARK_HEIGHT }} />
      <View style={{ flexGrow: 1, paddingTop: 22, gap: 10 }}>
        <Type accessibilityRole="header" scale="head" style={{ fontSize: ios ? 34 : 32, lineHeight: 39, fontWeight: ios ? '700' : '500', letterSpacing: -0.7, color: c.ink }}>
          {w.title}
        </Type>
        <Type style={{ fontSize: 17, lineHeight: 24, color: c.sub }}>{w.sub}</Type>
      </View>
      <View style={{ flexGrow: 1.5, paddingTop: 40, paddingBottom: 36, gap: 28 }}>
        <Step icon="phone" title={w.account} detail={w.custody} />
        <Step icon="mail" title={w.email} detail={w.confirm} />
        <Step icon="history" title={w.history} detail={w.progress} />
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
