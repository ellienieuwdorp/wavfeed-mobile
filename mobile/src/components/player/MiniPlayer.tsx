/**
 * The mini player (DESIGN-UI section 10): artwork, "N. Track title" over the artist, and play or pause. On iOS 26 it
 * is the tab bar's bottom accessory, before that a GlassView capsule, and on Android a bar at elevation 3 that grows.
 * Every slot keeps its size from the first frame, so a play only swaps glyphs and text. VoiceOver reaches nothing
 * inside an element, so the art and titles are an open button beside play; TalkBack reaches into the bar (VIS-M1).
 * Before anything plays the accessory stands as "Nothing playing", one element that opens nothing (VIS-M4).
 */
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Artwork } from '@/components/Artwork';
import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { playerCopy } from '@/player/copy';
import { playerNote, playPress, shownTrack, type PlayableRelease } from '@/player/transport';
import { SCALE_CAP } from '@/theme/textSize';
import { FAB_ELEVATION, ON_GLASS, pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { usePlayer, usePlayerRelease, type Player } from './playerState';

const ios = Platform.OS === 'ios';

const CAPSULE = 56;
const BAR = { minHeight: 64, borderRadius: 20 } as const;
/** The art's inset from the Android bar's edge, less the border it sits inside. */
const INSET = 8 - StyleSheet.hairlineWidth;

// iOS 26's 48pt accessory holds the two lines, 20 + 17pt, at 1.2 times (DESIGN-UI section 7). One line, and Android's
// bar, grow to the row cap.
const TWO_LINE_CAP = ios ? 1.2 : SCALE_CAP.row;

export function playerInAccessory(): boolean {
  return ios && isLiquidGlassAvailable();
}

export function trackLine(player: Pick<Player, 'track' | 'tracks' | 'starting'>, release: PlayableRelease): string {
  const track = shownTrack(player);
  return track === null ? release.title : playerCopy.trackTitle(track.trackNum, track.title);
}

/** A loading play already shows pause, so the glyph flips once when the press lands and not again when audio starts. */
export function showsPause(player: Pick<Player, 'playing' | 'status'>): boolean {
  return player.playing || player.status === 'loading';
}

export type PlayControl = { enabled: boolean; pause: boolean; dim: boolean; label: string; onPress: () => void };

/**
 * The play control of the mini player and the sheet (VIS-5): after an error a press asks again at the Track that failed
 * or was marked, down the load path as the art's press goes; only a Release with no preview is drawn dimmed.
 */
export function usePlayControl(): PlayControl {
  const player = usePlayer();
  const press = playPress(player.status);
  const pause = showsPause(player);
  return {
    enabled: press !== null,
    pause,
    dim: player.status === 'unplayable',
    label: press === 'retry' ? playerCopy.retry : pause ? playerCopy.pause : playerCopy.play,
    onPress: () => {
      if (press === 'toggle') player.toggle();
      else if (press === 'retry' && player.release !== null) player.play(player.release, shownTrack(player)?.trackId ?? null);
    },
  };
}

/** Android's transparent border clips the ripple, which `overflow` cuts at the padding box, to the 40dp disc inside it. */
const DISC_BORDER = { overflow: 'hidden', borderWidth: 4, borderColor: 'transparent' } as const;

function PlayPause({ glyph }: { glyph: number }) {
  const { c } = useTokens();
  const control = usePlayControl();
  const box = ios ? 44 : 48;
  const icon = <Glyph name={control.pause ? 'pause' : 'play'} size={glyph} colour={ON_GLASS?.ink ?? c.onAccent} />;
  return (
    <Pressable
      onPress={control.onPress}
      disabled={!control.enabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={control.label}
      accessibilityState={{ disabled: !control.enabled }}
      android_ripple={ripple(`${c.onAccent}33`)}
      style={({ pressed }) => ({ width: box, height: box, borderRadius: box / 2, ...(ios ? null : DISC_BORDER), alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed, control.dim ? 0.4 : 1) })}
    >
      {ios ? icon : <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }}>{icon}</View>}
    </Pressable>
  );
}

