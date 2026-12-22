/**
 * Root layout: the navigation theme and status bar from our tokens (DESIGN-UI section 6), following the system or
 * Settings > Appearance (`setAppearance`; expo-status-bar's `auto` would learn of a pick a round trip late), the app,
 * player, notice and sharing state, and a stack of the tabs, the player and Bought by sheets and Connect Bandcamp.
 * While the store holds no Fan the stack guards everything but the first screen and Connect, and until first-run setup
 * is done everything but setup and Connect (ADR-0031). Sharing counts each screen from here because native tab screens
 * mount eagerly. Android's window takes the page tone so no sheet shows a white edge in dark; gesture-handler's root
 * view wraps everything for the row swipe; the splash covers startup through the first layout (`launchCover.tsx`).
 * Error capture installs on load, and `ErrorBoundary` is its last net.
 */
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { setBackgroundColorAsync } from 'expo-system-ui';
import { useEffect, useRef, type ReactNode } from 'react';
import { Platform, PlatformColor } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AppFailed } from '@/components/Failed';
import { FirstRunAsk } from '@/components/FirstRunAsk';
import { NoticeProvider } from '@/components/noticeState';
import { LaunchCover } from '@/components/player/launchCover';
import { PlayerProvider } from '@/components/player/playerState';
import { copy } from '@/copy';
import { sampleRig } from '@/dev/rig';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { installHandler } from '@/notifications/native';
import { NotificationsProvider } from '@/notifications/Provider';
import { AppStateProvider, useAppState } from '@/state/appState';
import { GatherSchedule, runner } from '@/state/gather';
import { KeepUpProvider } from '@/state/KeepUpProvider';
import { errorReports, installErrorCapture } from '@/tally/errors';
import { SharingProvider, useSharing } from '@/tally/Sharing';
import { screenFor } from '@/tally/tally';
import { useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';

const SampleGate = sampleRig?.SampleGate ?? (({ children }: { children: ReactNode }) => children);

installErrorCapture();
installHandler();

/** A render error bypasses the global handler, so the root boundary reports it (src/tally/errors.ts). */
export const ErrorBoundary = AppFailed;

const UNCOUNTED = new Set([
  '/usage', '/filters', '/notifications', '/notifications/pages', '/settings/notifications', '/settings/notifications/pages',
]);

/**
 * One `screen_viewed` per pathname change while sharing is on; the ask itself is never counted, it shows only before a
 * yes, and nor is New releases' Filters sheet. An Error Report names the same screen.
 */
function ScreenTally() {
  const pathname = usePathname();
  const { sharing, track } = useSharing();
  const last = useRef<string | null>(null);
  const on = sharing !== null;
  useEffect(() => errorReports.setScreen(screenFor(pathname)), [pathname]);
  useEffect(() => {
    if (!on) {
      last.current = null;
      return;
    }
    // The ask and the Filters sheet are never counted.
    if (pathname === last.current || UNCOUNTED.has(pathname)) return;
    last.current = pathname;
    track({ name: 'screen_viewed', props: { screen: screenFor(pathname) } });
  }, [on, pathname, track]);
  return null;
}

export default function RootLayout() {
  const connecting = usePathname() === '/connect';
  const { dark, c } = useTokens();
  useEffect(() => {
    if (!ios) setBackgroundColorAsync(c.bg).catch(() => undefined);
  }, [c.bg]);
  const base = dark ? DarkTheme : DefaultTheme;
  const theme: Theme = {
    ...base,
    dark,
    colors: {
      primary: c.accent,
      background: c.bg,
      card: c.raised,
      text: c.ink,
      border: c.border,
      notification: c.danger,
    },
  };
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <ThemeProvider value={theme}>
        <AppStateProvider runner={SAMPLE_MODE ? undefined : runner}>
          <SampleGate>
            <SharingProvider>
              <ScreenTally />
              <KeepUpProvider>
                <PlayerProvider>
                  <NotificationsProvider>
                    <NoticeProvider>
                      <StatusBar style={dark ? 'light' : 'dark'} />
                      <GuardedStack />
                      <LaunchCover>
                        <GatherSchedule connecting={connecting} />
                        <FirstRunAsk />
                      </LaunchCover>
                    </NoticeProvider>
                  </NotificationsProvider>
                </PlayerProvider>
              </KeepUpProvider>
            </SharingProvider>
          </SampleGate>
        </AppStateProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/**
 * The routes a phone with no Fan may not reach sit behind `hasFan`; the first screen only before one. Without
 * `redirectTo` the router picks the first free route itself, which is Connect: also from the first screen, when a turn
 * finds the Fan or Connect closes during its save. A pending setup is named as a route, so the router drops the tabs
 * from the stack; behind a link they would stay mounted.
 */
function GuardedStack() {
  const { c, dark } = useTokens();
  const { gather, settingUp } = useAppState();
  const hasFan = gather.identity !== null;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!hasFan} redirectTo={settingUp ? 'notifications' : undefined}>
        <Stack.Screen name="welcome" options={{ animation: 'fade', gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={hasFan} redirectTo="/welcome">
        <Stack.Screen name="notifications" />
      </Stack.Protected>
      <Stack.Protected guard={hasFan && !settingUp} redirectTo={hasFan ? 'notifications' : '/welcome'}>
        {/* Android clears the outgoing screen before its default transition starts, so fading Feed in leaves the page empty. */}
        <Stack.Screen name="(tabs)" options={ios ? undefined : { animation: 'none' }} />
        <Stack.Screen
          name="player"
          options={
            ios
              ? { presentation: 'modal', gestureEnabled: true, contentStyle: { backgroundColor: c.surface } }
              : { presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetCornerRadius: 28, contentStyle: { backgroundColor: c.surface } }
          }
        />
        <Stack.Screen
          name="bought-by"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: ios ? undefined : 28,
            contentStyle: { backgroundColor: c.surface },
          }}
        />
        {/*
          The Filters sheet: on iOS non-modal at the medium detent, the list behind undimmed and
          live, dragged to full height; on Android a modal sheet at half the height over the scrim, expanding to full.
        */}
        <Stack.Screen
          name="filters"
          options={
            ios
              ? { presentation: 'formSheet', sheetAllowedDetents: [0.5, 1], sheetLargestUndimmedDetentIndex: 0, sheetGrabberVisible: true, contentStyle: { backgroundColor: PlatformColor('systemGroupedBackground') } }
              : { presentation: 'formSheet', sheetAllowedDetents: [0.5, 1], sheetCornerRadius: 28, contentStyle: { backgroundColor: dark ? c.surface : c.raised } }
          }
        />
        <Stack.Screen
          name="usage"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: ios ? undefined : 28,
            contentStyle: { backgroundColor: c.surface },
          }}
        />
      </Stack.Protected>
      <Stack.Screen
        name="connect"
        options={{
          presentation: 'modal',
          // Always shown: a modal whose header comes and goes remounts and drops its state.
          headerShown: true,
          title: copy.connect.host,
          headerLargeTitle: false,
          headerShadowVisible: false,
          headerLargeTitleShadowVisible: false,
          headerStyle: { backgroundColor: c.bg },
          headerLargeStyle: { backgroundColor: c.bg },
          headerTintColor: ios ? c.accent : c.ink,
          headerTitleStyle: ios ? { color: c.ink } : { fontSize: 22, fontWeight: '400', color: c.ink },
          headerLargeTitleStyle: { color: c.ink },
          contentStyle: { backgroundColor: c.bg },
        }}
      />
    </Stack>
  );
}
