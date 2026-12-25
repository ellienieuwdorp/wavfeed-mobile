/**
 * Offer existing Fans notification settings on their first Feed visit after the update (ADR-0031). The stored session
 * can already have expired, so a shown invitation is spent by a press, or once a sync shows that session still works.
 */
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { GATHER_INTERVAL_MS } from '@/fetcher/cadence';
import { useAppState } from '@/state/appState';
import { standingOf } from '@/state/standing';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import { words } from './copy';
import { finishInvitation, needsInvitation } from './firstRun';
import { launchedAt, useVisibleFan } from './firstVisit';

export function Invitation({ ready }: { ready: boolean }) {
  const { c, type } = useTokens();
  const { db, gather } = useAppState();
  const { loaded, permission } = useNotifications();
  const focused = useIsFocused();
  const owner = standingOf(gather.identity, gather.pausedReason) === 'connected' ? gather.identity?.fanId : undefined;
  const { lastSuccessAt } = gather;
  const [invited, setInvited] = useState<number | null>(null);
  const seen = useRef<number | null>(null);
  const visible = useVisibleFan() === owner && ready && focused && loaded && permission !== 'unavailable' && invited === owner;
  // Before the read below, so a Fan who comes back to Feed after that sync is not asked again. Expiry forgets the visit.
  useEffect(() => {
    if (visible || !owner) seen.current = owner ?? null;
    if (!owner || seen.current !== owner) return;
    if ((lastSuccessAt ?? 0) >= Math.max(launchedAt, Date.now() - GATHER_INTERVAL_MS)) void finishInvitation(db, owner).catch(() => undefined);
  }, [visible, db, owner, lastSuccessAt]);
  useEffect(() => {
    if (!focused || !owner) return;
    let active = true;
    void needsInvitation(db, owner).then((due) => {
      if (active && due) setInvited(owner);
    }).catch(() => undefined);
    return () => { active = false; setInvited(null); };
  }, [db, owner, focused]);
  if (!visible || !owner) return null;
  const answer = () => void finishInvitation(db, owner).catch(() => undefined);
  const open = () => {
    answer();
    router.push('/settings/notifications', { withAnchor: true });
  };
  const dismiss = () => {
    answer();
    setInvited(null);
  };
  return (
    <View style={{ marginHorizontal: type.gutter, marginTop: 4, marginBottom: 20, backgroundColor: c.tint, borderRadius: 22, overflow: 'hidden', flexDirection: 'row' }}>
      <Pressable accessibilityRole="button" onPress={open}
        android_ripple={ripple(c.track)}
        style={({ pressed }) => ({ flex: 1, paddingLeft: 16, paddingVertical: 16, gap: 6, opacity: pressedOpacity(pressed) })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Glyph name="bellOn" size={19} colour={c.avatarInk} />
          <Type scale="head" style={{ flex: 1, color: c.ink, fontWeight: '600', fontSize: 18 }}>{words.invitation}</Type>
        </View>
        <Type style={{ fontSize: 15, lineHeight: 21, color: c.ink }}>{words.invitationDetail}</Type>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
          <Type style={{ color: c.avatarInk, fontWeight: '600', fontSize: 16, flexShrink: 1 }}>{words.invitationAction}</Type>
          <Glyph name="chevron" size={14} colour={c.avatarInk} />
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={words.dismissInvitation} onPress={dismiss}
        android_ripple={ripple(c.track, 20)}
        style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
        <Glyph name="dismiss" size={18} colour={c.ink} />
      </Pressable>
    </View>
  );
}
