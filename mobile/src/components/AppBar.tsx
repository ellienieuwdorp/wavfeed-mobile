/** The expanded tab title and the compact bar that takes over on scroll. Both hold the same trailing status. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Platform, useWindowDimensions, View } from 'react-native';
import { useAnimatedProps, useDerivedValue, useSharedValue, type DerivedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { copy } from '@/copy';
import type { useRefresh } from '@/state/refresh';
import { largeTitleSize } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

import { PullSpace, PullSurface, Separator, usePullWave } from './PullWave';
import { indicatorInset, TUCK } from './sectionGeometry';
import { Type } from './Type';
import { SIGNAL_ROOM } from './waveform';

const ios = Platform.OS === 'ios';
const BAR = ios ? 44 : 56;
export const TAB_COVER = BAR + SIGNAL_ROOM;
const TITLE_TOP = ios ? 14 : 8;
const TITLE_LINE = 36;
const titleRow = { flexDirection: 'row', alignItems: 'baseline', gap: 20 } as const;
/**
 * The bar is whole as the expanded title's baseline meets the compact separator, and no
 * sooner than SOONEST, so a short title still scrolls first. Over the last scroll before that its surface covers the
 * expanded words, which end at least 12 above the edge, and only then do its own come in, so none reads twice.
 */
const SOONEST = 24;
const INITIAL_EXTENSION = ios ? 24 : 0;
const SURFACE = [-12, -6] as const;
const WORDS = [-6, -2] as const;
/** Out of reach of a touch and of TalkBack, until the surface shows. */
const AWAY = -1000;

type Frame = {
  wrap: (list: ReactElement) => ReactElement;
  onScroll: ReturnType<typeof usePullWave>['onScroll'];
  bounces: boolean;
  extension: Animated.Value;
  indicatorExtension: SharedValue<number>;
  indicatorTop: DerivedValue<number>;
  intro: Animated.Value;
  tab: keyof typeof copy.views;
  status: (count: number | null) => ReactNode;
  count: number | null;
  setCount: (count: number | null) => void;
  subtitle: string | null;
  setSubtitle: (s: string | null) => void;
  /** The list's offset, written by its native scroll events, and the offset at which the bar is whole. */
  scroll: Animated.Value;
  whole: Animated.Value;
};

const FrameContext = createContext<Frame | null>(null);

type List = { getNativeScrollRef: () => unknown };

/** The native driver follows the title while the pull reads the same scroll events on the UI thread. */
export function useAppBar(count: number | null = null) {
  const frame = useContext(FrameContext);
  const setCount = frame?.setCount;
  useEffect(() => setCount?.(count), [count, setCount]);
  const offset = frame?.scroll;
  const indicatorTop = frame?.indicatorTop;
  // UIKit adds the safe area and adjusts the bottom as the native tab bar minimises.
  const indicator = useAnimatedProps(() => ({ scrollIndicatorInsets: { top: indicatorTop?.get() ?? 0 } }));
  const ref = useCallback(
    (list: List | null) => {
      if (list === null || offset === undefined) return undefined;
      const event = Animated.attachNativeEvent(list.getNativeScrollRef(), 'onScroll', [{ nativeEvent: { contentOffset: { y: offset } } }], null);
      return () => event.detach();
    },
    [offset],
  );
  return {
    wrap: frame?.wrap ?? ((list: ReactElement) => list),
    scroll: frame === null ? {} : {
      ref, onScroll: frame.onScroll, bounces: frame.bounces, scrollEventThrottle: 16, overScrollMode: 'never' as const,
      animatedProps: ios ? indicator : undefined,
    },
  };
}

/** What replaces a tab's scrolled list, its screen having thrown, starts at the top and sends no scroll event. */
export function useAppBarAtRest(): void {
  const offset = useContext(FrameContext)?.scroll;
  const { top } = useSafeAreaInsets();
  useEffect(() => offset?.setValue(ios ? -top : 0), [offset, top]);
}

export function AppBarTitle({ subtitle, children }: { subtitle: string | null; children?: ReactNode }) {
  const frame = useContext(FrameContext);
  const insets = useSafeAreaInsets();
  const { c, type } = useTokens();
  const { fontScale } = useWindowDimensions();
  const setSubtitle = frame?.setSubtitle;
  const scroll = frame?.scroll;
  const pin = useMemo(() => ios ? scroll?.interpolate({
    inputRange: [-insets.top - 1, -insets.top], outputRange: [-1, 0], extrapolateRight: 'clamp',
  }) : undefined, [insets.top, scroll]);
  useEffect(() => setSubtitle?.(subtitle), [setSubtitle, subtitle]);
  if (frame === null) return null;
  // iOS supplies the top inset and starts the scroll offset at its negative.
  const inset = ios ? 0 : insets.top;
  return (
    <>
      <Animated.View
        onLayout={({ nativeEvent: { layout } }) => {
          const extension = Math.max(0, layout.height - inset - BAR);
          frame.extension.setValue(extension);
          if (ios) frame.indicatorExtension.set(extension);
          frame.whole.setValue(Math.max(extension, SOONEST) - (ios ? insets.top : 0));
        }}
        style={{ paddingTop: inset + TITLE_TOP, minHeight: inset + BAR, transform: pin ? [{ translateY: pin }] : undefined }}
      >
        <View style={{ ...titleRow, paddingHorizontal: type.gutter, paddingBottom: children ? 8 : 12 }}>
          <Type scale="head" accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}
            allowFontScaling={!ios}
            style={{ flexShrink: 1, color: c.ink, ...(ios ? { fontSize: largeTitleSize(fontScale), fontWeight: '700', letterSpacing: -0.7 } : { fontSize: type.viewTitle, lineHeight: TITLE_LINE }) }}>{copy.views[frame.tab]}</Type>
          {frame.status(frame.count)}
        </View>
        {children}
      </Animated.View>
      <View style={{ height: SIGNAL_ROOM }} />
      {ios ? null : <PullSpace />}
    </>
  );
}

