/**
 * The Bought by sheet (the v2 client canvas, sections 6 to 8): "Bought by" over the people you follow who bought a
 * Release, each with their face and username, pressing through to their own Bandcamp page. It closes DESIGN-UI section
 * 11's debt of touch users never learning who bought it. The avatar stack hands the Fans over as JSON in the `fans`
 * param (see `openBoughtBy`); anything in it that is not a Fan is dropped. The Demo's Fans are made up, so their rows
 * open nothing.
 */
import { openURL } from 'expo-linking';
import { useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FanFace } from '@/components/AvatarStack';
import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { isDemoFan } from '@/demo/fan';
import type { FanRef } from '@/domain/views';
import { fanPageUrl } from '@/lib/format';
import { useAppState } from '@/state/appState';
import { PRESS_FLASH, ripple, SHEET_TOP, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';

function isFanRef(value: unknown): value is FanRef {
  if (typeof value !== 'object' || value === null) return false;
  const fan: { [key: string]: unknown } = { ...value };
  return (
    typeof fan.fanId === 'string' &&
    typeof fan.username === 'string' &&
    fan.username !== '' &&
    (fan.name === null || typeof fan.name === 'string') &&
    (fan.imageId === null || typeof fan.imageId === 'string')
  );
}

function readFans(raw: string | string[] | undefined): readonly FanRef[] {
  if (typeof raw !== 'string') return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isFanRef) : [];
  } catch {
    return [];
  }
}

function FanRow({ fan, linked }: { fan: FanRef; linked: boolean }) {
  const { c, type } = useTokens();
  const name = fan.name?.trim() ?? '';
  return (
    <Pressable
      onPress={linked ? () => void openURL(fanPageUrl(fan)).catch(() => undefined) : undefined}
      accessibilityRole={linked ? 'link' : 'text'}
      accessibilityLabel={linked ? copy.boughtBy.fanPage(fan.username) : undefined}
      android_ripple={linked ? ripple(c.track) : undefined}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: ios ? 12 : 16, minHeight: ios ? 56 : 64, paddingHorizontal: type.gutter, backgroundColor: pressed && linked ? PRESS_FLASH : undefined })}
    >
      <FanFace fan={fan} size={ios ? 36 : 40} />
      <View style={{ flex: 1, gap: 2 }}>
        <Type numberOfLines={1} style={{ fontSize: ios ? 17 : 16, color: c.ink }}>{fan.username}</Type>
        {name !== '' && name !== fan.username ? <Type numberOfLines={1} style={{ fontSize: type.sub, color: c.sub }}>{name}</Type> : null}
      </View>
      {linked ? <Glyph name="external" size={ios ? 15 : 20} weight="regular" colour={c.faint} /> : null}
    </Pressable>
  );
}

export default function BoughtBy() {
  const { c } = useTokens();
  const { fans } = useLocalSearchParams<{ fans?: string }>();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const list = readFans(fans);
  const linked = !isDemoFan(useAppState().gather.identity?.fanId);
  // Android's fitToContents sheet takes the content's full height and clips what passes the window, so the sheet is
  // capped where Material's full-height sheet stops and the list scrolls inside it.
  const cap = ios ? undefined : height - insets.top - SHEET_TOP;
  // react-native-screens sizes the first ScrollView it finds in a form sheet to the whole sheet from its top edge
  // (RNSScreen applyFrameCorrectionForDescendantScrollView), which drew the list over a title above it on iOS. The ScrollView is the sheet's root, so that frame is its own, and the title is its pinned first child, in a
  // View since a sticky header takes over its child's style.
  return (
    <ScrollView
      stickyHeaderIndices={[0]}
      style={{ flexGrow: 0, maxHeight: cap, backgroundColor: c.surface }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}
    >
      <View style={{ backgroundColor: c.surface, paddingTop: ios ? 20 : 8, paddingBottom: 12 }}>
        <Type
          scale="head"
          accessibilityRole="header"
          style={ios ? { fontSize: 17, fontWeight: '600', color: c.ink, textAlign: 'center' } : { fontSize: 22, color: c.ink, paddingHorizontal: 24 }}
        >
          {copy.boughtBy.title}
        </Type>
      </View>
      {list.map((fan) => (
        <FanRow key={fan.fanId} fan={fan} linked={linked} />
      ))}
    </ScrollView>
  );
}
