/** Week headings stick beneath the compact tab title or the native bar of a pushed screen. The first band's
 * colour extends into a pushed glass bar as the two meet. A pushed list that opens on a band has the fill from the start. */
import { createContext, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode, type Ref } from 'react';
import { Animated, Platform, View, type LayoutChangeEvent } from 'react-native';
// @ts-expect-error: React Native ships ScrollView's own sticky header with no types at its path.
import ScrollViewStickyHeader from 'react-native/Libraries/Components/ScrollView/ScrollViewStickyHeader';
import { useNavigation } from 'expo-router';
import type { NativeStackNavigationOptions } from 'expo-router/native-stack';
import { SafeAreaListener } from 'react-native-safe-area-context';

import { glassBar, useBarCover } from '@/components/TabStack';
import { sep } from '@/copy';
import { setOnChange, sharedBy } from '@/lib/sharedValues';
import { useTokens } from '@/theme/tokens';

import { TAB_PAD, TUCK, WEEK_LINE as LINE } from './sectionGeometry';
import { Type } from './Type';

const ios = Platform.OS === 'ios';
/** 1 + 10 + 14 + 10 + 1: the band is 36 high at the default text size, its rules included; larger text grows it. */
const BAND_PAD = 10;
/**
 * The glass bar's fill runs from clear to whole over this much scroll past the first band's stick point, the band's own height
 * at the default text size, so it is whole before any row clears the band into the bar. It follows the offset with no
 * clock, so it needs no reduce motion path. Its curve is a quadratic ease out: half the fill lands in the first 30% of
 * the run.
 */
const FILL_RUN = 2 * (1 + BAND_PAD) + LINE;
const FILL_STEPS = [0, 0.25, 0.5, 0.75, 1];
/** Android's bar is opaque, so its fill runs before the stick point and is whole as the band docks. */
const FILL_FROM = ios ? 0 : -FILL_RUN;
const FILL_AT = FILL_STEPS.map((at) => FILL_FROM + at * FILL_RUN);
const FILL_TO = FILL_STEPS.map((at) => 1 - (1 - at) ** 2);
/** The first band's y while no band is laid out, past any offset, so the fill stays clear. */
const NO_BAND = 1e6;
/** Taller than any bar and the furthest pull under it; the fill is this high and slid up so its bottom edge meets the bar's. */
const FILL_SPAN = 600;

const WeekOpacity = createContext<Animated.AnimatedInterpolation<number> | null>(null);

/** `opens`: the list's first item, whose colour runs on up under the glass bar, at rest and through a pull. */
export function WeekHead({ week, range, opens = false, pushed = false }: { week: string; range?: string; opens?: boolean; pushed?: boolean }) {
  const { c, type } = useTokens();
  // Tab headings share the title background. Pushed weeks join the native glass bar.
  const joined = opens && glassBar;
  const opacity = useContext(WeekOpacity);
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={range ? week + sep + range : week}
      style={{ backgroundColor: pushed ? c.weekBand : c.bg }}
    >
      {joined ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: '100%', height: FILL_SPAN, backgroundColor: c.weekBand }} /> : null}
      <Animated.View style={{
        flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingHorizontal: type.gutter,
        paddingVertical: pushed ? BAND_PAD : TAB_PAD, opacity: opacity ?? 1, borderBottomWidth: 1,
        borderColor: c.weekBandEdge, borderTopWidth: pushed ? 1 : 0, borderTopColor: joined ? c.weekBand : c.weekBandEdge,
      }}>
        <Type style={{ fontSize: 11, lineHeight: LINE, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.ink, fontVariant: ['tabular-nums'] }}>{week}</Type>
        {range ? (
          <>
            <Type style={{ fontSize: 12, lineHeight: LINE, color: c.sub }}>{sep.trim()}</Type>
            <Type style={{ fontSize: 12, lineHeight: LINE, color: c.sub, fontVariant: ['tabular-nums'] }}>{range}</Type>
          </>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** What ScrollView hands its sticky header (ScrollView.js): the scroll offset, the header's layout and the next one's. */
type StickyHandle = { setNextHeaderY: (y: number) => void };
type StickyProps<T = Animated.Value> = {
  ref?: Ref<StickyHandle>;
  nextHeaderLayoutY?: number;
  scrollAnimatedValue: T;
  onLayout: (event: LayoutChangeEvent) => void;
  [prop: string]: unknown;
};

/** React Native's header only interpolates the scroll value, so an offset shifted by the cover drives it as well. */
const Sticky: ComponentType<{ scrollAnimatedValue: Animated.AnimatedAddition; [prop: string]: unknown }> = ScrollViewStickyHeader;

type Cover = ReturnType<typeof useBarCover> | Animated.AnimatedSubtraction;

/** A list's scroll offset shifted by the bar's cover, and the bar's fill as a function of it. */
type Line = { readonly scroll: Animated.Value; readonly cover: Cover; readonly shifted: Animated.AnimatedAddition; readonly fill: Animated.AnimatedInterpolation<number> };

/**
 * One list's bands: the gate that lets the cover in and whether it is open, each mounted band's y and the least of them,
 * a pushed screen's top safe area, each with a setter that skips an unchanged value, the list's line once a band has
 * seen its scroll value, the bar fills that follow it, and the setter for whether the bar is solid.
 */
type Bands = {
  readonly gate: Animated.Value;
  open: boolean;
  readonly ys: Map<object, number>;
  readonly first: Animated.Value;
  readonly toFirst: (y: number) => void;
  readonly inset: Animated.Value;
  readonly toInset: (top: number) => void;
  capped: { readonly bar: Cover; readonly cover: Cover } | null;
  line: Line | null;
  readonly watch: (show: () => void) => () => void;
  readonly show: () => void;
  readonly solid: (on: boolean) => void;
};

function lineOf(bands: Bands, scroll: Animated.Value, cover: Cover): Line {
  if (bands.line?.scroll === scroll && bands.line.cover === cover) return bands.line;
  // Past its own y less the cover, a header moves with the offset and holds `cover - TUCK` below the frame's top.
  const shifted = Animated.add(scroll, Animated.multiply(bands.gate, Animated.add(cover, -TUCK)));
  const fill = Animated.subtract(shifted, bands.first).interpolate({ inputRange: FILL_AT, outputRange: FILL_TO, extrapolate: 'clamp' });
  bands.line = { scroll, cover, shifted, fill };
  return bands.line;
}

/** The bar's cover, no more than its top safe area under a pushed screen's glass bar (see PushedFill). */
function coverOf(bands: Bands, bar: Cover, pushed: boolean): Cover {
  if (!glassBar || !pushed) return bar;
  if (bands.capped?.bar === bar) return bands.capped.cover;
  const over = Animated.subtract(bar, bands.inset).interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: 'clamp' });
  bands.capped = { bar, cover: Animated.subtract(bar, over) };
  return bands.capped.cover;
}

