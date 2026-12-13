/** A switch changes one subscription. Its adjacent schedule opens an editor without moving the other rows (ADR-0031). */
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { Type } from '@/components/Type';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import type { Preferences } from '../types';
import { fridayChoices } from './choices';
import { nextLabel, timeLabel } from './format';
import { weekday, words } from './copy';
import { Editor, type Topic } from './Editor';

const ios = Platform.OS === 'ios';

export function Controls({ p, change, now }: { p: Preferences; change: (patch: Partial<Preferences>) => void; now: Date }) {
  const { c } = useTokens();
  const [topic, edit] = useState<Topic | null>(null);
  const { at } = fridayChoices(now, p);
  const enabled = { wishlist: p.wishlist !== 'off', roundup: p.frequency !== 'off', friday: p.friday };
  // Keep the last mode visible when toggling off and back on within this visit.
  const [lastWishlist, setLastWishlist] = useState<'ask' | 'always'>('ask');
  const [lastFrequency, setLastFrequency] = useState<'weekly' | 'daily'>('weekly');
  const wishlist = p.wishlist === 'off' ? lastWishlist : p.wishlist;
  const frequency = p.frequency === 'off' ? lastFrequency : p.frequency;
  const toggle = (key: Topic, on: boolean) => {
    if (key === 'wishlist') {
      setLastWishlist(wishlist);
      change({ wishlist: on ? wishlist : 'off' });
    } else if (key === 'roundup') {
      setLastFrequency(frequency);
      change({ frequency: on ? frequency : 'off' });
    } else change({ friday: on });
  };
  const summary = {
    wishlist: wishlist === 'always' ? words.always : words.ask,
    roundup: `${frequency === 'daily' ? words.everyDay : words.every(weekday(p.weekday))} · ${timeLabel(p.minute)}`,
    friday: at ? nextLabel(at) : words.waiting,
  };
  return (
    <View style={{ marginHorizontal: 16, marginTop: 12, gap: ios ? 12 : 4 }}>
      {(['wishlist', 'roundup', 'friday'] as const).map((key) => {
        const title = words[key];
        const control = <NativeSwitch label={title} value={enabled[key]} onChange={(on) => toggle(key, on)} />;
        return (
          <View key={key} style={{
            backgroundColor: c.surface, borderRadius: ios ? 22 : 18, overflow: 'hidden',
            flexDirection: 'row', alignItems: 'center', paddingRight: 16,
          }}>
            <Pressable accessibilityRole="button" accessibilityLabel={words.edit(title)} accessibilityValue={{ text: summary[key] }}
              onPress={() => edit(key)} android_ripple={ripple(c.track)}
              style={({ pressed }) => ({ flex: 1, paddingHorizontal: 18, paddingVertical: 17, gap: 6, opacity: pressedOpacity(pressed) })}>
              <Type style={{ fontSize: ios ? 18 : 17, color: c.ink, fontWeight: ios ? '600' : '500' }}>{title}</Type>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Type style={{ fontSize: 15, flexShrink: 1, color: c.accentText }}>{summary[key]}</Type>
                <Glyph name="chevron" size={ios ? 12 : 17} colour={c.accentText} />
              </View>
            </Pressable>
            {ios ? control : (
              <Pressable accessibilityRole="switch" accessibilityState={{ checked: enabled[key] }} accessibilityLabel={title}
                style={{ minHeight: 48, justifyContent: 'center' }} onPress={() => toggle(key, !enabled[key])}>
                <View pointerEvents="none">{control}</View>
              </Pressable>
            )}
          </View>
        );
      })}
      {topic ? <Editor topic={topic} enabled={enabled[topic]} p={{ ...p, wishlist, frequency }} now={now}
        save={(patch) => { change(patch); edit(null); }} close={() => edit(null)} /> : null}
    </View>
  );
}
