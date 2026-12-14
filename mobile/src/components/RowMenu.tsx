/**
 * The long press on anything that draws a Release (Later, and the v2 client canvas, sections 6 and 7): Play, or Pause on the Release playing, Add to or
 * Remove from your Bandcamp wishlist, Open on Bandcamp, Share and Copy artist and title. On iOS it is the action sheet;
 * on Android a Material dropdown menu anchored to the row, mounted only while open. The wishlist item runs the heart's
 * own press (ADR-0016), is named for the press the heart's drawn state would take, a travelling press included, and is
 * greyed while membership is not asked yet. Only an https address from the wire is opened or shared, and an open is
 * counted as a hand-off. The copy item puts "Artist - Title" on the clipboard, the artist as the row names it. The same
 * items, with Bought by where the row draws who bought it, are the screen reader's actions on the row and on its art
 * (rowActions.ts, VIS-9 and FLOW-13): the render prop's second argument, and `useSpokenActions` under it.
 */
import { Box, DropdownMenu, DropdownMenuItem, Host as ComposeHost, Text as ComposeText } from '@expo/ui/jetpack-compose';
import { fillMaxSize } from '@expo/ui/jetpack-compose/modifiers';
import * as Clipboard from 'expo-clipboard';
import { openURL } from 'expo-linking';
import { createContext, useContext, useState, type ReactElement, type ReactNode } from 'react';
import { ActionSheetIOS, Platform, Pressable, Share, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { copy } from '@/copy';
import type { FanRef } from '@/domain/views';
import { announce } from '@/lib/a11y';
import { webUrl } from '@/lib/format';
import { turnedOnHaptic } from '@/lib/haptics';
import { BodyPress, usePressMotion } from '@/player/motion';
import { useAppState } from '@/state/appState';
import { releaseLink } from '@/state/releaseLink';
import { useSharing } from '@/tally/Sharing';
import { ripple, SCROLL_PRESS_DELAY_MS, useTokens } from '@/theme/tokens';
import type { WishlistTarget } from '@/wishlist/exchange';
import { useMembership, useWishlistPress } from '@/wishlist/state';

import { openBoughtBy } from './AvatarStack';
import { artistOf, isCurrent, usePlay, type RowRelease } from './playable';
import { usePlayerActions, usePlayerRelease } from './player/playerState';
import { playAction, spokenActions, type RowAction, type SpokenActions } from './rowActions';

const ios = Platform.OS === 'ios';
/** The row takes this for its `onLongPress`: it opens the menu. */
export type OpenMenu = () => void;

/** The menu's items, its play item saying Pause when `pause`; `paused` reads that as the menu opens. */
function useRowActions(release: RowRelease, from: string | null | undefined): { items: (pause: boolean) => readonly RowAction[]; paused: () => boolean } {
  const play = usePlay();
  const { isPlaying } = usePlayerActions();
  // The transport's Release changes only when another one plays, as PlayArt's useInTransport reads it.
  const live = isCurrent(usePlayerRelease(), release);
  const { track } = useSharing();
  const membership = useMembership(release.itemType, release.itemId);
  const press = useWishlistPress('row_menu');
  const on = membership.known && membership.on;
  const app = useAppState();
  const url = webUrl(release.itemUrl);
  const link = (held: string) => releaseLink(app, held, { itemType: release.itemType, itemId: Number(release.itemId) });
  const key = { itemType: release.itemType, itemId: release.itemId };
  const target: WishlistTarget = { ...key, release: key };
  const items = (pause: boolean): readonly RowAction[] => [
    playAction(pause, () => play(release, pause ? null : from)),
    {
      key: 'wishlist',
      label: on ? copy.rowMenu.remove : copy.rowMenu.add,
      enabled: membership.known,
      run: () => void press(target, on ? 'remove' : 'add'),
    },
    {
      key: 'open',
      label: copy.rowMenu.open,
     
      enabled: url !== null,
      run: () => {
        if (url === null) return;
        track({ name: 'release_opened_on_bandcamp', props: { surface: 'row_menu', was_playing: isPlaying() } });
        link(url).then(openURL).catch(() => undefined);
      },
    },
    {
      key: 'share',
      label: copy.rowMenu.share,
     
      enabled: url !== null,
      run: () => {
        if (url !== null) link(url).then((own) => Share.share(ios ? { url: own } : { message: own, title: release.title })).catch(() => undefined);
      },
    },
    {
      key: 'copy',
      label: copy.rowMenu.copy,
      enabled: true,
      run: () => {
        turnedOnHaptic();
        Clipboard.setStringAsync(copy.rowMenu.copyText(artistOf(release), release.title)).then(
          () => announce(copy.rowMenu.copied),
          () => undefined,
        );
      },
    },
  ];
  return { items, paused: () => live && isPlaying() };
}

function showSheet(title: string, actions: readonly RowAction[]) {
  const live = actions.filter((a) => a.enabled);
  ActionSheetIOS.showActionSheetWithOptions(
    { title, options: [...live.map((a) => a.label), copy.rowMenu.cancel], cancelButtonIndex: live.length },
    (index) => live[index]?.run(),
  );
}

function AnchoredMenu({ items, paused, children }: { items: (pause: boolean) => readonly RowAction[]; paused: () => boolean; children: (open: OpenMenu) => ReactElement }) {
  const { c, dark } = useTokens();
  // Null while closed, else whether the Release was playing when the menu opened.
  const [open, setOpen] = useState<boolean | null>(null);
  const actions = open === null ? [] : items(open);
  return (
    <View>
      {children(() => setOpen(paused()))}
      {open !== null ? (
        <ComposeHost pointerEvents="none" style={StyleSheet.absoluteFill} colorScheme={dark ? 'dark' : 'light'} seedColor={c.accent}>
          <DropdownMenu expanded onDismissRequest={() => setOpen(null)} color={c.surface}>
            <DropdownMenu.Trigger>
              <Box modifiers={[fillMaxSize()]} />
            </DropdownMenu.Trigger>
            <DropdownMenu.Items>
              {actions.map((a) => (
                <DropdownMenuItem
                  key={a.key}
                  enabled={a.enabled}
                  elementColors={{ textColor: c.ink, disabledTextColor: c.faint }}
                  onClick={() => {
                    setOpen(null);
                    a.run();
                  }}
                >
                  <DropdownMenuItem.Text>
                    <ComposeText color={a.enabled ? c.ink : c.faint} style={{ fontSize: 16 }}>{a.label}</ComposeText>
                  </DropdownMenuItem.Text>
                </DropdownMenuItem>
              ))}
            </DropdownMenu.Items>
          </DropdownMenu>
        </ComposeHost>
      ) : null}
    </View>
  );
}

/**
 * The surface of a row that holds buttons of its own (a card, a quote), taking the press and the long press between
 * them and leaving the screen reader its buttons, which pass `open` to their `onLongPress`. A press lights it on iOS and
 * ripples on Android as a row's body does (ReleaseRow), and on both moves the art inside it through BodyPress (DESIGN-UI
 * section 11); a press its own buttons take does neither.
 */
export function RowSurface({ open, onPress, radius, style, children }: { open: OpenMenu; onPress?: () => void; radius?: number; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const { c } = useTokens();
  const { progress, onPressIn, onPressOut } = usePressMotion();
  const lit = useAnimatedStyle(() => ({ opacity: Math.max(0, progress.get()) }));
  const pressed = onPress !== undefined;
  const lights = ios && pressed;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={open}
      onPressIn={pressed ? onPressIn : undefined}
      onPressOut={pressed ? onPressOut : undefined}
      unstable_pressDelay={SCROLL_PRESS_DELAY_MS}
      android_ripple={pressed ? ripple(c.track) : undefined}
      accessible={false}
      style={style}
    >
      {lights ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: c.track }, lit]} /> : null}
      <BodyPress.Provider value={progress}>{children}</BodyPress.Provider>
    </Pressable>
  );
}

