/**
 * The quiet run between weeks (DESIGN-UI section 3): a line of faint 12pt text under a
 * hairline in the border colour.
 */
import { StyleSheet, View } from 'react-native';

import { useTokens } from '@/theme/tokens';

import { Type } from './Type';

export function GapRow({ text }: { text: string }) {
  const { c, type } = useTokens();
  return (
    <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, paddingHorizontal: type.gutter, paddingVertical: 10 }}>
      <Type style={{ fontSize: 12, lineHeight: 16, color: c.faint, fontVariant: ['tabular-nums'] }}>{text}</Type>
    </View>
  );
}
