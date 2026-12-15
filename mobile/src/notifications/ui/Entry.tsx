/** Effective reminder status alongside Background updates in Settings (ADR-0031). */
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Cell, TileRow, TILE_SUB } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { useAppState } from '@/state/appState';
import { useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import { summary } from './choices';
import { words } from './copy';
import { finishInvitation } from './firstRun';

export function NotificationEntry() {
  const { db, gather } = useAppState();
  const { c } = useTokens();
  const { loaded, permission, preferences } = useNotifications();
  const sub = loaded ? summary(preferences, permission) : undefined;
  const ios = Platform.OS === 'ios';
  const trailing = <Glyph name="chevron" size={ios ? 14 : 22} colour={c.sub} />;
  const onPress = () => {
    if (gather.identity) void finishInvitation(db, gather.identity.fanId).catch(() => undefined);
    router.push('/notifications');
  };
  const props = { title: words.title, trailing, onPress };
  if (!ios) return <TileRow {...props} sub={sub} />;
  return <Cell {...props} sub={sub && <Type style={{ ...TILE_SUB, color: c.sub }}>{sub}</Type>} />;
}
