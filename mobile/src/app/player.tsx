/**
 * The player sheet (DESIGN-UI section 10, ADR-0015), one scroll: artwork with the Release's heart, the Track title
 * linking out, the label and release day, the seek line, the transport, then the tracklist with a heart per Track. The
 * art gives up width only so the tracklist's first row shows (artSide). On iOS a page sheet whose pull-down dismisses
 * from the art and the top of the scroll, a hairline under its head once scrolled; on Android a full-height bottom
 * sheet with Compose's slider. Every block above the tracklist keeps one height for a given text size so nothing moves
 * when a Track changes, and the seek block one height at every size (VIS-1).
 */
import { fillMaxWidth } from '@expo/ui/jetpack-compose/modifiers';
import { Host as ComposeHost, Slider as ComposeSlider } from '@expo/ui/jetpack-compose';
import Slider from '@react-native-community/slider';
import { openURL } from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Artwork } from '@/components/Artwork';
import { Glyph, type GlyphName } from '@/components/Glyph';
import { Heart } from '@/components/Heart';
import { Notice } from '@/components/Notice';
import { trackLine, usePlayControl } from '@/components/player/MiniPlayer';
import { clock, usePlayer, usePlayerActions, usePlayerClock, usePlayerRelease } from '@/components/player/playerState';
import { ROW, Tracklist, TRACKS_HEAD_LINE, TRACKS_HEAD_PAD } from '@/components/player/Tracklist';
import { Type } from '@/components/Type';
import { SELF_RELEASED, sep, sheetSubtitle, spokenFacts } from '@/copy';
import { sampleRig } from '@/dev/rig';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { formatDatePart } from '@/lib/dates';
import { releaseDay } from '@/domain/newReleases';
import { NoticePlayer } from '@/notifications/NoticePlayer';
import { pageCopy } from '@/page/copy';
import { publisher } from '@/page/page';
import { artSide, type AboveFirstRow } from '@/player/artSide';
import { playerCopy } from '@/player/copy';
import { playerNote, shownTrack, storeItemType, type PlayableRelease } from '@/player/transport';
import { useAppState, useLiveQuery } from '@/state/appState';
import { releaseLink } from '@/state/releaseLink';
import { useSharing } from '@/tally/Sharing';
import { pressedOpacity, ripple, SHEET_TOP, useTokens } from '@/theme/tokens';
import { WishlistReminder } from '@/wishlist/Reminder';
import { releaseHeart } from '@/wishlist/target';

const ios = Platform.OS === 'ios';

const useSampleStart = sampleRig?.useSampleStart ?? ((_on: boolean) => undefined);

const SIDE = 24;
const HEAD = ios ? 44 : 48;
const TOP = ios ? 4 : 0;
const TITLE = ios ? 25 : 28;
const SUBTITLE = 21;
const FACTS_GAP = ios ? 4 : 8;
const FACTS = 18;
/** Android's Bandcamp chip, whose fixed height is its facts line's. */
const CHIP = 32;
const SEEK = 62;
/** The space over each block below the art; the iOS seek block draws 50 of its 62, its slider's box reaching 10 under the times, so it reaches 4 into either side. */
const SPACE = ios ? { titles: 22, seek: -4, transport: -4, tracks: 0 } : { titles: 16, seek: 12, transport: 12, tracks: 24 };
const SLIDER_UNDER = 10;
const MAIN = 72;
const HEART = ios ? 44 : 48;
/** The art heart's disc and its distance from the art's right and bottom edges. */
const ART_HEART_DISC = ios ? 36 : 40;
const ART_HEART_INSET = 12;
const ART_RADIUS = ios ? 14 : 16;
/** The notice line's distance above the safe area, the dock's on Android; on iOS the line fills the safe area. */
const NOTICE_GAP = ios ? 0 : 8;
/** How far below the status bar iOS hangs a page sheet's top edge on an iPhone in portrait. */
const PAGE_SHEET_DROP = 10;
/**
 * The sheet from its top edge to the foot of the first Track row, less the art (artSide): the fixed blocks sum to
 * 264pt on iOS and 338dp on Android, and with Type's lines, 350pt and 411dp at the default text size. Android leaves the
 * first row's bottom padding out.
 */
