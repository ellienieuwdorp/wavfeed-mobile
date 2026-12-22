/**
 * The long press on anything that draws a Release (Later, and the v2 client canvas, sections 6 and 7): Play, or Pause on the Release playing, Add to or
 * Remove from your Bandcamp wishlist, Open on Bandcamp and Share. On iOS it is the action sheet; on Android a Material
 * dropdown menu anchored to the row, mounted only while open. The wishlist item runs the heart's own press (ADR-0016),
 * is named for the press the heart's drawn state would take, a travelling press included, and is greyed while
 * membership is not asked yet. Only an https address from the wire is opened or shared, and an open is counted as a
 * hand-off. The same items, and Bought by where the row draws who bought it, are the screen reader's actions on the row
 * and its art (rowActions.ts, VIS-9, FLOW-13). Other assistive input gets "More actions", which opens the menu.
 */
import { Box, DropdownMenu, DropdownMenuItem, Host as ComposeHost, Text as ComposeText } from '@expo/ui/jetpack-compose';
import { fillMaxSize } from '@expo/ui/jetpack-compose/modifiers';
import { openURL } from 'expo-linking';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Animated, ActionSheetIOS, Platform, Pressable, Share, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { copy } from '@/copy';
import type { FanRef } from '@/domain/views';
import { useScreenReader } from '@/lib/a11y';
import { webUrl } from '@/lib/format';
import { BodyPress, usePressMotion } from '@/player/motion';
import { useRowState } from '@/state/appState';
import { releaseLink } from '@/state/releaseLink';
import { useSharing } from '@/tally/Sharing';
import { ripple, PLAY_PRESS_DELAY_MS, useTokens } from '@/theme/tokens';
import type { WishlistTarget } from '@/wishlist/exchange';
import { useWishlistReminder } from '@/wishlist/Reminder';
import { useMembership, useWishlistPress } from '@/wishlist/state';

import { openBoughtBy } from './AvatarStack';
import { isCurrent, usePlay, type RowRelease } from './playable';
import { usePlayerActions, useReleaseSelection } from './player/playerState';
import { playAction, spokenActions, type RowAction, type SpokenActions } from './rowActions';

const ios = Platform.OS === 'ios';

/** The row takes this for its `onLongPress`: it opens the menu. */
export type OpenMenu = () => void;

/** The menu's items, its play item saying Pause when `pause`; `paused` reads that as the menu opens. */
function useRowActions(release: RowRelease, from: string | null | undefined): { items: (pause: boolean) => readonly RowAction[]; paused: () => boolean } {
  const play = usePlay();
  const { isPlaying } = usePlayerActions();
  // Pause is decided when the menu opens. A change of song need not rebuild every menu.
  const current = useReleaseSelection();
  const { track } = useSharing();
  const membership = useMembership(release.itemType, release.itemId);
  const reminder = useWishlistReminder(release.itemType, release.itemId);
  const press = useWishlistPress('row_menu');
  const on = membership.known && membership.on;
  const app = useRowState();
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
    ...(on && reminder ? [{ key: 'reminder', enabled: true, ...reminder }] : []),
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
  ];
  return { items, paused: () => isCurrent(current.read(), release) && isPlaying() };
}

function showSheet(title: string, actions: readonly RowAction[]) {
  const live = actions.filter((a) => a.enabled);
  ActionSheetIOS.showActionSheetWithOptions(
    { title, options: [...live.map((a) => a.label), copy.rowMenu.cancel], cancelButtonIndex: live.length },
    (index) => live[index]?.run(),
  );
}

function AndroidDropdown({ actions, onClose }: { actions: readonly RowAction[]; onClose: () => void }) {
  const { c, dark } = useTokens();
  return (
    <ComposeHost pointerEvents="none" style={StyleSheet.absoluteFill} colorScheme={dark ? 'dark' : 'light'} seedColor={c.accent}>
      <DropdownMenu expanded onDismissRequest={onClose} color={c.surface}>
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
                onClose();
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
  );
}

function AnchoredMenu({ items, paused, children }: { items: (pause: boolean) => readonly RowAction[]; paused: () => boolean; children: (open: OpenMenu) => ReactElement }) {
  // Null while closed, else whether the Release was playing when the menu opened.
  const [open, setOpen] = useState<boolean | null>(null);
  return (
    <View>
      {children(() => setOpen(paused()))}
      {open !== null ? <AndroidDropdown actions={items(open)} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

/** Resolves row menu hooks only once the menu opens when no screen reader needs live rotor actions. */
function OpenedMenu({ release, from, onClose }: { release: RowRelease; from: string | null | undefined; onClose: () => void }) {
  const { items, paused } = useRowActions(release, from);
  const [playing] = useState(paused);
  const actions = items(playing);
  const presented = useRef(false);
  useEffect(() => {
    if (!ios || presented.current) return;
    presented.current = true;
    showSheet(release.title, actions);
    onClose();
  }, [actions, onClose, release.title]);
  return ios ? null : <AndroidDropdown actions={actions} onClose={onClose} />;
}

function LazyMenu({ release, boughtBy, from, children }: RowMenuProps) {
  const [open, setOpen] = useState(false);
  const trigger = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  const spoken = useMemo(
    () => spokenActions([{ key: 'more', label: copy.rowMenu.more, enabled: true, run: trigger }], boughtBy ?? [], openBoughtBy),
    [boughtBy, trigger],
  );
  const body = <SpokenContext.Provider value={spoken}>{children(trigger, spoken)}</SpokenContext.Provider>;
  if (ios) {
    return (
      <>
        {body}
        {open ? <OpenedMenu release={release} from={from} onClose={close} /> : null}
      </>
    );
  }
  return (
    <View>
      {body}
      {open ? <OpenedMenu release={release} from={from} onClose={close} /> : null}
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
  const pressed = onPress !== undefined;
  const lights = ios && pressed;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={open}
      onPressIn={pressed ? onPressIn : undefined}
      onPressOut={pressed ? onPressOut : undefined}
      unstable_pressDelay={PLAY_PRESS_DELAY_MS}
      android_ripple={pressed ? ripple(c.track) : undefined}
      accessible={false}
      style={style}
    >
      {lights ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: c.track, opacity: progress }]} /> : null}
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

export function RowMenu(props: RowMenuProps) {
  const reader = useScreenReader();
  if (!reader) return <LazyMenu {...props} />;
  return <SpokenMenu {...props} />;
}

function SpokenMenu({ release, boughtBy, from, children }: RowMenuProps) {
  const { items, paused } = useRowActions(release, from);
  // The screen reader leaves the play item to the control's activation, so its label does not matter there.
  const spoken = spokenActions(items(false), boughtBy ?? [], openBoughtBy);
  const menu = ios
    ? children(() => showSheet(release.title, items(paused())), spoken)
    : <AnchoredMenu items={items} paused={paused}>{(open) => children(open, spoken)}</AnchoredMenu>;
  return <SpokenContext.Provider value={spoken}>{menu}</SpokenContext.Provider>;
}
