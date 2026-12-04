/**
 * Android's medium flexible app bar (the v2 client canvas, section 7): the view's title at 28sp with "Updated 12 min
 * ago" under it scrolls with the list, and a 64dp bar on the surface-container tone comes in over it, the title at 22sp
 * and the subtitle at 12sp. The bar follows the list's scroll events on the UI thread, as the week bands stuck under it
 * do (WeekHead), so no fling or busy JS thread parts them. With the font scale the expanded title grows as a head and
 * its subtitle as a row fact, and both lines of the bar as heads, which keeps them inside its 64dp (review VIS-1). iOS
 * draws its large title natively (see TabStack), so every hook here is inert there.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Animated, View, type ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FilterEaseLine } from '@/components/filter/FilterEase';
import { FilterLineSlot } from '@/components/filter/FilterLineSlot';
import { useTokens } from '@/theme/tokens';

import { Type } from './Type';

export const BAR = 64;
const TITLE_TOP = 8;
const TITLE_LINE = 36;
/**
 * The bar is whole as the expanded title's bottom edge, where a first week band starts, meets the bar's own, and no
 * sooner than SOONEST, so a short title still scrolls first. Over the last scroll before that its surface covers the
 * expanded words, which end at least 12 above the edge, and only then do its own come in, so none reads twice.
 */
const SOONEST = 24;
const SURFACE = [-12, -6] as const;
const WORDS = [-6, -2] as const;
/** Out of reach of a touch and of TalkBack, until the surface shows. */
const AWAY = -1000;

type Frame = {
  title: string;
  subtitle: string | null;
  setSubtitle: (s: string | null) => void;
  setFill: (fill: ReactNode) => void;
  /** The list's offset, written by its native scroll events, and the offset at which the bar is whole. */
  scroll: Animated.Value;
  whole: Animated.Value;
};

const FrameContext = createContext<Frame | null>(null);

type List = { getNativeScrollRef: () => unknown };

/** What a tab's list spreads on itself: the ref that ties the bar to its scroll, and where its refresh spinner starts. */
export function useAppBar(): { scroll: { ref?: (list: List | null) => (() => void) | undefined }; refreshOffset: number | undefined } {
  const frame = useContext(FrameContext);
  const insets = useSafeAreaInsets();
  const offset = frame?.scroll;
  const ref = useCallback(
    (list: List | null) => {
      if (list === null || offset === undefined) return undefined;
      const event = Animated.attachNativeEvent(list.getNativeScrollRef(), 'onScroll', [{ nativeEvent: { contentOffset: { y: offset } } }], null);
      return () => event.detach();
    },
    [offset],
  );
  return frame === null ? { scroll: {}, refreshOffset: undefined } : { scroll: { ref }, refreshOffset: insets.top + TITLE_TOP };
}

/** What replaces a tab's scrolled list, its screen having thrown, starts at the top and sends no scroll event. */
export function useAppBarAtRest(): void {
  const offset = useContext(FrameContext)?.scroll;
  useEffect(() => offset?.setValue(0), [offset]);
}

/** Draws `fill` behind the collapsed bar's words while the calling list is mounted: the week bands' colour (WeekHead). */
export function useAppBarFill(fill: ReactNode): void {
  const setFill = useContext(FrameContext)?.setFill;
  useEffect(() => {
    if (fill === null) return undefined;
    setFill?.(fill);
    return () => setFill?.(null);
  }, [setFill, fill]);
}

/**
 * The expanded half, first in the list: the title and, when there is one, the subtitle line, with `below` under it
 * (the note to keep the app open and the catch-up's hairline) and `a11y` on the pair. With
 * `filterable`, New releases', the subtitle line and the "Filtered by" pill share one place held at the pill's height,
 * 16 under the title's glyphs, and under the catch-up that place is there only with the pill (see FilterLineSlot).
 */
