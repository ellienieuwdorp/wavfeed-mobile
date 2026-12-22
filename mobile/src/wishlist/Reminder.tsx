/** A confirmed album has the same local reminder action on the row, player and notice line (ADR-0031). */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Platform, Pressable } from 'react-native';

import { Glyph } from '@/components/Glyph';
import type { NoticeLine } from '@/components/noticeState';
import type { ItemType } from '@/domain/types';
import { announce } from '@/lib/a11y';
import { useNotifications } from '@/notifications/context';
import { ScheduleError } from '@/notifications/types';
import { words } from '@/notifications/ui/copy';
import { storeItemType, type PlayableRelease } from '@/player/transport';
import { useRowState } from '@/state/appState';
import { noticeLifetime, NOTICE_LIFETIME_MS } from '@/state/spoken';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { wishlistCopy } from './copy';
import { intentOf, keyOf, membershipOf, subscribeKey, wishlistLifetime } from './membership';
import { eligibleAlbum, watching } from './reminders';

const size = Platform.OS === 'ios' ? 44 : 48;

function useAction(key: string) {
  const { db, standing } = useRowState();
  const { facts, checkedAt, preferences, watch } = useNotifications();
  const [openedAt] = useState(Date.now);
  const listen = useCallback((listener: () => void) => subscribeKey(db, key, listener), [db, key]);
  const confirmed = () => membershipOf(db, key) === 'on' && intentOf(db, key) === null;
  const on = useSyncExternalStore(listen, confirmed);
  if (!on || preferences.paused || preferences.wishlist === 'off' || !key.startsWith('a:') || standing !== 'connected') return null;
  const fact = facts.get(key);
  const enabled = watching(preferences, key);
  if (!fact || !eligibleAlbum(fact, Math.max(openedAt, checkedAt), preferences.watches[key])) return null;
  const lifetime = wishlistLifetime(db);
  return {
    enabled,
    title: fact.title,
    label: enabled ? wishlistCopy.reminder.cancel : wishlistCopy.reminder.add,
    run: () => {
      if (!lifetime.active() || !confirmed()) return;
      void watch(key, !enabled).catch((error: unknown) => {
        if (lifetime.active()) Alert.alert(error instanceof ScheduleError ? words.delayed : words.failed);
      });
    },
  };
}

export function useWishlistReminder(itemType: ItemType, itemId: string) {
  const action = useAction(keyOf(itemType, itemId));
  return action && { label: action.label, run: action.run };
}

export function WishlistReminder({ release }: { release: Pick<PlayableRelease, 'itemType' | 'itemId'> }) {
  const { c } = useTokens();
  const action = useAction(keyOf(storeItemType(release.itemType), release.itemId));
  if (!action) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      onPress={action.run}
      android_ripple={ripple(c.track, size / 2)}
      style={({ pressed }) => ({ width: size, height: size, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}
    >
      <Glyph name={action.enabled ? 'bellOn' : 'bell'} size={21} colour={c.accentText} />
    </Pressable>
  );
}

/** Android keeps Undo until it expires or is closed. A new line replaces the suggestion. */
export function useReminderOffer(occupied: boolean, screenReader: boolean) {
  const { preferences } = useNotifications();
  const { db } = useRowState();
  const [pending, setPending] = useState<{ key: string; active: () => boolean } | null>(null);
  const offer = useCallback((album: string) => {
    if (preferences.wishlist === 'ask') setPending({ key: album, active: wishlistLifetime(db).active });
  }, [db, preferences.wishlist]);
  const clear = useCallback(() => setPending(null), []);
  const key = pending?.active() ? pending.key : '';
  const action = useAction(key);
  const visible = !occupied && preferences.wishlist === 'ask' && action && !action.enabled ? action : null;
  const text = visible ? wishlistCopy.reminder.offer(visible.title) : null;
  useEffect(() => {
    if (!key || occupied) return;
    if (text) announce(text);
    const lifetime = text ? noticeLifetime(screenReader) : NOTICE_LIFETIME_MS;
    if (lifetime === null) return;
    const timer = setTimeout(clear, lifetime);
    return () => clearTimeout(timer);
  }, [key, occupied, text, screenReader, clear]);
  const reminder: NoticeLine | null = visible && text ? {
    code: 'reminder', text, action: { label: visible.label, onPress: () => { clear(); visible.run(); } },
  } : null;
  return { offer, clear, reminder };
}
