/**
 * One Release as a list cell: 56pt art, the title and the credit line (creditText), the day in small caps on the full
 * Upcoming list only, and up to three faces of who bought it at the right edge. A swipe right wishlists
 * (WishlistSwipe). The art is the play control (PlayArt, DESIGN-UI section 11) and a press on the body plays too and
 * moves the art through BodyPress; the two sit side by side, neither inside the other's Pressable. VoiceOver meets the
 * row as one element and TalkBack the body as one button; both say the whole row (heardRow) and carry the row menu's
 * items as actions (VIS-9). The iOS hairline is left out where `rule` is false and around the row in the transport. A
 * Drop's row starts at the Track `from` names.
 */
import { memo, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { creditText, spokenFacts, tracksOutPhrase, tracksOutBadge } from '@/copy';
import type { FanRef } from '@/domain/views';
import { BodyPress, usePressMotion } from '@/player/motion';
import { ripple, rowText, SCROLL_PRESS_DELAY_MS, useTokens } from '@/theme/tokens';
import { useMembership } from '@/wishlist/state';

import { AvatarStack } from './AvatarStack';
import { PlayArt, useArtState, useInTransport } from './PlayArt';
import { creditOf, usePlay, type RowRelease } from './playable';
import { heardRow, type HeardRow, type SpokenActions } from './rowActions';
import { RowMenu } from './RowMenu';
import { Type } from './Type';
import { useHiddenWhileSwiped, useTakenBySwipe, WishlistSwipe } from './WishlistSwipe';

const ios = Platform.OS === 'ios';
export const ART = { size: 56, radius: ios ? 6 : 8 } as const;
export const GAP = ios ? 12 : 16;
/** The 56 art with 6pt above and below it on iOS, 8dp on Android; a row with the day line or a larger text grows. */
export const MIN_HEIGHT = ios ? 68 : 72;
/** The room a week's first and last rows add beside its bands, so the 6 a row leaves round its art grows to 12. */
export const WEEK_AIR = 6;
export const TRAILING = 16;
/** A row's faces: 24pt discs, three then "+N" (the author's request of 2026-10-15). */
const FACE = 24;
const FACES_CAP = 3;
/** The iOS hairline starts at the text column: the 20pt gutter, the art and the gap. */
const RULE_LEFT = 20 + ART.size + GAP;

/**
 * Spread on a FlatList of rows or Upcoming cards. `strictMode` memoises the row renderer so a row re-renders only with
 * its item (the types lack the prop, hence the cast); `removeClippedSubviews` stays off, since a detached cell leaves
 * the row menu's Compose host with no window position; `windowSize` 5 keeps two screens either side, not ten, so a
 * filter change does not hold New releases for most of a second.
 */
export const ROW_LIST = { strictMode: true, removeClippedSubviews: false, windowSize: 5 } as object;

type RowProps = {
  release: RowRelease;
  /** The eyebrow, "13 Oct" from onDayPhrase, in the full Upcoming list only; null in the released weeks. */
  day: string | null;
  /** The day as the label says it: "Wed 7" from dayLabel, "out Tue 13 Oct" with its weekday. */
  heardDay: string;
  /** The Tracks of a Drop or an Upcoming Release that play, and how many it has: the "1/4" badge on the art's corner. */
  tracksOut?: number | null;
  numTracks?: number | null;
  /** The people you follow who bought it, as the faces. */
  buyers: readonly FanRef[];
  /** The Track a press starts at; the first that streams when absent. */
  from?: string | null;
  /** The iOS hairline under the row; false above a week head or anything else that is not a row. */
  rule: boolean;
  /** A week's first and last row: WEEK_AIR more beside the band, inside the row, so its lights and presses reach it. */
  first?: boolean;
  last?: boolean;
};

/**
 * The faces' press area reaches 44pt tall on iOS and 48dp on Android, centred on the row's two lines, and out to the
 * screen's edge on the right (finding VIS-13, DESIGN-UI section 11).
 */
const FACES_SLOP = { top: ios ? 10 : 12, bottom: ios ? 10 : 12, left: 8, right: TRAILING };

/** The label the iOS row and the Android body say, kept current with the transport and the wishlist. */
function useHeard(release: RowRelease, heard: HeardRow): { label: string; watch: ReactNode } {
  const { pause, watch } = useArtState(release);
  const membership = useMembership(release.itemType, release.itemId);
  return { label: heardRow(heard, membership, pause), watch };
}

type Spoken = { release: RowRelease; heard: HeardRow; onActivate: () => void; actions: SpokenActions };

/**
 * The iOS row as one VoiceOver element (VIS-9): activation plays and the menu's items are its actions; touch still lands
 * on the art and the body inside it. Only it reads the transport and the wishlist, so a new play or press re-renders
 * the element and not the cells it wraps.
 */
function SpokenRow({ release, heard, onActivate, actions, style, children }: Spoken & { style: ViewStyle; children: ReactNode }) {
  const { label, watch } = useHeard(release, heard);
  return (
    <View accessible accessibilityRole="button" accessibilityLabel={label} onAccessibilityTap={onActivate} {...actions} style={style}>
      {watch}
      {children}
    </View>
  );
}

/** Android's body as one TalkBack button saying the whole row, the menu's items as its actions; a press moves the art and ripples. */
function TalkBackBody({ release, heard, actions, onPress, onLongPress, onPressIn, onPressOut, style, children }: { release: RowRelease; heard: HeardRow; actions: SpokenActions; onPress: () => void; onLongPress: () => void; onPressIn: () => void; onPressOut: () => void; style: ViewStyle; children: ReactNode }) {
  const { c } = useTokens();
  const { label, watch } = useHeard(release, heard);
  const taken = useTakenBySwipe();
  return (
    <Pressable
      onPress={() => {
        if (!taken()) onPress();
      }}
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      unstable_pressDelay={SCROLL_PRESS_DELAY_MS}
      hitSlop={{ left: GAP }}
      accessibilityRole="button"
      accessibilityLabel={label}
      {...actions}
      android_ripple={ripple(c.track)}
      style={style}
    >
      {watch}
      {children}
    </Pressable>
  );
}

/** iOS's body, the text column: a press plays unless the row's swipe took the touch, and it lights the row and moves the art. */
function IosBody({ onPress, onLongPress, onPressIn, onPressOut, style, children }: { onPress: () => void; onLongPress: () => void; onPressIn: () => void; onPressOut: () => void; style: ViewStyle; children: ReactNode }) {
  const taken = useTakenBySwipe();
  return (
    <Pressable
      onPress={() => {
        if (!taken()) onPress();
      }}
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      unstable_pressDelay={SCROLL_PRESS_DELAY_MS}
      hitSlop={{ left: GAP }}
      accessible={false}
      style={style}
    >
      {children}
    </Pressable>
  );
}

/** The art's press area is the row's full height, air included, the art centred in the rest, so no strip is dead. */
const ART_COLUMN: ViewStyle = { alignSelf: 'stretch', justifyContent: 'center' };

const BODY_PAD = 6;
const BODY: ViewStyle = { flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 1 };
const TEXT_AND_FACES: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 8 };
const TEXT: ViewStyle = { flex: 1, minWidth: 0, gap: 2 };