export function AppBarTitle({
  subtitle,
  below = null,
  a11y = {},
  pill = null,
  filterable = false,
  barSubtitle = subtitle,
}: {
  subtitle: string | null;
  below?: ReactNode;
  a11y?: ViewProps;
  /** New releases' "Filtered by" pill. */
  pill?: ReactNode;
  filterable?: boolean;
  /** The collapsed bar's subtitle, when it is not the expanded one's. */
  barSubtitle?: string | null;
}) {
  const frame = useContext(FrameContext);
  const insets = useSafeAreaInsets();
  const { c, type } = useTokens();
  const setSubtitle = frame?.setSubtitle;
  useEffect(() => {
    setSubtitle?.(barSubtitle);
  }, [setSubtitle, barSubtitle]);
  if (frame === null) return null;
  const line = subtitle === null ? null : <Type numberOfLines={1} style={{ fontSize: type.sub, lineHeight: 20, color: c.sub }}>{subtitle}</Type>;
  // New releases' subtitle gives way to its pill crossfaded with the rows (components/filter/FilterEase.tsx).
  const lines =
    line === null ? null : (
      <FilterEaseLine key="subtitle">
        <View {...a11y} style={{ gap: 8 }}>
          {line}
          {below}
        </View>
      </FilterEaseLine>
    );
  const swapped = filterable && below === null;
  return (
    <View
      onLayout={(e) => frame.whole.setValue(Math.max(e.nativeEvent.layout.height - insets.top - BAR, SOONEST))}
      style={{ paddingTop: insets.top + TITLE_TOP, paddingHorizontal: type.gutter, paddingBottom: subtitle === null || swapped ? 16 : 12 }}
    >
      <Type scale="head" accessibilityRole="header" numberOfLines={1} style={{ fontSize: type.viewTitle, lineHeight: TITLE_LINE, color: c.ink }}>{frame.title}</Type>
      {swapped ? (
        <View style={{ marginTop: PILL_TOP }}>
          <FilterLineSlot strut={line}>{pill ?? lines}</FilterLineSlot>
        </View>
      ) : (
        <>
          {lines}
          {filterable ? (
            <View style={{ marginTop: 12 }}>
              <FilterLineSlot strut={null}>{pill}</FilterLineSlot>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

/** The title's line box and the box's padding leave 8 under its glyphs at 28sp; 8 more puts the pill 16 below them. */
const PILL_TOP = 8;

function CollapsedBar({ frame, background, fill }: { frame: Frame; background: string; fill: ReactNode }) {
  const { c } = useTokens();
  const insets = useSafeAreaInsets();
  const [{ reach, surface, words }] = useState(() => {
    const past = Animated.subtract(frame.scroll, frame.whole);
    const over = (inputRange: readonly number[], outputRange: readonly number[]) => past.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
    return { reach: over([SURFACE[0] - 1, SURFACE[0]], [AWAY, 0]), surface: over(SURFACE, [0, 1]), words: over(WORDS, [0, 1]) };
  });
  const { title, subtitle } = frame;
  return (
    <>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: background, pointerEvents: 'none' }} />
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + BAR, transform: [{ translateY: reach }] }}>
        <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', backgroundColor: c.raised, opacity: surface }}>{fill}</Animated.View>
        <Animated.View
          accessible
          accessibilityRole="header"
          style={{ flex: 1, paddingTop: insets.top, paddingHorizontal: 16, justifyContent: 'center', opacity: words }}
        >
          <Type scale="head" numberOfLines={1} style={{ fontSize: 22, lineHeight: 28, color: c.ink }}>{title}</Type>
          {subtitle ? <Type scale="head" numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, color: c.sub }}>{subtitle}</Type> : null}
        </Animated.View>
      </Animated.View>
    </>
  );
}

/**
 * react-native-screens cannot collapse an Android toolbar on scroll, so a tab's own view draws this one over itself. It
 * is part of that screen, so a screen pushed over the view covers it and uncovers it as it was.
 */
export function AppBarFrame({ title, background, children }: { title: string; background: string; children: ReactNode }) {
  const [subtitle, setSubtitle] = useState<string | null>(null);
  const [fill, setFill] = useState<ReactNode>(null);
  const [{ scroll, whole }] = useState(() => ({ scroll: new Animated.Value(0, { useNativeDriver: true }), whole: new Animated.Value(SOONEST, { useNativeDriver: true }) }));
  const frame = { title, subtitle, setSubtitle, setFill, scroll, whole };
  return (
    <FrameContext value={frame}>
      <View style={{ flex: 1 }}>
        {children}
        <CollapsedBar frame={frame} background={background} fill={fill} />
      </View>
    </FrameContext>
  );
}
