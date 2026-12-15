/**
 * One Release as a list cell: 56pt art, the title and the credit line (creditText), the day in small caps on the full
 * Upcoming list only, and up to three faces of who bought it at the right edge. A swipe right wishlists
 * (WishlistSwipe). The art is the play control (PlayArt, DESIGN-UI section 11) and a press on the body plays too and
 * moves the art through BodyPress; the two sit side by side, neither inside the other's Pressable. VoiceOver meets the
 * row as one element and TalkBack the body as one button; both say the whole row (heardRow) and carry the row menu's
 * items as actions (VIS-9). The iOS hairline is left out where `rule` is false and around the row in the transport. A
 * Drop's row starts at the Track `from` names.
 */
import { createContext, memo, useContext, type ReactNode } from 'react';
import { Animated, useWindowDimensions, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Reanimated from 'react-native-reanimated';

import { creditText, spokenFacts, tracksOutPhrase, tracksOutBadge } from '@/copy';
import { BodyPress, usePressMotionFor, useReduceMotion } from '@/player/motion';
import { ripple, rowText, PLAY_PRESS_DELAY_MS, type, useTokens } from '@/theme/tokens';
import { useMembership, type Membership } from '@/wishlist/state';

import { AvatarStack } from './AvatarStack';
import { PlayArt, useArtState } from './PlayArt';
import { creditOf, usePlay } from './playable';
import { sameRow, type RowProps } from './rowData';
import { heardRow, type HeardRow, type SpokenActions } from './rowActions';
import { RowMenu } from './RowMenu';
import { Type } from './Type';
import { useHiddenWhileSwiped, useSwipeActive, useTakenBySwipe, WishlistSwipe } from './WishlistSwipe';

const ios = Platform.OS === 'ios';
export const ART = { size: 56, radius: ios ? 6 : 8 } as const;
const GAP = ios ? 12 : 16;
/** The 56 art with 6pt above and below it on iOS, 8dp on Android; a row with the day line or a larger text grows. */
export const MIN_HEIGHT = ios ? 68 : 72;
const TRAILING = 16;

/** New releases, Upcoming and the loading placeholder share the same row layout. */
export const RELEASE_ROW: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  minHeight: MIN_HEIGHT,
  paddingLeft: type.gutter,
  paddingRight: TRAILING,
  gap: GAP,
};

/** A row's faces: 24pt discs, three then "+N" (the author's request of 2026-10-15). */
const FACE = 24;
const FACES_CAP = 3;
/** The iOS hairline starts at the text column: the 20pt gutter, the art and the gap. */
const RULE_LEFT = type.gutter + ART.size + GAP;

/**
 * Spread on a FlatList of rows or Upcoming cards. `strictMode` memoises the row renderer so a row re-renders only with
 * its item (the types lack the prop, hence the cast); `removeClippedSubviews` stays off, since a detached cell leaves
 * the row menu's Compose host with no window position; `windowSize` 5 keeps two screens either side, not ten, so a
 * filter change does not hold New releases for most of a second.
 */
export const ROW_LIST = { strictMode: true, removeClippedSubviews: false, windowSize: 5 } as object;

/**
 * The faces' press area reaches 44pt tall on iOS and 48dp on Android, centred on the row's two lines, and out to the
 * screen's edge on the right (finding VIS-13, DESIGN-UI section 11).
 */
const FACES_SLOP = { top: ios ? 10 : 12, bottom: ios ? 10 : 12, left: 8, right: TRAILING };
const BODY_SLOP = { left: GAP };
const ART_SLOP = { left: type.gutter };
const FACES_WRAP: ViewStyle = { marginRight: 2 };

/** Shared list width so each row avoids subscribing to Dimensions individually. */
export const ListWidth = createContext<number | null>(null);

type Spoken = { heard: HeardRow; membership: Membership; pause: boolean; onActivate: () => void; actions: SpokenActions };

/**
 * The iOS row as one VoiceOver element (VIS-9): activation plays and the menu's items are its actions; touch still lands
 * on the art and the body inside it.
 */
function SpokenRow({ heard, membership, pause, onActivate, actions, style, children }: Spoken & { style: ViewStyle; children: ReactNode }) {
  return (
    <View accessible accessibilityRole="button" accessibilityLabel={heardRow(heard, membership, pause)} onAccessibilityTap={onActivate} {...actions} style={style}>
      {children}
    </View>
  );
}

