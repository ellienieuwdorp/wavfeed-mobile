/**
 * The player sheet's tracklist (DESIGN-UI sections 10 and 12): a "Tracks" head and one fixed-height row per
 * Track of the Release in the transport, the number in tabular figures, the title and the m:ss trailing; the title
 * grows to the row cap and the number and time keep their size in the fixed row (DESIGN-UI section 7). The playing
 * Track swaps its number for a live mark in the accent, three bars that stand still while paused or under reduce motion;
 * Android draws the list on a panel with that row filled. A Track without a stream is faint, says "no preview" and takes no
 * press; a capped one adds "preview" after its time. A Track not out yet is as faint and says nothing in that slot,
 * only its spoken label naming it. Every playable row carries the heart for its own Track and plays it on a press.
 * While a play reads its page the held tracklist draws, its starting Track as the playing row.
 */
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Heart } from '@/components/Heart';
import { Type } from '@/components/Type';
import { sep } from '@/copy';
import type { Track } from '@/domain/views';
import { playerCopy } from '@/player/copy';
import { useReduceMotion } from '@/player/motion';
import { isStreamable, type PlayableRelease } from '@/player/transport';
import { PRESS_FLASH, ripple, SCROLL_PRESS_DELAY_MS, useTokens } from '@/theme/tokens';
import { trackHeart } from '@/wishlist/target';

import { clock, usePlayer, usePlayerActions } from './playerState';

const ios = Platform.OS === 'ios';

export const ROW = ios ? 52 : 56;
const HEAD_TOP = ios ? 8 : 12;
const HEAD_BOTTOM = ios ? 4 : 0;
/** The "Tracks" head's padding and its line at the default text size, which the player sheet counts when it sizes the art. */
export const TRACKS_HEAD_PAD = HEAD_TOP + HEAD_BOTTOM;
export const TRACKS_HEAD_LINE = ios ? 22 : 24;
const NUMBER = ios ? 28 : 24;
const ROW_GAP = 12;
/** Android's panel: its distance from the sheet's edges, its rows' from its own, and its text's from a row's. */
const PANEL = { margin: 16, inset: 4, text: 12 } as const;
const BAR_HEIGHT = ios ? 14 : 16;
const BAR_WIDTH = 3;
const BAR_LOW = ios ? 0.25 : 0.4;
const BAR_REST = [0.45, 1, 0.7] as const;
const BAR_MS = [420, 540, 360] as const;
const tabular = ['tabular-nums' as const];

function LiveMark({ playing, colour }: { playing: boolean; colour: string }) {
  const reduce = useReduceMotion();
  const [bars] = useState(() => BAR_REST.map((rest) => new Animated.Value(rest)));
  useEffect(() => {
    bars.forEach((bar, i) => bar.setValue(BAR_REST[i] ?? 1));
    if (!playing || reduce) return;
    const loops = bars.map((bar, i) => {
      const ms = BAR_MS[i] ?? 450;
      return Animated.loop(
        Animated.sequence([
          Animated.timing(bar, { toValue: BAR_LOW, duration: ms, easing: Easing.inOut(Easing.poly(2)), useNativeDriver: true }),
          Animated.timing(bar, { toValue: 1, duration: ms, easing: Easing.inOut(Easing.poly(2)), useNativeDriver: true }),
        ]),
      );
    });
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [bars, playing, reduce]);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: BAR_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}
    >
      {bars.map((bar, i) => (
        <Animated.View
          key={i}
          style={{ width: BAR_WIDTH, height: BAR_HEIGHT, borderRadius: BAR_WIDTH / 2, backgroundColor: colour, transformOrigin: 'bottom', transform: [{ scaleY: bar }] }}
        />
      ))}
    </View>
  );
}

type RowProps = {
  release: PlayableRelease;
  track: Track;
  index: number;
  current: boolean;
  playing: boolean;
  pressable: boolean;
  first: boolean;
  side: number;
};

function rowLabel(track: Track, live: boolean, current: boolean, playing: boolean): string {
  if (!live) return track.out ? playerCopy.silentTrack(track.trackNum, track.title) : playerCopy.trackNotOut(track.trackNum, track.title);
  if (current && playing) return playerCopy.pauseTrack(track.trackNum, track.title);
  return playerCopy.playTrack(track.trackNum, track.title);
}

/** The trailing slot: the time, "no preview" for a Track of a Release that is out, nothing for a Track not out yet. */
function trailing(track: Track, live: boolean): string {
  if (!live) return track.out ? playerCopy.noPreview : '';
  return track.duration === null ? '' : clock(track.duration);
}

