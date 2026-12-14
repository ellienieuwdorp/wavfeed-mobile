/**
 * The row's wishlist swipe: a finger moving right slides the row over an orange panel; past half the row's width the
 * panel says Wishlist or Remove, latched as the pan starts, and a light haptic ticks once. Lifting there is one press
 * through the heart's `useWishlistPress` on the `swipe` surface (ADR-0016 amendment 2026-10-12); lifting short or a
 * cancel presses nothing, and the row springs back. Android then offers Undo; on iOS the swipe again is the undo. The
 * pan starts only past the edge strips and on a sideways drag, so the back gestures, scrolling and the long press keep
 * working. On iOS the pan does not cancel the row's Pressables, so they ask useTakenBySwipe first. The swipe is off
 * while membership is not asked yet. The panel mounts on a row's first touch.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { WishlistWriteKind } from '@/bandcamp/wishlist';
import { copy } from '@/copy';
import { turnedOnHaptic } from '@/lib/haptics';
import { useTokens } from '@/theme/tokens';
import type { WishlistTarget } from '@/wishlist/exchange';
import { useWishlistPress, type Membership } from '@/wishlist/state';
import { swipeAt, swipeVerb, undoOf } from '@/wishlist/swipe';

import { useNotice } from './noticeState';
import type { RowRelease } from './playable';
import { Type } from './Type';

const ios = Platform.OS === 'ios';
/**
 * A drag decides after this many points: sideways it is the swipe's, up or down the list's. A leftward drag is taken
 * too and moves nothing, so it cannot end as the row's tap and play.
 */
const DECIDE = 12;
/** The screen's edge strip, where iOS's edge pop and Android's back gesture start, is never the swipe's. */
const EDGE = ios ? 20 : 24;
/** The panel's words and glyph, white on the orange as CSS5 draws them. */
const ON_PANEL = '#ffffff';
const GLYPH = 24;
/** Critically damped, so the row settles at rest without passing it. */
const BACK = { mass: 1, stiffness: 400, damping: 40 };

/**
 * A press this long after a swipe ended is the swipe's own touch ending: the press reaches JS after the gesture's end
 * on the UI thread, and no finger lifts and taps again this fast.
 */
const TAKEN_MS = 250;

/** The wall clock, the same on the UI thread and in JS. */
function clock(): number {
  'worklet';
  return Date.now();
}

/**
 * The enclosing row's swipe: how far it has moved the row, for what the row hides while it is moved, and when it last
 * ended, for the presses inside it.
 */
const SwipeState = createContext<{ dx: SharedValue<number>; endedAt: SharedValue<number>; active: boolean } | null>(null);

/** Whether the enclosing row's swipe panel has been armed by a touch yet. */
export function useSwipeActive(): boolean {
  return useContext(SwipeState)?.active ?? false;
}

/** Hides a row's hairline while its swipe moves it (CSS5's `.row5.sw .rin::after`); shown outside a swipe. */
export function useHiddenWhileSwiped() {
  const dx = useContext(SwipeState)?.dx ?? null;
  return useAnimatedStyle(() => ({ opacity: dx !== null && dx.get() > 0 ? 0 : 1 }));
}

/** For a press inside a row: whether the enclosing swipe took the touch that ends in it, so the press plays nothing. */
export function useTakenBySwipe(): () => boolean {
  const swipe = useContext(SwipeState);
  return useCallback(() => swipe !== null && clock() - swipe.endedAt.get() < TAKEN_MS, [swipe]);
}

type Props = { release: RowRelease; width: number; membership: Membership; reduce: boolean; children: ReactNode };

