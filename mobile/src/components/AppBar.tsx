/** One tab title and status above the list. Its native scroll offset moves their shared baseline (ADR-0020). */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Platform, useWindowDimensions, View } from 'react-native';
import { useAnimatedProps, useDerivedValue, useSharedValue, type DerivedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { copy } from '@/copy';
import type { useRefresh } from '@/state/refresh';
import { largeTitleSize, scaledSize } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

import { PullSpace, PullSurface, Separator, usePullWave } from './PullWave';
import { indicatorInset, titleGeometry, TUCK } from './sectionGeometry';
import { Type } from './Type';
import { SIGNAL_ROOM } from './waveform';

const ios = Platform.OS === 'ios';
const BAR = ios ? 44 : 56;
export const TAB_COVER = BAR + SIGNAL_ROOM;
const TITLE_TOP = ios ? 14 : 8;
const TITLE_LINE = 36;
const MIN_RUN = 24;
const INITIAL_EXTENSION = ios ? MIN_RUN : 0;
const TITLE_GAP = 8;
const TITLE_BOTTOM = 12;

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
  titleHeight: number;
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
  const setSubtitle = frame?.setSubtitle;
  const scroll = frame?.scroll;
  const pin = useMemo(() => ios ? scroll?.interpolate({
    inputRange: [-insets.top - 1, -insets.top], outputRange: [-1, 0], extrapolateRight: 'clamp',
  }) : undefined, [insets.top, scroll]);
  useLayoutEffect(() => setSubtitle?.(subtitle), [setSubtitle, subtitle]);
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
          frame.whole.setValue(Math.max(extension, MIN_RUN) - (ios ? insets.top : 0));
        }}
        style={{ paddingTop: inset + TITLE_TOP, minHeight: inset + BAR, transform: pin ? [{ translateY: pin }] : undefined }}
      >
        <View style={{ height: frame.titleHeight + (children ? TITLE_GAP : TITLE_BOTTOM) }} />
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

type TitleProps = {
  frame: Frame;
  background: string;
  measure: (height: number) => void;
  reduce: boolean;
};

