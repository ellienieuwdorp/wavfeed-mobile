/** Tab roots share the collapsing title row. Pushed screens keep their native navigation bars. */
import { useCallback } from 'react';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Stack } from 'expo-router';
import { useAnimatedHeaderHeight } from 'expo-router/native-stack';
import { Animated, Platform, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppBarFrame, BAR } from '@/components/AppBar';
import { TabStatus } from '@/components/TabStatus';
import { copy } from '@/copy';
import { WithDock } from '@/components/player/Dock';
import { useRefresh } from '@/state/refresh';
import { scaledSize } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';
import { SIGNAL_ROOM } from './waveform';

const ios = Platform.OS === 'ios';
/** Whether the iOS 26 glass bar is up, transparent over the list, which WeekHead's useWeekBands fills. */
export const glassBar = ios && isLiquidGlassAvailable();
/** The iOS inline navigation title's size at the default text size; Android's pushed headers keep Material's. */
const BAR_TITLE = 17;

/** One value per height: a list's bands compare their cover by identity (WeekHead), and each would otherwise make its own. */
const fixedCovers = new Map<number, Animated.Value>();
function fixedCover(height: number): Animated.Value {
  const cover = fixedCovers.get(height) ?? new Animated.Value(height);
  fixedCovers.set(height, cover);
  return cover;
}

/** The collapsed header covers the list. Only a transparent native bar covers a pushed list. */
export function useBarCover(pushed: boolean): Animated.AnimatedInterpolation<number> | Animated.Value {
  const header = useAnimatedHeaderHeight();
  const { top } = useSafeAreaInsets();
  return pushed ? (glassBar ? header : fixedCover(0)) : fixedCover(top + BAR + SIGNAL_ROOM);
}

/** A screen the tab's view pushes, under a plain native header on both platforms. */
export type Pushed = { readonly name: string; readonly title: string };

export function TabStack({ tab, pushed = [] }: { tab: keyof typeof copy.views; pushed?: readonly Pushed[] }) {
  const refresh = useRefresh(tab);
  const title = copy.views[tab];
  const raised = tab === 'settings';
  const filter = tab === 'releases';
  const { c, dark } = useTokens();
  const { fontScale } = useWindowDimensions();
  // In dark mode `raised` is lighter than `bg`, so the `surface` cards would merge with it; the page stays `bg` there.
  const background = raised && !dark ? c.raised : c.bg;
  const bar = glassBar ? undefined : { backgroundColor: background };
  const renderStatus = useCallback((count: number | null) => <TabStatus tab={tab} count={count} />, [tab]);
  return (
    <View style={{ flex: 1, backgroundColor: background }}>
      <WithDock page={background} filter={filter}>
        <Stack
          screenLayout={({ route, children }) => (route.name !== 'index' ? children : <AppBarFrame refresh={refresh} tab={tab} status={renderStatus} background={background}>{children}</AppBarFrame>)}
          screenOptions={{
            headerShown: false,
            headerLargeTitle: false,
            headerTransparent: false,
            headerShadowVisible: false,
            headerLargeTitleShadowVisible: false,
            headerStyle: bar,
            headerTintColor: c.accent,
            headerTitleStyle: { color: c.ink, fontSize: ios ? Math.round(scaledSize(BAR_TITLE, fontScale, 'head')) : undefined },
            contentStyle: { backgroundColor: background },
          }}
        >
          <Stack.Screen name="index" options={{ title }} />
          {pushed.map((screen) => (
            <Stack.Screen
              key={screen.name}
              name={screen.name}
              options={{ title: screen.title, headerShown: true, headerTransparent: glassBar, headerTintColor: ios ? c.accent : c.ink, headerStyle: bar ?? (ios ? undefined : { backgroundColor: background }) }}
            />
          ))}
        </Stack>
      </WithDock>
    </View>
  );
}