const ABOVE_FIRST_ROW: AboveFirstRow = {
  fixed: HEAD + TOP + SPACE.titles + SPACE.seek + SPACE.transport + SPACE.tracks + FACTS_GAP + SEEK + MAIN + TRACKS_HEAD_PAD + ROW + (ios ? 0 : CHIP - 16),
  rowLines: TITLE + SUBTITLE + (ios ? FACTS : 0),
  headLines: TRACKS_HEAD_LINE,
};

/** Where the sheet's two ways to the Release page sit: the title and its link on the facts line. */
type OpenSurface = 'sheet_title' | 'sheet_buy';

/** Opens the Release on Bandcamp and counts the hand-off. */
function useOpen(): (release: PlayableRelease, surface: OpenSurface) => void {
  const app = useAppState();
  const { track } = useSharing();
  const { isPlaying } = usePlayerActions();
  return (release, surface) => {
    track({ name: 'release_opened_on_bandcamp', props: { surface, was_playing: isPlaying() } });
    releaseLink(app, release.url, { itemType: storeItemType(release.itemType), itemId: Number(release.itemId) }).then(openURL).catch(() => undefined);
  };
}

/** The label, "self-released" when the row knew there was none, and the release day, each only when the row held it. */
function factsLine(release: PlayableRelease): string {
  const parts: string[] = [];
  if (release.label !== undefined) parts.push(release.label ?? SELF_RELEASED);
  const day = release.releaseDate ? releaseDay(release.releaseDate) : null;
  if (day !== null && !Number.isNaN(day.getTime())) parts.push(formatDatePart(day, { year: true }));
  return parts.join(sep);
}

function HeadLine() {
  const { c } = useTokens();
  return <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
}

function PageLink({ release }: { release: PlayableRelease }) {
  const { c } = useTokens();
  const itemType = storeItemType(release.itemType);
  const bandId = useLiveQuery((db) => publisher(db, { itemType, itemId: release.itemId }));
  if (!bandId) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={pageCopy.view}
      onPress={() => router.dismissTo({ pathname: '/page', params: { bandId } })}
      android_ripple={ripple(c.track)}
      style={({ pressed }) => ({ height: HEAD, flexShrink: 1, flexDirection: 'row', gap: 4, alignItems: 'center', opacity: pressedOpacity(pressed) })}
    >
      <Type scale="head" numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, fontWeight: '500', color: c.accentText }}>{pageCopy.view}</Type>
      <Glyph name="chevron" size={ios ? 12 : 18} colour={c.accentText} />
    </Pressable>
  );
}

function Head({ lifted = false }: { lifted?: boolean }) {
  const { c } = useTokens();
  const release = usePlayerRelease();
  return (
    <View style={{ height: HEAD, justifyContent: 'center' }}>
      {ios ? <View style={{ position: 'absolute', top: 6, alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: c.faint, opacity: 0.4 }} /> : null}
      <Pressable
        onPress={() => router.back()}
        hitSlop={ios ? 8 : undefined}
        accessibilityRole="button"
        accessibilityLabel={playerCopy.close}
        style={({ pressed }) => ({ width: ios ? 44 : 64, height: HEAD, marginLeft: ios ? SIDE - 13 : 0, alignSelf: ios ? 'flex-start' : 'center', alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}
      >
        {ios ? <Glyph name="close" size={22} colour={c.sub} /> : <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: c.faint }} />}
      </Pressable>
      {release ? (
        <View style={{ position: 'absolute', right: SIDE, maxWidth: ios ? '65%' : '40%', flexDirection: 'row', alignItems: 'center' }}>
          <WishlistReminder release={release} />
          <PageLink key={`${release.itemType}:${release.itemId}`} release={release} />
        </View>
      ) : null}
      {lifted ? <HeadLine /> : null}
    </View>
  );
}

function Times({ at, total }: { at: number; total: number }) {
  const { c } = useTokens();
  const style = { fontSize: 12, lineHeight: 16, color: c.sub, fontVariant: ['tabular-nums' as const] };
  return (
    <View pointerEvents="none" style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Type scale="fixed" style={style}>{clock(at)}</Type>
      <Type scale="fixed" style={style}>{clock(total)}</Type>
    </View>
  );
}

const SEEK_STEP_S = 5;

type SpokenSeekProps = { value: number; max: number; live: boolean; label: string; onStep: (v: number) => void; style?: ViewStyle; children: ReactNode };