/** On iOS every mini player sits on glass, so its words and its play glyph take the system's label colours. */
function Titles({ release, note, single = false }: { release: PlayableRelease; note: string | null; single?: boolean }) {
  const { c } = useTokens();
  const player = usePlayer();
  const sub = { fontSize: 13, lineHeight: ios ? 17 : 18, color: ON_GLASS?.sub ?? c.sub };
  const cap = single ? SCALE_CAP.row : TWO_LINE_CAP;
  return (
    <View style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}>
      {single && note !== null ? (
        <Text numberOfLines={1} maxFontSizeMultiplier={cap} style={sub}>{note}</Text>
      ) : (
        <Text numberOfLines={1} maxFontSizeMultiplier={cap} style={{ fontSize: 15, lineHeight: 20, fontWeight: ios ? '600' : '500', color: ON_GLASS?.ink ?? c.ink }}>
          {trackLine(player, release)}
        </Text>
      )}
      {single ? null : (
        <Text numberOfLines={1} maxFontSizeMultiplier={cap} style={sub}>
          {note ?? release.artist}
        </Text>
      )}
    </View>
  );
}

function Contents({ release, inline = false }: { release: PlayableRelease; inline?: boolean }) {
  const { c } = useTokens();
  const note = playerNote(usePlayer());
  const art = ios ? (inline ? 26 : 34) : 48;
  const open = () => router.push('/player');
  const label = playerCopy.open(release.title, note);
  return (
    <Pressable
      onPress={open}
      accessible={!ios}
      accessibilityRole={ios ? undefined : 'button'}
      accessibilityLabel={ios ? undefined : label}
      android_ripple={ripple(c.track)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', ...(ios ? { flex: 1, gap: 10, paddingLeft: 10, paddingRight: 4 } : { flexGrow: 1, gap: 12, padding: INSET, borderRadius: BAR.borderRadius, overflow: 'hidden' }), opacity: pressedOpacity(pressed) })}
    >
      <View
        accessible={ios}
        accessibilityRole={ios ? 'button' : undefined}
        accessibilityLabel={ios ? label : undefined}
        onAccessibilityTap={ios ? open : undefined}
        style={{ flex: 1, minWidth: 0, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: ios ? 10 : 16 }}
      >
        <Artwork hue={release.hue} url={release.artUrl} size={art} radius={ios ? (inline ? 5 : 6) : 12} />
        <Titles release={release} note={note} single={inline} />
      </View>
      <PlayPause glyph={ios ? (inline ? 18 : 21) : 24} />
    </Pressable>
  );
}

/** Laid out as `Contents` lays out the accessory, so the restore or a first play swaps only what the slots hold. */
function NothingPlaying({ inline }: { inline: boolean }) {
  const { c } = useTokens();
  const art = inline ? 26 : 34;
  return (
    <View
      accessible
      accessibilityLabel={copy.player.nothingPlaying}
      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 10, paddingRight: 4 }}
    >
      <View style={{ width: art, height: art, borderRadius: inline ? 5 : 6, backgroundColor: c.track }} />
      <Type numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: inline ? 13 : 15, lineHeight: inline ? 17 : 20, color: ON_GLASS?.sub ?? c.sub }}>
        {copy.player.nothingPlaying}
      </Type>
      <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: 0.4 }}>
        <Glyph name="play" size={inline ? 18 : 21} colour={ON_GLASS?.ink ?? c.ink} />
      </View>
    </View>
  );
}

export function AccessoryPlayer() {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  const current = usePlayerRelease();
  const inline = placement === 'inline';
  return current ? <Contents release={current} inline={inline} /> : <NothingPlaying inline={inline} />;
}

export function MiniPlayer() {
  const { c, dark } = useTokens();
  const current = usePlayerRelease();
  if (!current) return null;
  if (ios) {
    const glass = isLiquidGlassAvailable();
    return (
      <GlassView glassEffectStyle="regular" isInteractive tintColor={`${c.raised}66`} style={[{ height: CAPSULE, borderRadius: CAPSULE / 2, marginHorizontal: 14 }, glass ? null : { backgroundColor: c.raised }]}>
        <Contents release={current} />
      </GlassView>
    );
  }
  return (
    <View style={{ ...BAR, marginHorizontal: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: dark ? c.border : c.surface, elevation: FAB_ELEVATION }}>
      <Contents release={current} />
    </View>
  );
}
