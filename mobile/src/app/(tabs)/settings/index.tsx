/**
 * Settings in the order of DESIGN-UI section 11, live on the store: the account, Bandcamp on this phone, keeping up
 * while closed, appearance, the usage switch with its sharing code (hidden in a build that can never send and in the
 * Demo), feedback, privacy and terms (guideline 5.1.1(i)) over the version, and last, removing everything gathered here
 * (which sends `store_removed` first while sharing is on). Android says the account and the status in one tile; a
 * development build adds the store's facts under the version. The Demo has Sign in and no account.
 */
import { Image } from 'expo-image';
import { openURL } from 'expo-linking';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, PixelRatio, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { SignOutWebView } from '@/bandcamp/SignInWebView';
import { useAppBar } from '@/components/AppBar';
import { CodeFoot } from '@/components/CodeFoot';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Glyph } from '@/components/Glyph';
import { KeepUpSwitch } from '@/components/KeepUpSwitch';
import { useDockClearance } from '@/components/player/Dock';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Segmented } from '@/components/Segmented';
import { Cell, Group, GroupFoot, GroupHead, SwitchCell, Tile, TILE_PAD, TILE_ROW, TILE_SUB, TILE_TITLE, TileButton, TileRow } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { copy, FEEDBACK_ADDRESS, PRIVACY_URL, raised, TERMS_URL } from '@/copy';
import { fanAvatarInitials, sizedImageUrl } from '@/lib/format';
import { useNow } from '@/lib/useNow';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { useAppState, useLiveQuery } from '@/state/appState';
import { turnRunning } from '@/state/gather';
import { patchGather, readStoredIdentity } from '@/state/gatherSink';
import { standingOf } from '@/state/standing';
import { countRawDocuments } from '@/store/rawDocuments';
import { readOverview } from '@/store/queries';
import { connectHref } from '@/tally/actions';
import { feedbackFacts } from '@/tally/appFacts';
import { useSharing } from '@/tally/Sharing';
import { scaledSize } from '@/theme/textSize';
import { SCROLL_PRESS_DELAY_MS, setAppearance, useAppearanceChoice, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const s = copy.settings;

function Dot({ colour }: { colour: string }) {
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colour }} />;
}

type Status = { colour: string; title: string; sub?: string };

/** Android's status, its dot centred on the title's first line; with no Fan named above it the title is the tile's own. */
function StatusLines({ colour, title, sub, heads }: Status & { heads: boolean }) {
  const { c } = useTokens();
  const { fontScale } = useWindowDimensions();
  const face = heads ? TILE_TITLE : TILE_SUB;
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ height: scaledSize(face.lineHeight, fontScale, 'row'), justifyContent: 'center' }}>
        <Dot colour={colour} />
      </View>
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Type style={{ ...face, color: heads ? c.ink : c.sub }}>{title}</Type>
        {sub ? <Type style={{ ...TILE_SUB, color: c.sub }}>{raised(sub)}</Type> : null}
      </View>
    </View>
  );
}

function Avatar({ url, initials }: { url: string | null; initials: string }) {
  const { c } = useTokens();
  const size = ios ? 36 : 48;
  if (url !== null) {
    // The stored address names Bandcamp's 50px size; the face asks for the one this screen draws (finding VIS-M3).
    const sized = sizedImageUrl(url, PixelRatio.getPixelSizeForLayoutSize(size));
    return <Image source={{ uri: sized }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.avatarBg }} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.avatarBg, alignItems: 'center', justifyContent: 'center' }}>
      <Text allowFontScaling={false} style={{ fontSize: 13, fontWeight: '600', color: c.avatarInk, textTransform: 'uppercase' }}>{initials}</Text>
    </View>
  );
}

type Held = { documents: number; stories: number; releases: number; follows: number };

/** What the store holds, for the author's dev build only; a release build draws nothing here. */
function heldLine(held: Held | null, lastError: string | null): string {
  if (!__DEV__ || held === null) return '';
  return copy.dev.held(held, lastError);
}