/**
 * What a screen reader meets for the seek line, stepping five seconds: neither platform's slider gives it a name and a
 * position it can move. VoiceOver steps it without the named actions, which its rotor would list.
 */
function SpokenSeek({ value, max, live, label, onStep, style, children }: SpokenSeekProps) {
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !live }}
      accessibilityValue={{ min: 0, max: Math.round(max), now: Math.round(value), text: clock(value) }}
      accessibilityActions={ios ? undefined : [{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (!live) return;
        const step = e.nativeEvent.actionName === 'increment' ? SEEK_STEP_S : -SEEK_STEP_S;
        onStep(Math.min(max, Math.max(0, value + step)));
      }}
      style={style}
    >
      <View importantForAccessibility="no-hide-descendants">{children}</View>
    </View>
  );
}

type SeekProps = { value: number; max: number; live: boolean; onDrag: (v: number) => void; onDone: () => void };

/** Android's seek line: Compose's Material 3 slider, which draws Expressive's tall handle with the gap on each side. */
function MaterialSeek({ value, max, live, onDrag, onDone }: SeekProps) {
  const { c, dark } = useTokens();
  return (
    <ComposeHost colorScheme={dark ? 'dark' : 'light'} seedColor={c.accent} style={{ height: 44 }}>
      <ComposeSlider
        value={value}
        min={0}
        max={max}
        enabled={live}
        onValueChange={onDrag}
        onValueChangeFinished={onDone}
        colors={{ thumbColor: c.accent, activeTrackColor: c.accent, inactiveTrackColor: c.tint }}
        modifiers={[fillMaxWidth()]}
      />
    </ComposeHost>
  );
}

/** While a play reads its page the line stands, undraggable, at where the starting Track begins (DESIGN-UI section 10). */
function SeekLine() {
  const { c } = useTokens();
  const player = usePlayer();
  const { status, seek } = player;
  const track = shownTrack(player);
  const { position, duration } = usePlayerClock();
  const [drag, setDrag] = useState<number | null>(null);
  const dragged = useRef<number | null>(null);
  /** The value the native slider is fed while a drag is on: held still, so the thumb follows the finger and nothing else. */
  const [anchor, setAnchor] = useState(0);
  const live = status === 'ready' && track !== null;
  const drawn = track !== null && (live || status === 'loading');
  const shown = drag ?? Math.min(position, duration || position);
  const fed = drag === null ? shown : anchor;
  const spoken = { value: drawn ? shown : 0, max: Math.max(duration, 1), live, label: track === null ? playerCopy.seekIdle : playerCopy.seek(track.title), onStep: seek };
  if (!ios) {
    return (
      <View style={{ height: SEEK, justifyContent: 'center', gap: 2 }}>
        <SpokenSeek {...spoken}>
          <MaterialSeek
            value={spoken.value}
            max={spoken.max}
            live={live}
            onDrag={(v) => {
              dragged.current = v;
              setDrag(v);
            }}
            onDone={() => {
              if (dragged.current !== null) seek(dragged.current);
              dragged.current = null;
              setDrag(null);
            }}
          />
        </SpokenSeek>
        <Times at={drawn ? shown : 0} total={drawn ? duration : 0} />
      </View>
    );
  }
  return (
    <View style={{ height: SEEK, justifyContent: 'center' }}>
      <SpokenSeek {...spoken} style={{ marginBottom: -SLIDER_UNDER }}>
        <Slider
          value={drawn ? fed : 0}
          minimumValue={0}
          maximumValue={Math.max(duration, 1)}
          disabled={!live}
          onSlidingStart={(v) => {
            setAnchor(v);
            setDrag(v);
          }}
          onValueChange={(v) => setDrag((d) => (d === null ? d : v))}
          onSlidingComplete={(v) => {
            seek(v);
            setDrag(null);
          }}
          minimumTrackTintColor={c.ink}
          maximumTrackTintColor={c.border}
          style={{ height: 44 }}
        />
      </SpokenSeek>
      <Times at={drawn ? shown : 0} total={drawn ? duration : 0} />
    </View>
  );
}

/** The note's line: two of them at the row cap, 2 x 18 x 1.6 = 58, fit the seek block it stands in for (review VIS-1). */
const NOTE_LINE = 18;

