/** Keep the example's accessible element and cover frame mounted as the first gather fills in the music (ADR-0031). */
import { Image } from 'expo-image';
import { useState } from 'react';
import { PixelRatio, Platform, useWindowDimensions, View } from 'react-native';

import { Type } from '@/components/Type';
import { hueFor, releaseArtUrl, sizedImageUrl } from '@/lib/format';
import { useReduceMotion } from '@/player/motion';
import { scaledSize } from '@/theme/textSize';
import { artColour, useTokens } from '@/theme/tokens';

import { useNotifications } from '../context';
import type { Preferences } from '../types';
import { words } from './copy';
import { preview, type Example } from './example';

const mark = require('../../../assets/images/wavfeed-blue.png');
const ios = Platform.OS === 'ios';

function Cover({ id, friday }: { id: string | null; friday: boolean }) {
  const size = 56;
  const url = releaseArtUrl(id);
  const reduce = useReduceMotion();
  const source = url ? sizedImageUrl(url, PixelRatio.getPixelSizeForLayoutSize(size)) : null;
  const fill = artColour(hueFor(id ?? ''));
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: 9, overflow: 'hidden', backgroundColor: fill, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#191924', borderWidth: 5, borderColor: '#272734', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: fill }} />
      </View>
      {friday || source ? (
        <Image source={friday ? mark : source} recyclingKey={friday ? 'friday' : source}
          transition={reduce ? 0 : 120} style={{ position: 'absolute', width: size, height: size }} />
      ) : null}
    </View>
  );
}

export function Preview({ kind, p, now }: { kind: Example; p: Preferences; now: Date }) {
  const { c } = useTokens();
  const { facts } = useNotifications();
  const { fontScale } = useWindowDimensions();
  const [picked, setPicked] = useState<string>();
  const example = preview(kind, p, now, facts, picked);
  if (picked !== (example.key ?? undefined)) setPicked(example.key ?? undefined);
  const caption = [example.caption, example.delivery].filter(Boolean).join(' · ');
  return (
    <View accessible accessibilityLabel={`${caption}. ${example.title}. ${example.body}`}
      style={{ marginHorizontal: 16, marginTop: 20, padding: 16, borderRadius: ios ? 24 : 22, borderCurve: 'continuous', backgroundColor: c.surface, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Image source={mark} style={{ width: 20, height: 20, borderRadius: 5 }} />
        <Type style={{ fontSize: 13, fontWeight: '600', color: c.sub }}>{words.app}</Type>
        <Type style={{ fontSize: 13, flex: 1, color: c.sub, textAlign: 'right' }}>{example.caption}</Type>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Type style={{ color: c.ink, fontSize: 16, lineHeight: 21, fontWeight: ios ? '600' : '500' }}>{example.title}</Type>
          <Type numberOfLines={2} style={{ color: c.ink, fontSize: 15, lineHeight: 20, minHeight: scaledSize(40, fontScale, 'row') }}>{example.body}</Type>
        </View>
        <Cover id={example.artId} friday={kind === 'friday'} />
      </View>
      {example.delivery ? <Type style={{ fontSize: 13, color: c.sub }}>{example.delivery}</Type> : null}
    </View>
  );
}