// The update banner and Feed invitation come after the Android pull spacer. Measure
// their combined height inside a stationary parent so dragging never reports a new y.
export function AppBarIntro({ children }: { children: ReactNode }) {
  const frame = useContext(FrameContext);
  return (
    <View>
      <View onLayout={event => frame?.intro.setValue(event.nativeEvent.layout.height)}>{children}</View>
    </View>
  );
}

export function useModuleScroll() {
  const frame = useContext(FrameContext);
  const { top } = useSafeAreaInsets();
  const scroll = frame?.scroll;
  const extension = frame?.extension;
  const intro = frame?.intro;
  return useMemo(() => {
    if (!scroll || !extension || !intro) return null;
    // The title and band share the same bar and signal room. Only the extension,
    // optional content and the one-point overlap remain in content coordinates.
    return { distance: Animated.add(scroll, ios ? top : 0), first: Animated.add(Animated.add(extension, intro), TUCK) };
  }, [scroll, top, extension, intro]);
}

function CollapsedBar({ frame, background }: { frame: Frame; background: string }) {
  const { c } = useTokens();
  const insets = useSafeAreaInsets();
  const [{ reach, surface, words, rule }] = useState(() => {
    const past = Animated.subtract(frame.scroll, frame.whole);
    const over = (inputRange: readonly number[], outputRange: readonly number[]) => past.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
    return { rule: over([-6, 0], [0, 1]), reach: over([SURFACE[0] - 1, SURFACE[0]], [AWAY, 0]), surface: over(SURFACE, [0, 1]), words: over(WORDS, [0, 1]) };
  });
  const subtitle = ios ? null : frame.subtitle;
  return (
    <>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: background, pointerEvents: 'none' }} />
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + BAR, transform: [{ translateY: reach }] }}>
        <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: -SIGNAL_ROOM, backgroundColor: background, opacity: surface }} />
        {frame.tab === 'settings' ? (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: SIGNAL_ROOM, height: 1, backgroundColor: c.weekBandEdge, opacity: rule }} />
        ) : null}
        <Animated.View style={{ flex: 1, justifyContent: 'center', paddingTop: insets.top, paddingHorizontal: ios ? 20 : 16, opacity: words }}>
          <View style={titleRow}>
            <View accessible accessibilityRole="header" style={{ flexShrink: 1 }}>
              <Type scale="head" numberOfLines={1} style={{ fontSize: ios ? 17 : 22, fontWeight: ios ? '600' : '400', lineHeight: 28, color: c.ink }}>{copy.views[frame.tab]}</Type>
              {subtitle ? <Type scale="head" numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, color: c.sub }}>{subtitle}</Type> : null}
            </View>
            {frame.status(frame.count)}
          </View>
        </Animated.View>
      </Animated.View>
    </>
  );
}

/** The bar belongs to the root screen, so a pushed screen covers it. */
export function AppBarFrame({ refresh, tab, status, background, children }: { refresh: ReturnType<typeof useRefresh>; tab: Frame['tab']; status: Frame['status']; background: string; children: ReactNode }) {
  const [count, setCount] = useState<number | null>(null);
  const [subtitle, setSubtitle] = useState<string | null>(null);
  const { top } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [{ scroll, whole, extension, intro }] = useState(() => ({
    scroll: new Animated.Value(ios ? -top : 0, { useNativeDriver: true }),
    whole: new Animated.Value(SOONEST, { useNativeDriver: true }),
    intro: new Animated.Value(0),
    extension: new Animated.Value(INITIAL_EXTENSION, { useNativeDriver: true }),
  }));
  // The separator stays on one baseline. Content and sticky headings start below its lower peaks.
  const edge = useMemo(() => {
    const positive = (v: Animated.AnimatedAddition | Animated.AnimatedSubtraction) =>
      v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: 'clamp' });
    return positive(Animated.subtract(extension, positive(Animated.add(scroll, ios ? top : 0))));
  }, [extension, scroll, top]);
  const pull = usePullWave(refresh);
  const { scrollY } = pull;
  const indicatorExtension = useSharedValue(INITIAL_EXTENSION);
  const indicatorTop = useDerivedValue(() => indicatorInset(TAB_COVER, indicatorExtension.get(), scrollY.get(), top));
  const frame = useMemo(
    () => ({
      wrap: pull.wrap, onScroll: pull.onScroll, bounces: pull.bounces, extension, indicatorExtension, indicatorTop,
      intro, tab, status, count, setCount, subtitle, setSubtitle, scroll, whole,
    }),
    [pull.wrap, pull.onScroll, pull.bounces, extension, indicatorExtension, indicatorTop, intro, tab, status, count, subtitle, scroll, whole],
  );
  return (
    <FrameContext value={frame}>
      <View style={{ flex: 1 }}>
        <PullSurface pull={pull}>{children}</PullSurface>
        <CollapsedBar frame={frame} background={background} />
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + BAR, left: 0, right: 0, transform: [{ translateY: edge }] }}>
          {/* Android has no indicator inset. Cover the native thumb inside the title gutter only. */}
          {ios ? null : <View style={{ position: 'absolute', end: 0, bottom: 0, width: 8, height, backgroundColor: background }} />}
          <Separator pull={pull} />
        </Animated.View>
      </View>
    </FrameContext>
  );
}
