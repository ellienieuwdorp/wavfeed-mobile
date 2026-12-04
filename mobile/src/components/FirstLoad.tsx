/**
 * What Feed and New releases draw while the first walk runs and has brought them nothing yet (DESIGN-UI section 9): the
 * view that will land, as blocks in the track tone. Its lines are real Text holding a space, so they grow with the text
 * size as the words will, and its measures are the rows' and cards' own. New releases draws a week and no Upcoming
 * shelf, since the feed dates no Upcoming Release (ADR-0017) and its first pages bring weeks. The blocks breathe as one
 * layer on the UI thread while a turn is in flight and rest between turns and under reduce motion. They fade out as what
 * lands fades in over them (awaitFirstLoad).
 */
import { useEffect, type ReactNode } from 'react';
import { Platform, useWindowDimensions, View, type DimensionValue, type TextProps, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { useReduceMotion } from '@/player/motion';
import { captionTitle, type TextScale } from '@/theme/textSize';
import { rowText, useTokens } from '@/theme/tokens';

import { awaitFirstLoad, type FirstLoadView } from './filter/FilterEase';
import { CARD_ART, cardSurface, COVER, COVER_DATE, ModuleHead, SENTENCE } from './Curated';
import { ART, GAP, MIN_HEIGHT, TRAILING, WEEK_AIR } from './ReleaseRow';
import { Type } from './Type';
import { WeekHead } from './WeekHead';

/** Each half of a breath, slower than the hairline's sweep above it. */
const BREATH = { duration: 1600, easing: Easing.inOut(Easing.sin) };
const DIM = 0.7;
const REST = { duration: 400 };
const LEAVE = FadeOut.duration(240);

/** iOS draws the blocks on past a box the screen always holds (EMPTY_PLACE); Android would cut them there as they fade. */
const PLACE: ViewStyle = Platform.OS === 'ios' ? { height: 240 } : { flex: 1, overflow: 'hidden' };

const BLANK = ' ';
/** The most cards "Bought by people you follow" holds (DESIGN-UI section 5). */
const CARDS = 5;
/** Title and credit widths, taken in turn down the rows so they read as words. */
const WIDTHS: readonly (readonly [DimensionValue, DimensionValue])[] = [['58%', '40%'], ['42%', '52%'], ['70%', '34%'], ['50%', '46%']];

function widthsAt(n: number) {
  return WIDTHS[n % WIDTHS.length] ?? ['50%', '40%'];
}

function Block({ size, radius }: { size: number; radius: number }) {
  const { c } = useTokens();
  return <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: c.track }} />;
}

/** A block over the one line of text `children` draws, about as tall as its capitals. */
function Over({ width, left = 0, below = 0, children }: { width: DimensionValue; left?: number; below?: number; children: ReactNode }) {
  const { c } = useTokens();
  return (
    <View>
      {children}
      <View style={{ position: 'absolute', top: 0, bottom: below, left, right: left, justifyContent: 'center' }}>
        <View style={{ width, height: '56%', borderRadius: 4, backgroundColor: c.track }} />
      </View>
    </View>
  );
}

function Line({ width, ...text }: TextProps & { width: DimensionValue; scale?: TextScale }) {
  return (
    <Over width={width}>
      <Type {...text}>{BLANK}</Type>
    </Over>
  );
}

function Head({ width }: { width: DimensionValue }) {
  const { type } = useTokens();
  return (
    <Over width={width} left={type.gutter} below={12}>
      <ModuleHead title={BLANK} />
    </Over>
  );
}

function Tile({ n }: { n: number }) {
  const { fontScale } = useWindowDimensions();
  const [title, page] = widthsAt(n);
  const { style, ...caption } = captionTitle(fontScale);
  const { style: dateStyle, ...date } = captionTitle(fontScale, COVER_DATE);
  return (
    <View style={{ width: COVER.size }}>
      <Block {...COVER} />
      <View style={{ gap: 2, marginTop: 8 }}>
        <Line width={title} {...caption} style={[{ fontSize: 15 }, style]} />
        <Line width={page} style={{ fontSize: 13 }} />
        <Line width="64%" {...date} style={[COVER_DATE, dateStyle]} />
      </View>
    </View>
  );
}

function Card({ n }: { n: number }) {
  const { c } = useTokens();
  const [title, credit] = widthsAt(n);
  return (
    <View style={cardSurface(c)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Block {...CARD_ART} />
        <View style={{ flex: 1, gap: 4 }}>
          <Line width={title} style={{ fontSize: 16 }} />
          <Line width={credit} style={{ fontSize: 13 }} />
          <Block size={20} radius={10} />
        </View>
      </View>
      <Line width="82%" style={SENTENCE} />
    </View>
  );
}

function FeedShape() {
  const { type } = useTokens();
  const { width } = useWindowDimensions();
  const tiles = Math.ceil(width / COVER.size);
  return (
    <View style={{ gap: 24, paddingTop: 4 }}>
      <View>
        <Head width="62%" />
        <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: type.gutter }}>
          {Array.from({ length: tiles }, (_, n) => <Tile key={n} n={n} />)}
        </View>
      </View>
      <View>
        <Head width="68%" />
        <View style={{ gap: 12, paddingHorizontal: type.gutter }}>
          {Array.from({ length: CARDS }, (_, n) => <Card key={n} n={n} />)}
        </View>
      </View>
    </View>
  );
}

function Row({ n }: { n: number }) {
  const { type } = useTokens();
  const [title, credit] = widthsAt(n);
  const top = n === 0 ? WEEK_AIR : 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: MIN_HEIGHT + top, paddingTop: top, paddingLeft: type.gutter, paddingRight: TRAILING, gap: GAP }}>
      <Block {...ART} />
      <View style={{ flex: 1, gap: 2, paddingVertical: 6 }}>
        <Line width={title} style={rowText.title} />
        <Line width={credit} style={rowText.credit} />
      </View>
    </View>
  );
}

function ReleasesShape() {
  const { type } = useTokens();
  const { height } = useWindowDimensions();
  return (
    <>
      <Over width="44%" left={type.gutter}>
        <WeekHead week={BLANK} />
      </Over>
      {Array.from({ length: Math.ceil(height / MIN_HEIGHT) }, (_, n) => <Row key={n} n={n} />)}
    </>
  );
}

/** `label` is all a screen reader hears; `moving` while a turn is in flight. */
export function FirstLoad({ view, label, moving }: { view: FirstLoadView; label: string; moving: boolean }) {
  const reduce = useReduceMotion();
  const level = useSharedValue(1);
  const breathing = moving && !reduce;
  useEffect(() => {
    level.set(breathing ? withRepeat(withSequence(withTiming(DIM, BREATH), withTiming(1, BREATH)), -1) : withTiming(1, REST));
  }, [level, breathing]);
  useEffect(() => (reduce ? undefined : awaitFirstLoad(view)), [view, reduce]);
  const breath = useAnimatedStyle(() => ({ opacity: level.get() }));
  return (
    <Animated.View exiting={reduce ? undefined : LEAVE} accessible accessibilityLabel={label} style={[PLACE, { pointerEvents: 'none' }]}>
      <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, breath]}>
        {view === 'feed' ? <FeedShape /> : <ReleasesShape />}
      </Animated.View>
    </Animated.View>
  );
}
