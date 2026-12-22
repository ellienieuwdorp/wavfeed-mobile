/** Sign-out and local history are separate choices on the phone (ADR-0020). */
import { usePreventRemove } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Alert, Platform, ScrollView, View } from 'react-native';

import { AccountHeading, signIn, useAccountProfile } from '@/components/AccountProfile';
import { AccountStats } from '@/components/AccountStats';
import { ChoiceDialog } from '@/components/ConfirmDialog';
import { useDockClearance } from '@/components/player/Dock';
import { Cell, FOOT_BOX, Group, GroupFoot, TILE_SUB, TileRow } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { useAccountActions } from '@/state/accountActions';
import { useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const Row = ios ? Cell : TileRow;
const s = copy.settings;

export default function Account() {
  const profile = useAccountProfile();
  const { connected } = profile;
  const { busy, error, run, logoutView } = useAccountActions();
  const [dialog, setDialog] = useState<'signOut' | 'remove' | null>(null);
  const clearance = useDockClearance();
  const { c } = useTokens();
  const disabled = busy !== null;
  usePreventRemove(disabled);
  const signingOut = busy === 'signOut' || busy === 'both';
  const failure = error ? s.actionFailed[error === 'both' && connected ? 'remove' : error] : null;
  useEffect(() => {
    if (ios && failure) AccessibilityInfo.announceForAccessibility(failure);
  }, [failure]);

  const confirm = (action: 'signOut' | 'both' | 'remove') => {
    setDialog(null);
    run(action);
  };
  const prompts = {
    signOut: {
      title: s.signOutTitle, body: s.signOutBody,
      choices: [
        { text: s.keepHistory, onPress: () => confirm('signOut'), isPreferred: true },
        { text: s.deleteHistory, onPress: () => confirm('both'), style: 'destructive' as const },
      ],
    },
    remove: {
      title: s.removeAllTitle, body: s.removeAllBody(connected),
      choices: [{ text: s.removeAllConfirm, onPress: () => confirm('remove'), style: 'destructive' as const }],
    },
  };
  const ask = (which: keyof typeof prompts) => {
    if (disabled) return;
    if (!ios) return setDialog(which);
    const { title, body, choices } = prompts[which];
    Alert.alert(title, body, [...choices, { text: s.cancel, style: 'cancel' }]);
  };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingTop: 20, paddingBottom: 40 + clearance, gap: 32 }}>
      {logoutView}
      <AccountHeading profile={profile} />
      {profile.held ? <AccountStats checked={profile.checked} /> : null}
      {failure ? (
        <Type accessibilityLiveRegion="polite" style={{ ...FOOT_BOX, ...TILE_SUB, color: c.ink }}>{failure}</Type>
      ) : null}
      <View>
        <Group>
          {connected || signingOut ? (
            <Row title={s.signOut} tone="accent" disabled={disabled} busy={signingOut} onPress={() => ask('signOut')} />
          ) : (
            <Row title={s.signIn} tone="accent" disabled={disabled} onPress={signIn} />
          )}
        </Group>
        {connected ? <GroupFoot text={s.signOutDetail} /> : null}
      </View>
      <View>
        <Group>
          <Row title={s.removeAll} tone="danger" disabled={disabled} busy={busy === 'remove'} onPress={() => ask('remove')} />
        </Group>
        <GroupFoot text={s.removeDetail} />
      </View>
      {dialog ? <ChoiceDialog {...prompts[dialog]} cancel={s.cancel} onCancel={() => setDialog(null)} /> : null}
    </ScrollView>
  );
}