function useCover(bands: Bands, pushed: boolean): Cover {
  const bar = useBarCover(pushed);
  return useMemo(() => coverOf(bands, bar, pushed), [bands, bar, pushed]);
}

function firstOf(bands: Bands): number {
  return bands.ys.size > 0 ? Math.min(...bands.ys.values()) : NO_BAND;
}

// iOS's automatic inset puts a list at rest at a negative offset (minus the inset), but the scroll value reads 0 until the
// list's first scroll event, which would stick the first band at once; the cover joins once that offset arrives. One
// listener per scroll value serves all of a list's bands. The gate is the list's and stays open, so the listener goes
// with the first negative offset, and a band mounted deep in the list after that event stops under the bar as well.
const gateOn = sharedBy((scroll: Animated.Value, bands: Bands) => {
  if (bands.open) return () => undefined;
  const id = scroll.addListener(({ value }) => {
    if (value >= 0 || bands.open) return;
    bands.open = true;
    bands.gate.setValue(1);
    scroll.removeListener(id);
  });
  return () => scroll.removeListener(id);
});

// The glass bar is solid once the fill is whole, FILL_RUN past the first band's y, and always over a list a band opens.
const solidOn = sharedBy((shifted: Animated.AnimatedAddition, bands: Bands) => {
  const id = shifted.addListener(({ value }) => bands.solid(firstOf(bands) === 0 || value >= firstOf(bands) + FILL_RUN));
  return () => shifted.removeListener(id);
});

// ScrollView reports the next week's position through the sticky ref. The outgoing
// row keeps its opaque background while its words fade over the first eight points
// of the collision, before their top edge reaches the title. No scroll listeners.
function TabWeek({ ref, scrollAnimatedValue, onLayout, ...props }: StickyProps<Animated.AnimatedAddition>) {
  const sticky = useRef<StickyHandle>(null);
  const [edge] = useState(() => {
    let last = props.nextHeaderLayoutY;
    const next = new Animated.Value(last ?? 0);
    const present = new Animated.Value(last === undefined ? 0 : 1);
    const height = new Animated.Value(0);
    return {
      start: Animated.subtract(next, height),
      present,
      move(header: StickyHandle | null, y: number | undefined) {
        if (last === y) return;
        // ScrollViewStickyHeader uses zero for a missing collision point.
        header?.setNextHeaderY(y ?? 0);
        next.setValue(y ?? 0);
        if (last === undefined || y === undefined) present.setValue(y === undefined ? 0 : 1);
        last = y;
      },
      measure: setOnChange(height, 0),
    };
  });
  useImperativeHandle(ref, () => ({
    setNextHeaderY(y) {
      edge.move(sticky.current, y);
    },
  }), [edge]);
  // ScrollView sends layout changes through the ref, but a removed week sends
  // no layout. Reconcile even when the previous render also lacked a cached y.
  useLayoutEffect(() => {
    edge.move(sticky.current, props.nextHeaderLayoutY);
  });
  const opacity = useMemo(() => Animated.multiply(edge.present, Animated.subtract(scrollAnimatedValue, edge.start)).interpolate({
    inputRange: [0, TAB_PAD], outputRange: [1, 0], extrapolate: 'clamp',
  }), [edge, scrollAnimatedValue]);
  const measure = (event: LayoutChangeEvent) => {
    edge.measure(event.nativeEvent.layout.height);
    onLayout(event);
  };
  return (
    <WeekOpacity value={opacity}>
      <Sticky {...props} ref={sticky} onLayout={measure} scrollAnimatedValue={scrollAnimatedValue} />
    </WeekOpacity>
  );
}