function TitleBar({ frame, background, measure, reduce }: TitleProps) {
  const { c, type } = useTokens();
  const { top } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { scroll, titleHeight, subtitle } = frame;
  const [width, setWidth] = useState(0);
  const [slot, setSlot] = useState(0);
  const [baseline, setBaseline] = useState(0);
  const large = ios ? largeTitleSize(fontScale) : type.viewTitle;
  const compact = ios ? scaledSize(17, fontScale, 'head') : 22;
  const detail = !ios && subtitle ? scaledSize(16, fontScale, 'head') : 0;
  const motion = useMemo(() => {
    const start = ios ? -top : 0;
    const run = Math.max(MIN_RUN, TITLE_TOP + titleHeight + TITLE_BOTTOM - BAR);
    const geometry = titleGeometry({
      start, run, top: TITLE_TOP, height: titleHeight, baseline, center: (BAR - detail) / 2,
      ratio: compact / large, slot, width, reduce,
    });
    // The filter pill scrolls under the title. Its compact words wait for the full list header to clear.
    const past = Animated.subtract(scroll, frame.whole);
    return {
      scale: scroll.interpolate(geometry.scale),
      shift: scroll.interpolate(geometry.shift),
      cover: subtitle ? scroll.interpolate({
        inputRange: [start, start + run],
        outputRange: [TITLE_TOP + titleHeight + TITLE_GAP - TAB_COVER, 0],
        extrapolate: 'clamp',
      }) : 0,
      // Pass the initial pull through to the list, but shield controls that have scrolled behind the bar.
      shield: scroll.interpolate({
        inputRange: [start, start + 1],
        outputRange: [-top - TAB_COVER - titleHeight, 0],
        extrapolate: 'clamp',
      }),
      rule: past.interpolate({ inputRange: [-6, 0], outputRange: [0, 1], extrapolate: 'clamp' }),
      words: past.interpolate({ inputRange: [-6, -2], outputRange: [0, 1], extrapolate: 'clamp' }),
      // An invisible subtitle still takes TalkBack focus if left on screen.
      reach: past.interpolate({ inputRange: [-7, -6], outputRange: [-top - TAB_COVER, 0], extrapolate: 'clamp' }),
    };
  }, [top, scroll, frame.whole, titleHeight, baseline, detail, compact, large, slot, width, subtitle, reduce]);
  return (
    <>
      <Animated.View pointerEvents="box-none" style={{ position: 'absolute', top: -titleHeight, left: 0, right: 0,
        height: titleHeight + top + TAB_COVER, backgroundColor: background, transform: [{ translateY: motion.cover }] }}>
        <Animated.View style={{ flex: 1, transform: [{ translateY: motion.shield }] }} />
      </Animated.View>
      {frame.tab === 'settings' ? (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: top + TAB_COVER, height: 1, backgroundColor: c.weekBandEdge, opacity: motion.rule }} />
      ) : null}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: top + TITLE_TOP, paddingHorizontal: type.gutter,
        flexDirection: 'row', alignItems: 'baseline', gap: 20, transform: [{ translateY: motion.shift }] }}>
        <Animated.View onLayout={({ nativeEvent: { layout } }) => setSlot(layout.width)}
          style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'baseline', transformOrigin: [0, baseline, 0], transform: [{ scale: motion.scale }] }}>
          <Type scale="head" accessibilityRole="header" numberOfLines={1} allowFontScaling={!ios}
            onLayout={({ nativeEvent: { layout } }) => { setWidth(layout.width); measure(layout.height); }}
            style={{ color: c.ink, fontSize: large, ...(ios ? { fontWeight: '700', letterSpacing: -0.7 } : { lineHeight: TITLE_LINE }) }}>{copy.views[frame.tab]}</Type>
          {/* The zero-height sibling sits on the native text baseline. */}
          <View onLayout={event => setBaseline(event.nativeEvent.layout.y)} />
        </Animated.View>
        {frame.status(frame.count)}
      </Animated.View>
      {detail ? (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: type.gutter, width: slot,
          top: top + (BAR - detail + scaledSize(28, fontScale, 'head')) / 2, opacity: motion.words, transform: [{ translateY: motion.reach }] }}>
          <Type scale="head" numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, color: c.sub }}>{subtitle}</Type>
        </Animated.View>
      ) : null}
    </>
  );
}

/** The bar belongs to the root screen, so a pushed screen covers it. */
export function AppBarFrame({ refresh, tab, status, background, children }: { refresh: ReturnType<typeof useRefresh>; tab: Frame['tab']; status: Frame['status']; background: string; children: ReactNode }) {
  const [count, setCount] = useState<number | null>(null);
  const [subtitle, setSubtitle] = useState<string | null>(null);
  const { top } = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const [titleHeight, setTitleHeight] = useState(() => ios ? Math.ceil(largeTitleSize(fontScale) * 1.2) : scaledSize(TITLE_LINE, fontScale, 'head'));
  const [{ scroll, whole, extension, intro }] = useState(() => ({
    scroll: new Animated.Value(ios ? -top : 0, { useNativeDriver: true }),
    whole: new Animated.Value(MIN_RUN, { useNativeDriver: true }),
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
      intro, tab, status, count, setCount, subtitle, setSubtitle, scroll, whole, titleHeight,
    }),
    [pull.wrap, pull.onScroll, pull.bounces, extension, indicatorExtension, indicatorTop, intro, tab, status, count, subtitle, scroll, whole, titleHeight],
  );
  return (
    <FrameContext value={frame}>
      <View style={{ flex: 1 }}>
        <PullSurface pull={pull}>{children}</PullSurface>
        <TitleBar frame={frame} background={background} measure={setTitleHeight} reduce={pull.reduce} />
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: top + BAR, left: 0, right: 0, transform: [{ translateY: edge }] }}>
          {/* Android has no indicator inset. Cover the native thumb inside the title gutter only. */}
          {ios ? null : <View style={{ position: 'absolute', end: 0, bottom: 0, width: 8, height, backgroundColor: background }} />}
          <Separator pull={pull} />
        </Animated.View>
      </View>
    </FrameContext>
  );
}
