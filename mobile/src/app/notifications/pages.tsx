/** Page selection shares the notification draft and drops its keyboard observer on return (ADR-0031). */
import { Redirect } from 'expo-router';
import { View } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { closeSheet } from '@/lib/sheet';
import { Header, useChoices } from '@/notifications/ui/Flow';
import { Pages } from '@/notifications/ui/Pages';
import { useTokens } from '@/theme/tokens';

export default function PageChoices() {
  const { c, dark } = useTokens();
  const insets = useSafeAreaInsets();
  const { setup, enabled, loaded, list, p, setPage } = useChoices();
  if (!loaded) return null;
  if (!enabled) return <Redirect href={setup ? '/notifications?setup=1' : '/notifications'} />;
  return (
    <View style={{ flex: 1, backgroundColor: dark ? c.bg : c.raised, paddingTop: insets.top }}>
      <Header back={closeSheet} />
      <KeyboardProvider>
        <Pages list={list} bottom={insets.bottom} pages={p.pages} setPage={setPage} />
      </KeyboardProvider>
    </View>
  );
}
