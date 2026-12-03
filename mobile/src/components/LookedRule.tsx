/** The quiet rule between the rows new since the Fan last looked and the older ones (DESIGN-UI section 3). */
import { StyleSheet, View } from 'react-native';

import { copy } from '@/copy';
import { useTokens } from '@/theme/tokens';

import { Type } from './Type';

export function LookedRule() {
  const { c, type } = useTokens();
  const line = <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: type.gutter, paddingVertical: 6 }}>
      {line}
      <Type style={{ flexShrink: 1, fontSize: 12, lineHeight: 16, textAlign: 'center', color: c.faint }}>{copy.lastLooked}</Type>
      {line}
    </View>
  );
}
