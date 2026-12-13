/** A switch reveals only its own controls. Measure at full width so larger text can grow the panel (ADR-0031). */
import { useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { Glyph } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { Segmented } from '@/components/Segmented';
import { Type } from '@/components/Type';
import { useReduceMotion } from '@/player/motion';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import type { Preferences } from '../types';
import { Friday } from './Friday';
import { Roundup } from './Schedule';
import { words } from './copy';

const ios = Platform.OS === 'ios';
const ease = { duration: 260, easing: Easing.inOut(Easing.cubic) };

type Reveal = (bottom: number, animated: boolean) => void;

function Topic({ padding, title, detail, on, toggle, children, show }: {
  padding: number; show: Reveal;
  title: string; detail: string; on: boolean; toggle: (value: boolean) => void; children: ReactNode;
}) {
  const { c } = useTokens();
  const [height, measure] = useState(0);
  const reduce = useReduceMotion();
  const reveal = useAnimatedStyle(() => {
    const target = on ? height : 0;
    return {
      height: reduce ? target : withTiming(target, ease),
      opacity: reduce ? Number(on) : withTiming(Number(on), ease),
    };
  });
  const opening = useRef(false);
  const select = (value: boolean) => {
    opening.current = value;
    toggle(value);
  };
  const control = <NativeSwitch label={title} value={on} onChange={select} />;
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: ios ? 22 : 18, overflow: 'hidden' }}>
      <Pressable accessible={!ios} accessibilityRole={ios ? undefined : 'switch'} accessibilityState={ios ? undefined : { checked: on, expanded: on }}
        accessibilityLabel={ios ? undefined : title} accessibilityHint={ios ? undefined : detail} onPress={() => select(!on)} android_ripple={ripple(c.track)}
        style={({ pressed }) => ({
          flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: padding, gap: 12, opacity: pressedOpacity(pressed),
        })}>
        <View style={{ flex: 1, gap: 3 }}>
          <Type style={{ fontSize: ios ? 17 : 16, fontWeight: ios ? '600' : '500', color: c.ink }}>{title}</Type>
          <Type style={{ fontSize: ios ? 15 : 14, lineHeight: 20, color: c.sub }}>{detail}</Type>
        </View>
        {ios ? control : <View pointerEvents="none">{control}</View>}
      </Pressable>
      <Animated.View style={[{ overflow: 'hidden' }, reveal]} pointerEvents={on ? 'auto' : 'none'}
        onLayout={(e) => {
          if (!opening.current || !on || !height || e.nativeEvent.layout.height < height - 1) return;
          opening.current = false;
          if (typeof e.currentTarget !== 'number') e.currentTarget.measureInWindow((_, y, __, h) => show(y + h, !reduce));
        }}
        accessibilityElementsHidden={!on} importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}>
        <View onLayout={(e) => measure(e.nativeEvent.layout.height)} style={{
          position: 'absolute', top: 0, left: 16, right: 16, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth,
          paddingVertical: ios ? 10 : 9, gap: ios ? 6 : 4,
        }}>
          {children}
        </View>
      </Animated.View>
    </View>
  );
}

export function Controls({ p, change, now, show, choosePages, space }: { space: number; choosePages: () => void; show: Reveal; p: Preferences; change: (patch: Partial<Preferences>) => void; now: Date }) {
  const { c } = useTokens();
  const padding = (ios ? 13 : 15) + space / 2;
  const [lastWishlist, setLastWishlist] = useState<'ask' | 'always'>('ask');
  const [lastFrequency, setLastFrequency] = useState<'weekly' | 'daily'>('weekly');
  const wishlist = p.wishlist === 'off' ? lastWishlist : p.wishlist;
  const frequency = p.frequency === 'off' ? lastFrequency : p.frequency;
  return (
    <View style={{ marginHorizontal: 16, marginTop: 12, gap: (ios ? 10 : 6) + space / 2 }}>
      <Topic padding={padding} show={show} title={words.friday} detail={words.details.friday} on={p.friday} toggle={(friday) => change({ friday })}>
        <Friday p={p} now={now} change={change} />
      </Topic>
      <Topic padding={padding} show={show} title={frequency === 'weekly' ? words.roundup : words.dailyRoundup} detail={p.friday && p.frequency === 'weekly' && p.weekday === 5 ? words.details.combined : words.details.roundup}
        on={p.frequency !== 'off'} toggle={(on) => {
          setLastFrequency(frequency);
          change({ frequency: on ? frequency : 'off' });
        }}>
        <Roundup p={p} frequency={frequency} change={change} />
      </Topic>
      <Topic padding={padding} show={show} title={words.wishlist} detail={words.details.wishlist} on={p.wishlist !== 'off'} toggle={(on) => {
        setLastWishlist(wishlist);
        change({ wishlist: on ? wishlist : 'off' });
      }}>
        <Segmented compact value={wishlist} onChange={(value) => change({ wishlist: value })}
          segments={[{ key: 'ask', label: words.ask }, { key: 'always', label: words.always }]} />
      </Topic>
      <Pressable onPress={choosePages} accessibilityRole="button" accessibilityLabel={words.pages}
        accessibilityHint={words.pageHelp} accessibilityValue={{ text: words.count(Object.keys(p.pages).length) }}
        android_ripple={ripple(c.track)}
        style={({ pressed }) => ({
          backgroundColor: c.surface, borderRadius: ios ? 22 : 18, overflow: 'hidden', opacity: pressedOpacity(pressed),
          paddingHorizontal: 16, paddingVertical: padding, flexDirection: 'row', gap: 8, alignItems: 'center',
        })}>
        <View style={{ flex: 1, gap: 3 }}>
          <Type style={{ fontSize: ios ? 17 : 16, fontWeight: ios ? '600' : '500', color: c.ink }}>{words.pages}</Type>
          <Type style={{ fontSize: ios ? 15 : 14, lineHeight: 20, color: c.sub }}>{words.pageHelp}</Type>
        </View>
        <Type style={{ color: c.sub, fontSize: 17 }}>{Object.keys(p.pages).length}</Type>
        <Glyph name="chevron" size={ios ? 14 : 22} colour={c.sub} />
      </Pressable>
    </View>
  );
}