/**
 * The row in the transport, lit in the track tone with no hairline under it; on iOS it also covers the hairline of the
 * row above, which later cells draw over. Only it reads the transport, so a new play re-renders it and not the row. The
 * hairline leaves while the row's swipe moves it (WishlistSwipe).
 */
function RowLight({ release, rule }: { release: RowRelease; rule: boolean }) {
  const { c } = useTokens();
  const live = useInTransport(release);
  const swiped = useHiddenWhileSwiped();
  return (
    <>
      {live ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.track }]} /> : null}
      {ios && live ? <View pointerEvents="none" style={[styles.cover, { backgroundColor: c.bg }]} /> : null}
      {ios && rule && !live ? <Animated.View pointerEvents="none" style={[styles.rule, { backgroundColor: c.border }, swiped]} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', left: 0, right: 0, top: -StyleSheet.hairlineWidth, height: StyleSheet.hairlineWidth },
  rule: { position: 'absolute', left: RULE_LEFT, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
});

/**
 * Memoised: a list hands its rows the view's own Release objects and plain values, so when a filter change rebuilds the
 * list's items a row still standing skips its render (the author's request of 2026-10-14).
 */
export const ReleaseRow = memo(function ReleaseRow({ release, day, heardDay, tracksOut = null, numTracks = null, buyers, from, rule, first = false, last = false }: RowProps) {
  const { c, type } = useTokens();
  const play = usePlay();
  const { width } = useWindowDimensions();
  const { progress, onPressIn, onPressOut } = usePressMotion();
  const lit = useAnimatedStyle(() => ({ opacity: Math.max(0, progress.get()) }));
  const credit = creditOf(release);
  const count = tracksOutPhrase(tracksOut, numTracks);
  const badge = tracksOutBadge(tracksOut, numTracks);
  const heard: HeardRow = { title: release.title, credit, day: heardDay, count, buyers };
  const lines = (
    <>
      {day ? (
        <Type numberOfLines={1} style={[rowText.eyebrow, { color: c.faint, marginBottom: 1 }]}>
          {day}
        </Type>
      ) : null}
      <View style={TEXT_AND_FACES}>
        <View style={TEXT}>
          <Type numberOfLines={1} style={[rowText.title, { color: c.ink }]}>
            {release.title}
          </Type>
          <Type numberOfLines={1} style={[rowText.credit, { color: c.sub }]}>
            {creditText(credit)}
          </Type>
        </View>
        {buyers.length > 0 ? (
          <View style={{ marginRight: 2 }}>
            <AvatarStack fans={buyers} cap={FACES_CAP} size={FACE} opens hitSlop={FACES_SLOP} />
          </View>
        ) : null}
      </View>
    </>
  );
  const top = first ? WEEK_AIR : 0;
  const bottom = last ? WEEK_AIR : 0;
  const row: ViewStyle = { flexDirection: 'row', alignItems: 'center', minHeight: MIN_HEIGHT + top + bottom, paddingLeft: type.gutter, paddingRight: TRAILING, gap: GAP };
  const artColumn: ViewStyle = { ...ART_COLUMN, paddingTop: top, paddingBottom: bottom };
  const body: ViewStyle = { ...BODY, paddingTop: BODY_PAD + top, paddingBottom: BODY_PAD + bottom };
  return (
    <BodyPress.Provider value={progress}>
      <RowMenu release={release} boughtBy={buyers} from={from}>
        {(openMenu, actions) => {
          const art = (
            <PlayArt
              release={release}
              {...ART}
              onLongPress={openMenu}
              from={from}
              spoken={count === null ? undefined : spokenFacts([count, heardDay])}
              badge={badge}
              hitSlop={{ left: type.gutter }}
              style={artColumn}
            />
          );
          if (!ios) {
            return (
              <WishlistSwipe release={release} width={width}>
                <View style={row}>
                  <RowLight release={release} rule={rule} />
                  {art}
                  <TalkBackBody release={release} heard={heard} actions={actions} onPress={() => play(release, from)} onLongPress={openMenu} onPressIn={onPressIn} onPressOut={onPressOut} style={body}>
                    {lines}
                  </TalkBackBody>
                </View>
              </WishlistSwipe>
            );
          }
          return (
            <WishlistSwipe release={release} width={width}>
              <SpokenRow release={release} heard={heard} onActivate={() => play(release, from)} actions={actions} style={row}>
                <RowLight release={release} rule={rule} />
                <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.track }, lit]} />
                {art}
                <IosBody onPress={() => play(release, from)} onLongPress={openMenu} onPressIn={onPressIn} onPressOut={onPressOut} style={body}>
                  {lines}
                </IosBody>
              </SpokenRow>
            </WishlistSwipe>
          );
        }}
      </RowMenu>
    </BodyPress.Provider>
  );
});
