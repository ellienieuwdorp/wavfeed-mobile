/** Page selection shares the notification choices and drops its keyboard observer on return (ADR-0031). */
import { View } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTokens } from '@/theme/tokens';

import { Header, Return, useChoices, useCover } from './Flow';
import { Pages } from './Pages';

export function PageScreen() {
  const { c, dark } = useTokens();
  const insets = useSafeAreaInsets();
  const cover = useCover();
  const { setup, leave, home, enabled, loaded, list, p, setPage } = useChoices();
  if (leave) return <Return to={leave} />;
  // A setup draft starts without an opt-in, so it goes back at once. Settings waits to read what was chosen.
  if (!loaded && !setup) return null;
  if (!enabled) return <Return to={home} />;
  return (
    <View style={{ flex: 1, backgroundColor: dark ? c.bg : c.raised, paddingTop: setup ? insets.top : 0 }}>
      {setup ? <Header /> : null}
      <KeyboardProvider>
        <Pages list={list} top={cover.top} reach={cover.reach} bottom={setup ? Math.max(10, insets.bottom) : cover.bottom + 8} pages={p.pages} setPage={setPage} />
      </KeyboardProvider>
    </View>
  );
}