const SpokenContext = createContext<SpokenActions | undefined>(undefined);

/** The screen reader's actions of the RowMenu around it, for a control it does not draw itself (PlayArt). */
export function useSpokenActions(): SpokenActions | undefined {
  return useContext(SpokenContext);
}

type RowMenuProps = {
  release: RowRelease;
  /** The Fans the row's faces name, which a screen reader reaches as the Bought by action. */
  boughtBy?: readonly FanRef[];
  /** The Track the row starts at, a Drop's newest. */
  from?: string | null | undefined;
  /** Draws the row, handing `open` to its own Pressable's `onLongPress` and `spoken` to its screen reader element. */
  children: (open: OpenMenu, spoken: SpokenActions) => ReactElement;
};

export function RowMenu({ release, boughtBy, from, children }: RowMenuProps) {
  const { items, paused } = useRowActions(release, from);
  // The screen reader leaves the play item to the control's activation, so its label does not matter there.
  const spoken = spokenActions(items(false), boughtBy ?? [], openBoughtBy);
  const menu = ios
    ? children(() => showSheet(release.title, items(paused())), spoken)
    : <AnchoredMenu items={items} paused={paused}>{(open) => children(open, spoken)}</AnchoredMenu>;
  return <SpokenContext.Provider value={spoken}>{menu}</SpokenContext.Provider>;
}
