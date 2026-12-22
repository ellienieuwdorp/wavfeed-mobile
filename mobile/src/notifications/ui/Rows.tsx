/** Shared disclosure rows and a single-column choice list for notification settings (ADR-0031). */
import type { ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Cell, TileRow, TILE_SUB } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';

export function Row({ title, detail, expanded, onPress, leading, trailing }: {
  title: string; detail?: string; expanded?: boolean; onPress: () => void; leading?: ReactNode; trailing?: ReactNode;
}) {
  const { c } = useTokens();
  const end = trailing ?? <Glyph name="chevron" size={ios ? 14 : 22} colour={c.sub} />;
  if (!ios) return <TileRow leading={leading} title={title} sub={detail} trailing={end} expanded={expanded} onPress={onPress} />;
  return <Cell leading={leading} title={title} sub={detail && <Type style={{ ...TILE_SUB, color: c.sub }}>{detail}</Type>} trailing={end} expanded={expanded} onPress={onPress} />;
}

export function Options<K extends string | number>({ title, items, value, choose }: {
  title: string; items: readonly { key: K; label: string }[]; value: K; choose: (key: K) => void;
}) {
  const { c } = useTokens();
  return (
    <View accessibilityRole="radiogroup" style={{ backgroundColor: c.surface }}>
      {items.map(({ key, label }) => (
        <Pressable key={key} accessibilityRole="radio" accessibilityLabel={`${title}, ${label}`}
          accessibilityState={{ checked: key === value }} onPress={() => choose(key)} android_ripple={ripple(c.track)}
          style={({ pressed }) => ({
            minHeight: ios ? 48 : 52, paddingVertical: 8, paddingHorizontal: 16, flexDirection: 'row',
            gap: 12, alignItems: 'center', opacity: pressedOpacity(pressed),
          })}>
          <Type style={{ flex: 1, fontSize: ios ? 17 : 16, color: c.ink }}>{label}</Type>
          {value === key ? <Glyph name="copied" size={20} colour={c.accentText} /> : null}
        </Pressable>
      ))}
    </View>
  );
}
