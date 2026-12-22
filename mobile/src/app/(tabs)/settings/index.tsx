/** Settings groups the Bandcamp account, new music, appearance, sharing and app links (ADR-0029, ADR-0031). */
import { openURL } from 'expo-linking';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AccountSummary, useAccountProfile } from '@/components/AccountProfile';
import { useAppBar } from '@/components/AppBar';
import { CodeFoot } from '@/components/CodeFoot';
import { Glyph } from '@/components/Glyph';
import { useDockClearance } from '@/components/player/Dock';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Segmented } from '@/components/Segmented';
import { Group, GroupFoot, GroupHead, SettingsRow, SwitchCell, TILE_PAD } from '@/components/SettingsList';
import { copy, FEEDBACK_ADDRESS, PRIVACY_URL, TERMS_URL } from '@/copy';
import { UpdatesGroup } from '@/notifications/ui/Entry';
import { Reveal } from '@/notifications/ui/Reveal';
import { useAppState, useLiveQuery } from '@/state/appState';
import { countRawDocuments } from '@/store/rawDocuments';
import { readOverview } from '@/store/queries';
import { feedbackFacts } from '@/tally/appFacts';
import { useSharing } from '@/tally/Sharing';
import { appearance, useAppearanceChoice, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const s = copy.settings;

type Held = { documents: number; stories: number; releases: number; follows: number };

/** What the store holds, for the author's dev build only; a release build draws nothing here. */
function heldLine(held: Held | null, lastError: string | null): string {
  if (!__DEV__ || held === null) return '';
  return copy.dev.held(held, lastError);
}

function AppearanceControl() {
  const { db } = useAppState();
  const { dark } = useTokens();
  const follow = useAppearanceChoice() === 'system';
  const picker = (
    <Reveal on={!follow}>
      <View style={{ paddingHorizontal: 16, paddingTop: ios ? 6 : 0, paddingBottom: ios ? 10 : TILE_PAD }}>
        <Segmented
          segments={[
            { key: 'light', label: s.appearance.light },
            { key: 'dark', label: s.appearance.dark },
          ]}
          value={dark ? 'dark' : 'light'}
          onChange={(next) => void appearance.setAppearance(db, next)}
        />
      </View>
    </Reveal>
  );
  return (
    <>
      <SwitchCell icon="phone" title={s.appearance.follow} value={follow} onChange={(on) => void appearance.followSystem(db, on)}>
        {ios ? null : picker}
      </SwitchCell>
      {ios ? picker : null}
    </>
  );
}

export default function Settings() {
  const { c } = useTokens();
  const { gather } = useAppState();
  const profile = useAccountProfile();
  const focused = useIsFocused();
  const facts = useLiveQuery<Held | null>(async (db) => {
    if (!__DEV__ || !focused) return null;
    const o = await readOverview(db);
    return { documents: await countRawDocuments(db), stories: o.storyCount, releases: o.releaseCount, follows: o.followCount };
  }, Number(focused));
  const clearance = useDockClearance();
  const usage = useSharing();
  // The code an off just dropped stays in the foot until Settings is left, so the tester can still ask for erasure; an
  // off that did not land says so there, with the switch still on (review SEC-2).
  const [droppedCode, setDroppedCode] = useState<string | null>(null);
  const [offFailed, setOffFailed] = useState(false);
  useFocusEffect(
    useCallback(
      () => () => {
        setDroppedCode(null);
        setOffFailed(false);
      },
      [],
    ),
  );
  const sharingOn = usage.sharing !== null;
  const setSharing = (on: boolean) => {
    setOffFailed(false);
    if (on) {
      setDroppedCode(null);
      void usage.turnOn().catch(() => undefined);
    } else void usage.turnOff().then(setDroppedCode, () => setOffFailed(true));
  };
  const usageText = offFailed ? s.turnOffFailed : s.usageFoot;
  const justOff = !offFailed && usage.code === null && droppedCode !== null;
  const codeFoot = offFailed ? null : usage.code !== null ? (
    <CodeFoot key="on" line={s.yourCode} code={usage.code} />
  ) : droppedCode !== null ? (
    <CodeFoot key="off" line={s.turnedOff} code={droppedCode} />
  ) : null;
  const sendFeedback = () => {
    const query = `subject=${encodeURIComponent(s.feedbackSubject)}&body=${encodeURIComponent(s.feedbackBody(feedbackFacts(usage.code)))}`;
    openURL(`mailto:${FEEDBACK_ADDRESS}?${query}`).catch(() => undefined);
  };
  const version = feedbackFacts(null);

  const appBar = useAppBar();

  const open = (url: string) => void openURL(url).catch(() => undefined);
  const canShare = usage.canSend && usage.loaded;
  const versionFeet = (
    <>
      <GroupFoot text={s.version(version.version, version.build)} />
      <GroupFoot text={heldLine(facts, gather.lastError)} />
    </>
  );
  const external = <Glyph name="external" size={ios ? 13 : 20} colour={ios ? c.faint : c.sub} />;

  const usageGroup = canShare ? (
    <>
      <GroupHead label={s.usageHead} />
      <Group>
        <SwitchCell icon="chart" title={s.share} sub={ios || justOff ? undefined : usageText} value={sharingOn} onChange={setSharing}>
          {codeFoot}
        </SwitchCell>
      </Group>
      {ios && !justOff ? <GroupFoot text={usageText} /> : null}
      {ios ? codeFoot : null}
    </>
  ) : null;
  return appBar.wrap(
    <Animated.ScrollView
      {...appBar.scroll}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: 40 + clearance }}
    >
      <ScreenHeader settings />
      <AccountSummary profile={profile} />
      {profile.connected ? <UpdatesGroup /> : null}
      <GroupHead label={s.appearanceHead} />
      <Group>
        <AppearanceControl />
      </Group>
      {usageGroup}
      <GroupHead label={s.aboutHead} />
      <Group>
        <SettingsRow icon="mail" title={s.feedback} trailing={ios ? undefined : external} onPress={sendFeedback} />
        <SettingsRow icon="shield" title={s.privacy} trailing={external} onPress={() => open(PRIVACY_URL)} />
        <SettingsRow icon="document" title={s.terms} trailing={external} onPress={() => open(TERMS_URL)} />
      </Group>
      {versionFeet}
    </Animated.ScrollView>
  );
}