function TrackRow({ release, track, index, current, playing, pressable, first, side }: RowProps) {
  const { c, type } = useTokens();
  const { playAt } = usePlayerActions();
  const [down, setDown] = useState(false);
  const live = current || isStreamable(track);
  const filled = !ios && current;
  const title = !live ? c.faint : current && ios ? c.accentText : c.ink;
  const quiet = filled ? c.ink : live ? c.sub : c.faint;
  const time = trailing(track, live);
  const label = rowLabel(track, live, current, playing);
  const face = { flex: 1, minWidth: 0, height: ROW, flexDirection: 'row' as const, alignItems: 'center' as const, gap: ROW_GAP, paddingLeft: ios ? side : PANEL.text };
  const contents = (
    <>
      <View style={{ width: NUMBER, alignItems: ios ? 'center' : 'flex-start', justifyContent: 'center' }}>
        {current ? (
          <LiveMark playing={playing} colour={c.accent} />
        ) : (
          <Type scale="fixed" style={{ fontSize: ios ? 15 : 14, color: quiet, fontVariant: tabular }}>{track.trackNum}</Type>
        )}
      </View>
      <Type scale="row" numberOfLines={1} style={{ flex: 1, fontSize: type.rowTitle, lineHeight: type.rowTitleLine, fontWeight: filled ? '500' : undefined, color: title }}>
        {track.title}
      </Type>
      <Type scale="fixed" numberOfLines={1} style={{ fontSize: ios ? 13 : 14, color: quiet, fontVariant: tabular }}>
        {time}
        {live && track.capped ? <Type scale="fixed" style={{ color: filled ? c.ink : c.faint }}>{sep + playerCopy.preview}</Type> : null}
      </Type>
    </>
  );
  return (
    <View
      style={{
        height: ROW,
        flexDirection: 'row',
        alignItems: 'center',
        ...(ios ? { marginHorizontal: -side, paddingRight: side - 12, backgroundColor: down ? PRESS_FLASH : undefined } : { marginHorizontal: PANEL.inset, borderRadius: 16, overflow: 'hidden', backgroundColor: filled ? c.tint : undefined }),
      }}
    >
      {ios && !first ? (
        <View style={{ position: 'absolute', top: 0, right: 0, left: side + NUMBER + ROW_GAP, height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />
      ) : null}
      {live ? (
        <Pressable
          onPress={() => playAt(index)}
          onPressIn={() => setDown(true)}
          onPressOut={() => setDown(false)}
          disabled={!pressable}
          unstable_pressDelay={SCROLL_PRESS_DELAY_MS}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={track.capped ? playerCopy.previewTail : undefined}
          accessibilityState={{ selected: current, disabled: !pressable }}
          android_ripple={ripple(c.track)}
          style={face}
        >
          {contents}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={label} style={face}>
          {contents}
        </View>
      )}
      {live && track.trackId !== null ? (
        <Heart item={trackHeart(release, { trackId: track.trackId, title: track.title })} surface="tracklist" />
      ) : (
        <View style={{ width: ios ? 44 : 48 }} />
      )}
    </View>
  );
}

export function Tracklist({ release, side, top }: { release: PlayableRelease; side: number; top: number }) {
  const { c } = useTokens();
  const { tracks, index, starting, status, playing } = usePlayer();
  if (tracks.length === 0) return null;
  const pressable = status === 'ready' || status === 'loading';
  const marked = index ?? starting;
  return (
    <View style={ios ? { marginTop: top } : { marginTop: top, marginHorizontal: PANEL.margin - side, paddingBottom: PANEL.inset, borderRadius: 20, backgroundColor: c.raised }}>
      <Type
        scale="head"
        accessibilityRole="header"
        style={{ fontSize: ios ? 17 : 16, lineHeight: TRACKS_HEAD_LINE, fontWeight: ios ? '600' : '500', color: c.ink, paddingTop: HEAD_TOP, paddingBottom: HEAD_BOTTOM, paddingHorizontal: ios ? 0 : PANEL.inset + PANEL.text }}
      >
        {playerCopy.tracks}
      </Type>
      {tracks.map((track, i) => (
        <TrackRow
          key={track.trackId ?? `n${track.trackNum}`}
          release={release}
          track={track}
          index={i}
          current={i === marked}
          playing={playing && i === index}
          pressable={pressable}
          first={i === 0}
          side={side}
        />
      ))}
    </View>
  );
}