function Stuck({ pushed, bands, scrollAnimatedValue, onLayout, ...props }: StickyProps & { pushed: boolean; bands: Bands }) {
  const cover = useCover(bands, pushed);
  const { shifted } = useMemo(() => lineOf(bands, scrollAnimatedValue, cover), [bands, scrollAnimatedValue, cover]);
  useEffect(() => bands.show(), [bands, shifted]);
  useEffect(() => (ios ? gateOn(scrollAnimatedValue, bands) : undefined), [scrollAnimatedValue, bands]);
  useEffect(() => pushed && glassBar ? solidOn(shifted, bands) : undefined, [bands, pushed, shifted]);
  const [band] = useState(() => ({}));
  useEffect(
    () => () => {
      bands.ys.delete(band);
      bands.toFirst(firstOf(bands));
      if (bands.ys.size === 0) bands.solid(false);
    },
    [bands, band],
  );
  const laidOut = (event: LayoutChangeEvent) => {
    bands.ys.set(band, event.nativeEvent.layout.y);
    bands.toFirst(firstOf(bands));
    if (firstOf(bands) === 0) bands.solid(true);
    onLayout(event);
  };
  if (!pushed) return <TabWeek {...props} onLayout={laidOut} scrollAnimatedValue={shifted} />;
  return <Sticky {...props} onLayout={laidOut} scrollAnimatedValue={shifted} />;
}

/** The header fill: the band's colour, its bottom edge on the bar's, its opacity the list's fill. */
function BarFill({ bands, pushed }: { bands: Bands; pushed: boolean }) {
  const { c } = useTokens();
  const cover = useCover(bands, pushed);
  const lift = useMemo(() => Animated.add(cover, -FILL_SPAN), [cover]);
  const fill = useSyncExternalStore(bands.watch, () => bands.line?.fill ?? 0);
  return <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: FILL_SPAN, backgroundColor: c.weekBand, opacity: fill, transform: [{ translateY: lift }] }} />;
}

/**
 * The fill of a pushed screen, drawn over its list. A sheet closing during the push makes react-native-screens skip the
 * bar's last height, so `useBarCover` and the box of `headerBackground`, which takes touches, keep the large title's.
 */
function PushedFill({ bands }: { bands: Bands }) {
  // A screen out of the window reports no inset, as it does while another tab is up.
  const onChange = ({ insets }: { insets: { top: number } }) => {
    if (insets.top > 0) bands.toInset(insets.top);
  };
  return (
    <SafeAreaListener pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: FILL_SPAN }} onChange={onChange}>
      <BarFill bands={bands} pushed />
    </SafeAreaListener>
  );
}

/** The sticky header a list's bands stand in, made once per list so it holds that list's `Bands`. */
function stuckIn(bands: Bands, pushed: boolean): (props: StickyProps) => ReactNode {
  return function Band(props: StickyProps) {
    return <Stuck {...props} pushed={pushed} bands={bands} />;
  };
}

type Options = { setOptions: (options: Partial<NativeStackNavigationOptions>) => void };

/**
 * A FlatList's props that stick its week heads, the items of kind `week`; `pushed` is a screen the tab's view pushed,
 * which draws `fill` after its list. The tab keeps a separate sticky row below the signal. Once the bar is solid
 * the list's top scroll edge effect is hidden.
 */
export function useWeekBands(items: readonly { kind: string }[], pushed = false) {
  const navigation = useNavigation<Options>();
  const latest = useRef(navigation);
  useEffect(() => {
    latest.current = navigation;
  }, [navigation]);
  const [bands] = useState<Bands>(() => {
    const fills = new Set<() => void>();
    let solid = false;
    // Android's pushed header is the page's colour and covers nothing, so a band stuck there keeps its top rule.
    const open = !(ios || pushed);
    const first = new Animated.Value(NO_BAND);
    const inset = new Animated.Value(0);
    return {
      gate: new Animated.Value(open ? 1 : 0),
      open,
      ys: new Map(),
      first,
      toFirst: setOnChange(first, NO_BAND),
      inset,
      toInset: setOnChange(inset, 0),
      capped: null,
      line: null,
      watch: (show) => {
        fills.add(show);
        return () => fills.delete(show);
      },
      show: () => {
        for (const show of fills) show();
      },
      solid: (on) => {
        if (on === solid) return;
        solid = on;
        if (glassBar && pushed) latest.current.setOptions({ scrollEdgeEffects: { top: on ? 'hidden' : 'automatic' } });
      },
    };
  });
  const [StickyHeaderComponent] = useState(() => stuckIn(bands, pushed));
  const stickyHeaderIndices = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < items.length; i++) if (items[i]?.kind === 'week') out.push(i);
    return out;
  }, [items]);
  return { bands: { stickyHeaderIndices, StickyHeaderComponent }, fill: glassBar && pushed ? <PushedFill bands={bands} /> : null };
}