/** Android's body as one TalkBack button saying the whole row, the menu's items as its actions; a press moves the art and ripples. */
function TalkBackBody({ heard, membership, pause, actions, onPress, onLongPress, onPressIn, onPressOut, style, children }: { heard: HeardRow; membership: Membership; pause: boolean; actions: SpokenActions; onPress: () => void; onLongPress: () => void; onPressIn: () => void; onPressOut: () => void; style: ViewStyle; children: ReactNode }) {
  const { c } = useTokens();
  const taken = useTakenBySwipe();
  return (
    <Pressable
      onPress={() => {
        if (!taken()) onPress();
      }}
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      unstable_pressDelay={PLAY_PRESS_DELAY_MS}
      hitSlop={BODY_SLOP}
      accessibilityRole="button"
      accessibilityLabel={heardRow(heard, membership, pause)}
      {...actions}
      android_ripple={ripple(c.track)}
      style={style}
    >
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
      unstable_pressDelay={PLAY_PRESS_DELAY_MS}
      hitSlop={BODY_SLOP}
      accessible={false}
      style={style}
    >
      {children}
    </Pressable>
  );
}

/** The art stays centred while its press area spans the full row height. */
const ART_COLUMN: ViewStyle = { alignSelf: 'stretch', justifyContent: 'center' };

const BODY: ViewStyle = { flex: 1, alignSelf: 'stretch', justifyContent: 'center', paddingVertical: 6, gap: 1 };
const TEXT_AND_FACES: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 8 };
const TEXT: ViewStyle = { flex: 1, minWidth: 0, gap: 2 };

function SwipedIosRule({ color }: { color: string }) {
  const swiped = useHiddenWhileSwiped();
  return <Reanimated.View pointerEvents="none" style={[styles.rule, { backgroundColor: color }, swiped]} />;
}

function IosRule({ color }: { color: string }) {
  const active = useSwipeActive();
  if (active) return <SwipedIosRule color={color} />;
  return <View pointerEvents="none" style={[styles.rule, { backgroundColor: color }]} />;
}

/**
 * The row in the transport, lit in the track tone with no hairline under it; on iOS it also covers the hairline of the
 * row above, which later cells draw over. The hairline attaches Reanimated only once a row is touched for swipe.
 */
function RowLight({ live, rule }: { live: boolean; rule: boolean }) {
  const { c } = useTokens();
  return (
    <>
      {live ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.track }]} /> : null}
      {ios && live ? <View pointerEvents="none" style={[styles.cover, { backgroundColor: c.bg }]} /> : null}
      {ios && rule && !live ? <IosRule color={c.border} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', left: 0, right: 0, top: -StyleSheet.hairlineWidth, height: StyleSheet.hairlineWidth },
  rule: { position: 'absolute', left: RULE_LEFT, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
});

export const ReleaseRow = memo(function ReleaseRow(props: RowProps) {
  const width = useContext(ListWidth);
  return width === null ? <StandaloneRow {...props} /> : <RowContent {...props} width={width} />;
}, sameRow);

function StandaloneRow(props: RowProps) {
  const { width } = useWindowDimensions();
  return <RowContent {...props} width={width} />;
}

function RowContent({ width, release, day, heardDay, tracksOut = null, numTracks = null, buyers, from, rule }: RowProps & { width: number }) {
  const { c } = useTokens();
  const play = usePlay();
  const membership = useMembership(release.itemType, release.itemId);
  const reduce = useReduceMotion();
  const artState = useArtState(release);
  const { progress, onPressIn, onPressOut } = usePressMotionFor(reduce);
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
          <View style={FACES_WRAP}>
            <AvatarStack fans={buyers} cap={FACES_CAP} size={FACE} opens hitSlop={FACES_SLOP} />
          </View>
        ) : null}
      </View>
    </>
  );
  const playArtState = { live: artState.live, pause: artState.pause, watch: null };
  return (
    <BodyPress.Provider value={progress}>
      {artState.watch}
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
              hitSlop={ART_SLOP}
              style={ART_COLUMN}
              state={playArtState}
              reduced={reduce}
            />
          );
          if (!ios) {
            return (
              <WishlistSwipe release={release} width={width} membership={membership} reduce={reduce}>
                <View style={RELEASE_ROW}>
                  <RowLight live={artState.live} rule={rule} />
                  {art}
                  <TalkBackBody heard={heard} membership={membership} pause={artState.pause} actions={actions} onPress={() => play(release, from)} onLongPress={openMenu} onPressIn={onPressIn} onPressOut={onPressOut} style={BODY}>
                    {lines}
                  </TalkBackBody>
                </View>
              </WishlistSwipe>
            );
          }
          return (
            <WishlistSwipe release={release} width={width} membership={membership} reduce={reduce}>
              <SpokenRow heard={heard} membership={membership} pause={artState.pause} onActivate={() => play(release, from)} actions={actions} style={RELEASE_ROW}>
                <RowLight live={artState.live} rule={rule} />
                <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.track, opacity: progress }]} />
                {art}
                <IosBody onPress={() => play(release, from)} onLongPress={openMenu} onPressIn={onPressIn} onPressOut={onPressOut} style={BODY}>
                  {lines}
                </IosBody>
              </SpokenRow>
            </WishlistSwipe>
          );
        }}
      </RowMenu>
    </BodyPress.Provider>
  );
}
