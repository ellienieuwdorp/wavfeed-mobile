/** Offer existing Fans notification settings on their first Feed visit after the update (ADR-0031). */
import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { useAppState } from '@/state/appState';
import { standingOf } from '@/state/standing';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import { words } from './copy';
import { finishInvitation, needsInvitation } from './firstRun';
import { useVisibleFan } from './firstVisit';

export function Invitation({ ready }: { ready: boolean }) {
  const { c, type } = useTokens();
  const { db, gather } = useAppState();
  const { loaded, permission } = useNotifications();
  const focused = useIsFocused();
  const owner = standingOf(gather.identity, gather.pausedReason) === 'connected' ? gather.identity?.fanId : undefined;
  const [invited, setInvited] = useState<number | null>(null);
  useEffect(() => {
    if (!focused || !owner) return;
    let active = true;
    void needsInvitation(db, owner).then((due) => {
      if (active && due) setInvited(owner);
    }).catch(() => undefined);
    return () => { active = false; setInvited(null); };
  }, [db, owner, focused]);
  const visible = useVisibleFan() === owner && ready && focused && loaded && permission !== 'unavailable' && invited === owner;
  useEffect(() => {
    if (visible && owner) void finishInvitation(db, owner).catch(() => undefined);
  }, [visible, db, owner]);
  if (!visible) return null;
  return (
    <View style={{ marginHorizontal: type.gutter, marginTop: 4, marginBottom: 20, backgroundColor: c.tint, borderRadius: 22, overflow: 'hidden', flexDirection: 'row' }}>
      <Pressable accessibilityRole="button" onPress={() => router.push('/settings/notifications', { withAnchor: true })}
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
      <Pressable accessibilityRole="button" accessibilityLabel={words.dismissInvitation} onPress={() => setInvited(null)}
        android_ripple={ripple(c.track, 20)}
        style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
        <Glyph name="dismiss" size={18} colour={c.ink} />
      </Pressable>
    </View>
  );
}
