/** The Settings summary and Bandcamp page share the stored Fan and live sign-in status (ADR-0020). */
import { Image } from 'expo-image';
import { router, useNavigation } from 'expo-router';
import { createContext, useContext, type ReactNode } from 'react';
import { PixelRatio, Platform, View } from 'react-native';

import { copy, raised } from '@/copy';
import { fanAvatarInitials, sizedImageUrl } from '@/lib/format';
import { useNow } from '@/lib/useNow';
import { useAppState, useLiveQuery } from '@/state/appState';
import { readStoredIdentity } from '@/state/gatherSink';
import { standingOf } from '@/state/standing';
import { connectHref } from '@/tally/actions';
import { useTokens } from '@/theme/tokens';

import { Glyph } from './Glyph';
import { Cell, Group, GroupFoot, SettingsLeading, SettingsRow, TILE_SUB, TileButton, TileRow } from './SettingsList';
import { Type } from './Type';

const ios = Platform.OS === 'ios';
const s = copy.settings;

export function signIn() {
  router.push(connectHref('settings'));
}

function useProfile() {
  const { c } = useTokens();
  const { gather } = useAppState();
  const stored = useLiveQuery(readStoredIdentity);
  const now = useNow();
  const standing = standingOf(gather.identity, gather.pausedReason);
  const connected = standing === 'connected';
  const demo = standing === 'demo';
  const fan = demo ? null : gather.identity;
  const details = stored?.fanId === fan?.fanId ? stored : null;
  const handle = fan ? fan.username || details?.username || details?.name || String(fan.fanId) : '';
  const name = details?.name || handle;
  const checked = gather.lastSuccessAt === null ? null : s.checkedAgo(gather.lastSuccessAt, now);
  // The Demo's numbers would describe sample data, and a phone that never read a feed holds none.
  const held = connected || (!demo && checked !== null);
  const last = gather.lastSuccessAt === null ? '' : raised(s.lastUpdated(gather.lastSuccessAt, now));
  const states = {
    connected: { colour: c.online, status: s.signedInAs(handle), sub: '' },
    signedOut: { colour: c.wishlist, status: s.signedOut, sub: last },
    notConnected: { colour: c.faint, status: s.notConnected, sub: last || raised(s.notGathering) },
    demo: { colour: c.faint, status: copy.demo.status, sub: copy.demo.statusSub },
  };
  return { ...states[standing], connected, demo, held, checked, name, handle, url: details?.avatarUrl ?? null };
}

type Profile = ReturnType<typeof useProfile>;
const ProfileContext = createContext<Profile | null>(null);

/** Read the profile once for the stack so the pushed page opens with the same name and face as its row. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const profile = useProfile();
  return <ProfileContext value={profile}>{children}</ProfileContext>;
}

export function useAccountProfile() {
  const profile = useContext(ProfileContext);
  if (!profile) throw new Error('useAccountProfile needs an AccountProvider above it');
  return profile;
}

function Avatar({ profile, large = false }: { profile: Profile; large?: boolean }) {
  const { c } = useTokens();
  const size = large ? 72 : 36;
  const face = { width: size, height: size, borderRadius: size / 2 };
  const { name, handle, url, colour } = profile;
  return (
    <View aria-hidden style={{ ...face, backgroundColor: c.avatarBg, alignItems: 'center', justifyContent: 'center' }}>
      {url === null ? (
        <Type scale="fixed" style={{ fontSize: large ? 24 : 14, fontWeight: '600', color: c.avatarInk, textTransform: 'uppercase' }}>
          {fanAvatarInitials({ name, username: handle })}
        </Type>
      ) : (
        <Image source={{ uri: sizedImageUrl(url, PixelRatio.getPixelSizeForLayoutSize(size)) }} style={face} />
      )}
      {!large ? <View style={{ position: 'absolute', right: -2, bottom: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: c.surface, backgroundColor: colour }} /> : null}
    </View>
  );
}

function Dot({ colour }: { colour: string }) {
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colour }} />;
}

export function AccountSummary({ profile }: { profile: Profile }) {
  const { c } = useTokens();
  const navigation = useNavigation<{ navigate: (screen: 'account') => void }>();
  const { name, handle, status, sub, connected, demo } = profile;
  const strong = !!name;
  const title = connected ? handle : name || status;
  const lines = connected ? [s.signedIn] : [name !== handle && s.bandcampLabel + handle, strong && status, sub].filter(Boolean);
  const row = {
    title, strong, sub: lines.join('\n') || undefined,
    accessibilityLabel: [s.accountLabel, title, ...lines].join(', '),
    onPress: () => navigation.navigate('account'),
    leading: name ? <Avatar profile={profile} /> : <SettingsLeading><Dot colour={profile.colour} /></SettingsLeading>,
    trailing: <Glyph name="chevron" size={ios ? 14 : 22} colour={ios ? c.faint : c.sub} />,
  };
  return (
    <>
      <Group>
        {ios ? <Cell {...row} /> : (
          <TileRow {...row}>{!connected ? <TileButton label={s.signIn} onPress={signIn} /> : null}</TileRow>
        )}
        {ios && !connected ? <SettingsRow icon="person" title={s.signIn} tone="accent" onPress={signIn} /> : null}
      </Group>
      {demo ? <GroupFoot text={copy.demo.foot} /> : null}
    </>
  );
}

export function AccountHeading({ profile }: { profile: Profile }) {
  const { c } = useTokens();
  const { name, handle, colour, status, sub, connected, demo, held } = profile;
  const caption = { ...TILE_SUB, color: c.sub, textAlign: 'center' } as const;
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: 32, gap: 4 }}>
      {name ? <Avatar large profile={profile} /> : null}
      <Type scale="head" accessibilityRole="header" style={{ marginTop: name ? 8 : 0, fontSize: 22, lineHeight: 28, fontWeight: '700', color: c.ink, textAlign: 'center' }}>{name || s.account}</Type>
      {!connected && name !== handle ? <Type style={caption}>{s.bandcampLabel + handle}</Type> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Dot colour={colour} />
        <Type style={{ flexShrink: 1, fontSize: ios ? 15 : 16, color: c.sub, textAlign: 'center' }}>{connected && name === handle ? s.signedIn : status}</Type>
      </View>
      {sub && !held ? <Type style={caption}>{sub}</Type> : null}
      {connected || demo ? <Type style={{ ...caption, marginTop: 12 }}>{demo ? copy.demo.foot : s.custody}</Type> : null}
    </View>
  );
}
