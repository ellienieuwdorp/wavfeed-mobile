/**
 * What a view with no rows draws (DESIGN-UI section 9): while the first walk runs, the skeleton of a tab's view
 * (FirstLoad) or the filling-in line; the view's own empty line otherwise, a walk that stopped or waits for a sign-in
 * included; and one "Sign in to Bandcamp" button when this phone has never held a signed-in Fan.
 */
import { router } from 'expo-router';
import { Platform, Pressable, Text, View } from 'react-native';

import { copy } from '@/copy';
import { useAppState } from '@/state/appState';
import { useGatherStatus } from '@/state/status';
import { connectHref } from '@/tally/actions';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import type { FirstLoadView } from './filter/FilterEase';
import { FirstLoad } from './FirstLoad';

const ios = Platform.OS === 'ios';

/**
 * A tab's empty state stands last in its scroll content and on Android takes the rest of the screen. iOS adds the bars'
 * insets to the content, so content as tall as the screen would scroll by them.
 */
export const EMPTY_PLACE = { flexGrow: ios ? 0 : 1 } as const;

export function EmptyState({ filling, nothing, skeleton }: { filling: string; nothing: string; skeleton?: FirstLoadView }) {
  const { c, type } = useTokens();
  const { loaded, hasIdentity, catchingUp, catchUp } = useGatherStatus();
  const { gather } = useAppState();
  if (!loaded) return null;
  if (!hasIdentity) {
    return (
      <View style={{ paddingHorizontal: type.gutter, paddingTop: 24 }}>
        <Pressable
          onPress={() => router.push(connectHref('empty_state'))}
          accessibilityRole="button"
          android_ripple={ripple(c.onAccent)}
          style={({ pressed }) => ({ minHeight: ios ? 52 : 48, alignItems: 'center', justifyContent: 'center', borderRadius: ios ? 16 : 24, overflow: ios ? undefined : 'hidden', backgroundColor: c.accentText, opacity: pressedOpacity(pressed) })}
        >
          <Text style={{ fontSize: ios ? 17 : 15, fontWeight: ios ? '600' : '500', color: c.onAccent }}>{copy.empty.signIn}</Text>
        </Pressable>
      </View>
    );
  }
  const running = catchingUp && !gather.stopped && gather.pausedReason === null;
  if (running && skeleton !== undefined) return <FirstLoad view={skeleton} label={filling} moving={catchUp?.moving ?? false} />;
  return <Text style={{ fontSize: type.body, color: c.sub, paddingHorizontal: type.gutter, paddingTop: 16 }}>{running ? filling : nothing}</Text>;
}
