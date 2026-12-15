/**
 * "Filtered by 2+ you follow · ambient, dub" under New releases' title while a filter is active (CSS3's `.fby`): the filter glyph at 16, the words and a chevron on the tint, 32 high and fully rounded, its left edge
 * on the title's. A tap opens Filters or clears the reminder period (ADR-0031).
 */
import { router } from 'expo-router';
import { Platform, Pressable } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { visitCopy } from '@/notifications/visit/copy';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { FILTERS_ROUTE } from './FilterButton';

const ios = Platform.OS === 'ios';

export function FilteredBy({ text, clear }: { text: string; clear?: () => void }) {
  const { c, dark } = useTokens();
  return (
    <Pressable
      onPress={clear ?? (() => router.navigate(FILTERS_ROUTE))}
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={clear ? visitCopy.clear : copy.filter.openHint}
      android_ripple={ripple(c.track)}
      style={({ pressed }) => ({
        alignSelf: 'flex-start',
        maxWidth: '100%',
        minHeight: clear ? (ios ? 44 : 48) : 32,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ios ? 6 : 7,
        paddingLeft: 10,
        paddingRight: 12,
        borderRadius: clear ? 24 : 16,
        overflow: 'hidden',
        backgroundColor: c.tint,
        opacity: pressedOpacity(pressed),
      })}
    >
      <Glyph name="filter" size={16} colour={c.accentText} />
      <Type numberOfLines={clear ? undefined : 1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 18, fontWeight: '500', color: clear && dark ? c.ink : c.accentText }}>
        {text}
      </Type>
      <Glyph name={clear ? 'close' : 'expand'} size={14} colour={c.accentText} />
    </Pressable>
  );
}