export default function Settings() {
  const { c } = useTokens();
  const app = useAppState();
  const facts = useLiveQuery<Held>(async (db) => {
    const o = await readOverview(db);
    return { documents: await countRawDocuments(db), stories: o.storyCount, releases: o.releaseCount, follows: o.followCount };
  });
  const { gather } = app;
  const now = useNow();
  const clearance = useDockClearance();
  const appBar = useAppBar();
  const scheme = useAppearanceChoice();
  const [signingOut, setSigningOut] = useState(false);
  const [gathering, setGathering] = useState(false);
  const identity = useLiveQuery(readStoredIdentity) ?? null;
  const connect = () => router.push(connectHref('settings'));
  const usage = useSharing();
  // The code an off just dropped stays in the foot until Settings is left, so the tester can still ask for erasure; an
  // off that did not land says so there, with the switch still on (review SEC-2).
  const [droppedCode, setDroppedCode] = useState<string | null>(null);
  const [offFailed, setOffFailed] = useState(false);
  // A sign-out that never reached Bandcamp says so in the custody foot until Settings is left (review REL-3).
  const [signOutUnreachable, setSignOutUnreachable] = useState(false);
  useFocusEffect(
    useCallback(
      () => () => {
        setDroppedCode(null);
        setOffFailed(false);
        setSignOutUnreachable(false);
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

  const status = standingOf(identity, gather.pausedReason);
  const handle = identity === null ? '' : identity.username || identity.name || String(identity.fanId);
  const busy = gathering || gather.phase !== 'idle';
  const gatheredAgo = gather.lastSuccessAt === null ? s.notGatheredYet : s.gathered(gather.lastSuccessAt, now);

  const gatherNow = () => {
    setGathering(true);
    usage.track({ name: 'feed_refreshed', props: { from: 'gather_now', hit_ceiling: false } });
    void app
      .runGather('refresh')
      .catch(() => undefined)
      .finally(() => setGathering(false));
  };

  // A logout Bandcamp never answered leaves the session in the jar, so the phone stays as it was (review REL-3).
  const finishSignOut = async () => {
    const result = await app.session.signOut();
    usage.track({ name: 'signed_out', props: { result } });
    if (result === 'ok') await patchGather(app, { pausedReason: 'not_connected' });
    setSignOutUnreachable(result === 'unreachable');
    setSigningOut(false);
  };

  // The rig's sample Fan has no Bandcamp session to end, so its sign out skips the logout page (ADR-0001).
  const signOut = () => (SAMPLE_MODE ? void finishSignOut() : setSigningOut(true));

  // Pressable mid-gather too (finding FLOW-6). `store_removed` goes first, then the turn on the wire is waited out (up
  // to its budget) and the store closed straight after it, so the chain's next store call fails and ends it (gather.ts
  // `runner`) before another turn starts. That order means an app killed during the wait has counted a removal that did
  // not happen. The row shows a spinner and takes no press while it runs. Bandcamp's art and Fan faces that expo-image
  // keeps on disk go too, so nothing gathered outlives the press (finding PRIV-3, the privacy page).
  const [removing, setRemoving] = useState(false);
  const remove = () => {
    setRemoving(true);
    void (async () => {
      await usage.trackAndFlush({ name: 'store_removed', props: {} });
      await turnRunning()?.catch(() => undefined);
      await app.removeStore();
      await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]).catch(() => undefined);
    })().finally(() => setRemoving(false));
  };
  const [confirming, setConfirming] = useState(false);
  const removeBody = s.removeAllBody(status === 'connected');
  const removeAll = () =>
    Alert.alert(s.removeAllTitle, removeBody, [
      { text: s.cancel, style: 'cancel' },
      { text: s.removeAllConfirm, style: 'destructive', onPress: remove },
    ]);

  const appearance = (
    <Segmented
      segments={[
        { key: 'light', label: s.appearance.light },
        { key: 'dark', label: s.appearance.dark },
        { key: 'system', label: s.appearance.system },
      ]}
      value={scheme}
      onChange={setAppearance}
    />
  );

  const gathered = (busy && s.phase(gather.phase)) || gatheredAgo;
  const state: Status =
    status === 'connected'
      ? { colour: c.online, title: s.signedInAs(handle), sub: gathered }
      : status === 'signedOut'
        ? { colour: c.wishlist, title: s.signedOut, sub: gather.lastSuccessAt === null ? undefined : s.lastGathered(gather.lastSuccessAt, now) }
        : status === 'demo'
          ? { colour: c.faint, title: copy.demo.status, sub: copy.demo.statusSub }
          : { colour: c.faint, title: s.notConnected, sub: s.notGathering };
  const hasSignOut = status === 'connected' || status === 'signedOut';
  const custody = status === 'demo' ? copy.demo.foot : signOutUnreachable ? s.signOutUnreachable : s.custody;
  const fan = identity === null || status === 'demo' ? null : identity;
  const avatar = fan === null ? null : <Avatar url={fan.avatarUrl} initials={fanAvatarInitials({ name: fan.name, username: handle })} />;
  const open = (url: string) => void openURL(url).catch(() => undefined);
  const canShare = usage.canSend && usage.loaded;
  const versionFeet = (
    <>
      <GroupFoot text={s.version(version.version, version.build)} />
      <GroupFoot text={heldLine(facts, gather.lastError)} />
    </>
  );
  const external = <Glyph name="external" size={ios ? 13 : 20} colour={ios ? c.faint : c.sub} />;

  const iosList = () => (
    <>
      {fan !== null ? (
        <Group>
          <Cell leading={avatar} title={fan.name ?? handle} sub={s.bandcampLabel + handle} />
        </Group>
      ) : null}

      <GroupHead label={s.thisDeviceHead} />
      <Group>
        <Cell
          leading={<Dot colour={state.colour} />}
          leadingOnTitle
          title={state.title}
          sub={state.sub}
          navigates={status === 'signedOut'}
          onPress={status === 'signedOut' ? connect : undefined}
        />
        {status === 'connected' ? (
          <Cell title={s.gatherNow} tone="accent" trailing={busy ? <ActivityIndicator size="small" /> : undefined} onPress={busy ? undefined : gatherNow} />
        ) : (
          <Cell title={s.signIn} tone="accent" onPress={connect} />
        )}
        {hasSignOut ? <Cell title={s.signOut} tone="accent" onPress={signingOut ? undefined : signOut} /> : null}
      </Group>
      <GroupFoot text={custody} />

      {hasSignOut ? <KeepUpSwitch /> : null}

      <GroupHead label={s.appearanceHead} />
      <Group>
        <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>{appearance}</View>
      </Group>

      {canShare ? (
        <>
          <GroupHead label={s.usageHead} />
          <Group>
            <SwitchCell title={s.share} value={sharingOn} onChange={setSharing} />
          </Group>
          {justOff ? null : <GroupFoot text={usageText} />}
          {codeFoot}
        </>
      ) : null}

      <Group gapAbove>
        <Cell title={s.feedback} tone="accent" onPress={sendFeedback} />
        <Cell title={s.privacy} trailing={external} onPress={() => open(PRIVACY_URL)} />
        <Cell title={s.terms} trailing={external} onPress={() => open(TERMS_URL)} />
      </Group>
      {versionFeet}

      <Group gapAbove>
        <Cell title={s.removeAll} tone="danger" trailing={removing ? <ActivityIndicator size="small" /> : undefined} onPress={removing ? undefined : removeAll} />
      </Group>
    </>
  );

  const account = (
    <>
      {avatar}
      <View style={{ flex: 1, gap: 2 }}>
        {fan !== null ? <Type style={{ ...TILE_TITLE, fontWeight: '500', color: c.ink }}>{fan.name ?? handle}</Type> : null}
        {fan !== null && status !== 'connected' ? <Type style={{ ...TILE_SUB, color: c.sub }}>{s.bandcampLabel + handle}</Type> : null}
        <StatusLines {...state} sub={status === 'connected' ? undefined : state.sub} heads={fan === null} />
      </View>
    </>
  );
  const androidList = () => (
    <>
      <GroupHead label={s.thisDeviceHead} />
      <Group>
        <Tile>
          {status === 'signedOut' ? (
            <Pressable onPress={connect} accessibilityRole="button" android_ripple={{ color: c.track }} unstable_pressDelay={SCROLL_PRESS_DELAY_MS} style={TILE_ROW}>{account}</Pressable>
          ) : (
            <View accessible style={TILE_ROW}>{account}</View>
          )}
          {status === 'connected' ? null : <TileButton label={s.signIn} onPress={connect} />}
        </Tile>
        {status === 'connected' ? <TileRow title={s.gatherNow} sub={raised(gathered)} trailing={<Glyph name="refresh" size={24} colour={c.sub} />} busy={busy} onPress={gatherNow} /> : null}
        {hasSignOut ? <KeepUpSwitch /> : null}
        {hasSignOut ? <TileRow title={s.signOut} disabled={signingOut} onPress={signOut} /> : null}
      </Group>
      <GroupFoot text={custody} />

      <GroupHead label={s.appearanceHead} />
      <Group>
        <Tile>
          <View style={{ padding: TILE_PAD }}>{appearance}</View>
        </Tile>
      </Group>

      <GroupHead label={s.aboutHead} />
      <Group>
        {canShare ? <SwitchCell title={s.share} sub={usageText} value={sharingOn} onChange={setSharing}>{codeFoot}</SwitchCell> : null}
        <TileRow title={s.feedback} trailing={external} onPress={sendFeedback} />
        <TileRow title={s.privacy} trailing={external} onPress={() => open(PRIVACY_URL)} />
        <TileRow title={s.terms} trailing={external} onPress={() => open(TERMS_URL)} />
      </Group>
      {versionFeet}

      <Group gapAbove>
        <TileRow title={s.removeAll} tone="danger" busy={removing} onPress={() => setConfirming(true)} />
      </Group>
      {confirming ? (
        <ConfirmDialog
          title={s.removeAllTitle}
          body={removeBody}
          no={s.cancel}
          yes={s.removeAllConfirm}
          danger
          onAnswer={(yes) => {
            setConfirming(false);
            if (yes) remove();
          }}
        />
      ) : null}
    </>
  );

  return (
    <ScrollView {...appBar.scroll} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingTop: ios ? 16 : 0, paddingBottom: 40 + clearance }}>
      <ScreenHeader quiet />
      {signingOut ? <SignOutWebView onDone={() => void finishSignOut()} /> : null}
      {ios ? iosList() : androidList()}
    </ScrollView>
  );
}
