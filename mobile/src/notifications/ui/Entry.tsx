/** The New music group shows effective reminder status alongside Background updates (ADR-0029, ADR-0031). */
import { isRunningInExpoGo } from 'expo';
import { router } from 'expo-router';
import { Platform, useWindowDimensions, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { KeepUpSwitch } from '@/components/KeepUpSwitch';
import { Group, GroupFoot, GroupHead, SettingsRow } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { useAppState } from '@/state/appState';
import { useKeepUp } from '@/state/KeepUpProvider';
import { useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import type { Preferences } from '../types';
import { backgroundDetail, summary } from './choices';
import { words } from './copy';
import { finishInvitation } from './firstRun';
import { notificationSettings } from './systemSettings';

const ios = Platform.OS === 'ios';
const s = copy.settings;

function topics(p: Preferences) {
  const pages = Object.keys(p.pages).length;
  return s.notificationTopics([
    p.frequency === 'daily' ? words.dailyRoundup : p.frequency === 'weekly' ? words.roundup : null,
    p.friday ? words.friday : null,
    p.wishlist !== 'off' || Object.values(p.watches).some(Boolean) ? words.wishlist : null,
    pages ? words.releaseAlerts : null,
    pages ? words.pageCount(pages) : null,
  ]);
}

export function UpdatesGroup() {
  const { db, gather } = useAppState();
  const { c } = useTokens();
  const { loaded, permission, preferences } = useNotifications();
  const background = useKeepUp();
  const { width, fontScale } = useWindowDimensions();
  const status = loaded ? summary(preferences, permission) : undefined;
  const blocked = loaded && (permission === 'denied' || permission === 'channel');
  const foot = loaded && permission === 'granted' ? backgroundDetail(preferences, background) : undefined;
  const onPress = () => {
    if (gather.identity) void finishInvitation(db, gather.identity.fanId).catch(() => undefined);
    router.push('/notifications');
  };
  const recover = () => void notificationSettings(permission === 'channel').catch(() => undefined);
  // Move the status into the wrapping caption when the trailing label would crowd the title.
  const showValue = width / fontScale >= 320;
  let value: string | undefined;
  let sub = status;
  if (status === words.on || status === words.off) {
    value = status;
    sub = topics(preferences) || words.invitationDetail;
  } else if (blocked && showValue) {
    value = s.notificationBlocked;
    sub = permission === 'channel' ? words.channel : words.allow;
  } else if (permission === 'unavailable' && loaded && isRunningInExpoGo()) {
    sub = s.notificationPreview;
  }
  const trailing = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {showValue && value ? <Type style={{ fontSize: ios ? 17 : 14, color: c.sub }}>{value}</Type> : null}
      <Glyph name="chevron" size={ios ? 14 : 22} colour={ios ? c.faint : c.sub} />
    </View>
  );
  return (
    <>
      <GroupHead label={s.updatesHead} />
      <Group>
        <KeepUpSwitch />
        <SettingsRow
          icon="bell"
          title={words.title}
          sub={showValue || !value ? sub : s.notificationTopics([value, sub])}
          trailing={trailing}
          onPress={onPress}
        />
        {blocked ? <SettingsRow title={s.notificationSettings} tone="accent" onPress={recover} /> : null}
      </Group>
      {foot ? <GroupFoot text={foot} /> : null}
    </>
  );
}