/** The note is spoken where it first appears, the mini player or here, by NoticeProvider (VIS-2). */
function Note({ text }: { text: string }) {
  const { c } = useTokens();
  return (
    <View style={{ height: SEEK, justifyContent: 'center' }}>
      <Type numberOfLines={2} style={{ fontSize: 15, lineHeight: NOTE_LINE, color: c.sub, textAlign: 'center' }}>{text}</Type>
    </View>
  );
}

function Skip({ name, label, onPress, enabled }: { name: GlyphName; label: string; onPress: () => void; enabled: boolean }) {
  const { c } = useTokens();
  return (
    <Pressable
      onPress={onPress}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      android_ripple={ripple(c.track, 28)}
      style={({ pressed }) => ({ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed, enabled ? 1 : 0.3) })}
    >
      <Glyph name={name} size={40} colour={c.ink} />
    </Pressable>
  );
}

function Transport() {
  const { c } = useTokens();
  const { next, previous, canNext, canPrevious } = usePlayer();
  const control = usePlayControl();
  return (
    <View style={{ height: MAIN, marginTop: SPACE.transport, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: ios ? 36 : 24 }}>
      <Skip name="previous" label={playerCopy.previous} onPress={previous} enabled={canPrevious} />
      <Pressable
        onPress={control.onPress}
        disabled={!control.enabled}
        accessibilityRole="button"
        accessibilityLabel={control.label}
        accessibilityState={{ disabled: !control.enabled }}
        android_ripple={ripple(c.onAccent)}
        style={({ pressed }) => ({ width: MAIN, height: MAIN, borderRadius: ios ? 28 : MAIN / 2, overflow: ios ? undefined : 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: ios ? undefined : c.accent, opacity: pressedOpacity(pressed, control.dim ? 0.4 : 1) })}
      >
        <Glyph name={control.pause ? 'pause' : 'play'} size={ios ? 44 : 40} colour={ios ? c.ink : c.onAccent} />
      </Pressable>
      <Skip name="next" label={playerCopy.next} onPress={next} enabled={canNext} />
    </View>
  );
}

/**
 * The Release's heart on the art's bottom-right corner, its disc ART_HEART_INSET from both edges: the album, or the lone
 * Track a one-Track Release is, never the Track playing in an album, which its tracklist row's heart is for (the author's request of 2026-10-15). It does not wait for the tracklist, the Release being known.
 */
function ReleaseHeart({ release }: { release: PlayableRelease }) {
  const inset = ART_HEART_INSET - (HEART - ART_HEART_DISC) / 2;
  return (
    <View style={{ position: 'absolute', right: inset, bottom: inset }}>
      <Heart item={releaseHeart(release)} box={HEART} icon={ios ? 22 : 24} onArt={ART_HEART_DISC} surface="sheet" />
    </View>
  );
}