export function WishlistSwipe({ release, width, membership, reduce, children }: Props) {
  const { c } = useTokens();
  const verb = swipeVerb(membership);
  const canSwipe = verb !== null;
  const press = useWishlistPress('swipe');
  const { show } = useNotice();
  const dx = useSharedValue(0);
  const armed = useSharedValue(false);
  const removing = useSharedValue(false);
  const { itemId, itemType } = release;
  const item = useSharedValue({ itemId, itemType });
  const began = useSharedValue({ itemId, itemType });
  const endedAt = useSharedValue(0);
  const panelMounted = useSharedValue(false);
  const [panelDrawn, setPanelDrawn] = useState(false);
  const state = useMemo(() => ({ dx, endedAt, active: panelDrawn }), [dx, endedAt, panelDrawn]);

  const wantRemove = verb === 'remove';
  useLayoutEffect(() => {
    item.set({ itemId, itemType });
  }, [item, itemId, itemType]);

  const commit = useCallback((key: WishlistTarget['release'], action: WishlistWriteKind) => {
    const target: WishlistTarget = { ...key, release: key };
    // The swipe ticked as it passed half, its one haptic; the snackbar's Undo is a button and gets the heart's.
    if (!press(target, action, true) || ios) return;
    show({
      code: null,
      text: action === 'add' ? copy.swipe.added : copy.swipe.removed,
      action: { label: copy.swipe.undo, onPress: () => void press(target, undoOf(action)) },
    });
  }, [press, show]);

  const mountPanel = useCallback(() => setPanelDrawn(true), []);

  // Keep one native PanGestureHandler across row recycles so scrolling never tears down worklets.
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(canSwipe)
        .activeOffsetX([-DECIDE, DECIDE])
        .failOffsetY([-DECIDE, DECIDE])
        .hitSlop({ left: -EDGE, right: -EDGE })
        .onBegin(() => {
          // Keep the release the user touched even if JS handles the write after a scroll.
          began.set(item.get());
          // A finger is down at least DECIDE points before the row moves, which leaves the panel a frame or two to mount.
          if (!panelMounted.get()) {
            panelMounted.set(true);
            scheduleOnRN(mountPanel);
          }
        })
        .onStart(() => {
          removing.set(wantRemove);
          armed.set(false);
        })
        .onUpdate((e) => {
          const at = swipeAt(e.translationX, width);
          dx.set(at.dx);
          if (at.armed === armed.get()) return;
          armed.set(at.armed);
          if (at.armed) scheduleOnRN(turnedOnHaptic);
        })
        .onEnd((_e, success) => {
          endedAt.set(clock());
          if (success && armed.get()) scheduleOnRN(commit, began.get(), removing.get() ? 'remove' : 'add');
        })
        .onFinalize(() => {
          dx.set(reduce ? 0 : withSpring(0, BACK));
        }),
    [canSwipe, began, item, panelMounted, mountPanel, removing, wantRemove, armed, width, dx, endedAt, commit, reduce],
  );

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: dx.get() }] }));

  return (
    <GestureDetector gesture={pan}>
      <View>
        {panelDrawn ? <Panel dx={dx} armed={armed} removing={removing} width={width} /> : null}
        <Animated.View style={[panelDrawn ? { backgroundColor: c.bg } : null, slide]}>
          <SwipeState.Provider value={state}>{children}</SwipeState.Provider>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

type PanelProps = { dx: SharedValue<number>; armed: SharedValue<boolean>; removing: SharedValue<boolean>; width: number };

function Panel({ dx, armed, removing, width }: PanelProps) {
  const { c } = useTokens();
  const panel = useAnimatedStyle(() => ({ width: dx.get() }));
  const addReach = useAnimatedStyle(() => ({ opacity: !removing.get() && !armed.get() ? 1 : 0 }));
  const addCommit = useAnimatedStyle(() => ({ opacity: !removing.get() && armed.get() ? 1 : 0 }));
  const removeReach = useAnimatedStyle(() => ({ opacity: removing.get() && !armed.get() ? 1 : 0 }));
  const removeCommit = useAnimatedStyle(() => ({ opacity: removing.get() && armed.get() ? 1 : 0 }));
  return (
    <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[styles.panel, { backgroundColor: c.wishlist }, panel]}>
      <Animated.View style={[styles.reach, addReach]}>
        <Ionicons name="heart-outline" size={GLYPH} color={ON_PANEL} />
      </Animated.View>
      <Animated.View style={[styles.reach, removeReach]}>
        <Ionicons name="heart-dislike-outline" size={GLYPH} color={ON_PANEL} />
      </Animated.View>
      <Animated.View style={[styles.commit, { width }, addCommit]}>
        <Ionicons name="heart" size={GLYPH} color={ON_PANEL} />
        <Type numberOfLines={1} style={styles.word}>
          {copy.swipe.add}
        </Type>
      </Animated.View>
      <Animated.View style={[styles.commit, { width }, removeCommit]}>
        <Ionicons name="heart-dislike" size={GLYPH} color={ON_PANEL} />
        <Type numberOfLines={1} style={styles.word}>
          {copy.swipe.remove}
        </Type>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // The panel clips its own words; the row is not clipped, so the playing row's iOS cover still reaches the row above.
  panel: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  // CSS5's `.swl`: the heart 20 in from the panel's moving edge while it reaches, 24 from the row's start once committed.
  reach: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 20 },
  commit: { position: 'absolute', left: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 24 },
  word: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: ON_PANEL },
});