/** iOS's "Bandcamp ↗" never shrinks, so a long label truncates before it, and its target reaches 44pt over the space above and below its 18pt line, drawn over the slider's box. */
function Titles({ release }: { release: PlayableRelease }) {
  const { c } = useTokens();
  const player = usePlayer();
  const open = useOpen();
  const title = trackLine(player, release);
  const track = shownTrack(player);
  const label = playerCopy.openOnBandcamp(track?.title ?? release.title);
  const subtitle = sheetSubtitle(release.artist, release.title, track?.title ?? null);
  const facts = factsLine(release);
  return (
    <View style={{ marginTop: SPACE.titles, zIndex: 1 }}>
      <Pressable onPress={() => open(release, 'sheet_title')} accessibilityRole="link" accessibilityLabel={spokenFacts([label, subtitle])} android_ripple={ripple(c.track)} style={({ pressed }) => ({ opacity: pressedOpacity(pressed) })}>
        <Type numberOfLines={1} style={{ minHeight: TITLE, fontSize: ios ? 20 : 22, lineHeight: TITLE, fontWeight: ios ? '700' : '500', color: c.ink }}>{title}</Type>
        <Type numberOfLines={1} style={{ minHeight: SUBTITLE, fontSize: 16, lineHeight: SUBTITLE, color: c.sub }}>{subtitle}</Type>
      </Pressable>
      {ios ? (
        <View style={{ minHeight: FACTS, marginTop: FACTS_GAP, flexDirection: 'row', alignItems: 'center' }}>
          {facts === '' ? null : (
            <Type numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: FACTS, color: c.faint }}>{facts + sep}</Type>
          )}
          <Pressable
            onPress={() => open(release, 'sheet_buy')}
            hitSlop={{ top: 13, bottom: 13, left: 8, right: 12 }}
            accessibilityRole="link"
            accessibilityLabel={label}
            style={({ pressed }) => ({ opacity: pressedOpacity(pressed) })}
          >
            <Type numberOfLines={1} style={{ fontSize: 13, lineHeight: FACTS, color: c.accentText }}>{playerCopy.bandcampLink}</Type>
          </Pressable>
        </View>
      ) : (
        <View style={{ height: CHIP, marginTop: FACTS_GAP, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Type numberOfLines={1} style={{ flex: 1, fontSize: 13, lineHeight: FACTS, color: c.faint }}>{facts}</Type>
          <Pressable
            onPress={() => open(release, 'sheet_buy')}
            hitSlop={8}
            accessibilityRole="link"
            accessibilityLabel={label}
            android_ripple={ripple(c.track)}
            style={{ height: CHIP, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 14, paddingRight: 10, borderRadius: CHIP / 2, overflow: 'hidden', backgroundColor: c.tint }}
          >
            <Type scale="head" numberOfLines={1} style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: c.ink }}>{playerCopy.bandcampChip}</Type>
            <Glyph name="external" size={16} colour={c.ink} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

export default function Player() {
  return <NoticePlayer><PlayerSheet /></NoticePlayer>;
}

function PlayerSheet() {
  const { c } = useTokens();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const current = usePlayerRelease();
  const player = usePlayer();
  const { sample } = useLocalSearchParams<{ sample?: string }>();
  const [lifted, setLifted] = useState(false);
  const liftedNow = useRef(false);
  const [noticeHeight, setNoticeHeight] = useState(0);
  const starting = SAMPLE_MODE && sample !== undefined;
  useSampleStart(starting);
  // A deep link or a stale history entry with nothing playing closes the sheet, so it never stands empty.
  useEffect(() => {
    if (!current && !starting && router.canGoBack()) router.back();
  }, [current, starting]);
  if (!current) {
    return (
      <View style={{ flex: ios ? 1 : undefined, backgroundColor: c.surface }}>
        <Head />
      </View>
    );
  }
  // The iOS page sheet hangs under the status bar; Android's bottom sheet is capped SHEET_TOP under it. Either reaches the
  // screen's foot, where the home indicator or the navigation bar covers the last insets.bottom of it.
  const sheet = height - insets.top - (ios ? PAGE_SHEET_DROP : SHEET_TOP);
  const art = artSide(width - SIDE * 2, sheet - insets.bottom, fontScale, ABOVE_FIRST_ROW);
  const note = playerNote(player);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const up = e.nativeEvent.contentOffset.y > 0;
    if (up === liftedNow.current) return;
    liftedNow.current = up;
    setLifted(up);
  };
  return (
    <View onAccessibilityEscape={() => router.back()} style={ios ? { flex: 1, backgroundColor: c.surface } : { height: sheet, backgroundColor: c.surface }}>
      <Head lifted={lifted} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: SIDE, paddingTop: TOP, paddingBottom: Math.max(noticeHeight, insets.bottom) - (ios ? insets.bottom : 0) + 32 }}
      >
        <View style={{ alignSelf: 'center', width: art, height: art, borderRadius: ART_RADIUS, backgroundColor: c.surface, boxShadow: ios ? '0 8px 20px rgba(0,0,0,0.16)' : undefined }}>
          <Artwork hue={current.hue} url={current.artUrl} size={art} radius={ART_RADIUS} />
          {ios ? null : <View style={{ ...StyleSheet.absoluteFill, borderRadius: ART_RADIUS, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, pointerEvents: 'none' }} />}
          <ReleaseHeart release={current} />
        </View>
        <Titles release={current} />
        <View style={{ marginTop: SPACE.seek }}>
          {note === null ? <SeekLine key={shownTrack(player)?.trackId ?? 'none'} /> : <Note text={note} />}
        </View>
        <Transport />
        <Tracklist release={current} side={SIDE} top={SPACE.tracks} />
      </ScrollView>
      <View onLayout={(e) => setNoticeHeight(e.nativeEvent.layout.height)} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, pointerEvents: 'box-none' }}>
        <Notice foot={insets.bottom + NOTICE_GAP} />
      </View>
    </View>
  );
}
