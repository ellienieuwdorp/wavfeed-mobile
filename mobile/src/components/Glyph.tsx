/**
 * Every interface glyph in a fixed `size` square, so play turning into pause moves nothing around it: an SF Symbol on
 * iOS and the Material Symbol on Android, both through expo-symbols. Its Android font is the unfilled one, so the four
 * transport glyphs there come solid from MaterialIcons (DESIGN-UI section 10). expo-symbols' text grows with the font
 * scale, so it is asked for at `size` over the scale (review VIS-1); Android 14 and later scale large text by less, so
 * there a glyph above about 24dp draws a little under its square at a large font scale, never past it. The Ionicon is
 * only the fallback where a symbol cannot draw. The heart is Bandcamp's silhouette, not a glyph (DESIGN-UI section 12).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SymbolView, type SymbolWeight } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { Platform, View, useWindowDimensions, type ColorValue } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

type IonName = ComponentProps<typeof Ionicons>['name'];
type AndroidSymbol = NonNullable<Extract<ComponentProps<typeof SymbolView>['name'], object>['android']>;

export type GlyphName =
  | 'play'
  | 'pause'
  | 'previous'
  | 'next'
  | 'close'
  | 'dismiss'
  | 'chevron'
  | 'dropDown'
  | 'bell'
  | 'bellOn'
  | 'mail'
  | 'person'
  | 'signOut'
  | 'trash'
  | 'chart'
  | 'shield'
  | 'document'
  | 'history'
  | 'phone'
  | 'external'
  | 'copy'
  | 'copied'
  | 'refresh'
  | 'filter'
  | 'people'
  | 'search'
  | 'minus'
  | 'plus'
  | 'boxOff'
  | 'boxOn'
  | 'expand';

const GLYPHS: Readonly<Record<GlyphName, { sf: SFSymbol; md: AndroidSymbol; ion: IonName }>> = {
  play: { sf: 'play.fill', md: 'play_arrow', ion: 'play' },
  pause: { sf: 'pause.fill', md: 'pause', ion: 'pause' },
  previous: { sf: 'backward.fill', md: 'skip_previous', ion: 'play-back' },
  next: { sf: 'forward.fill', md: 'skip_next', ion: 'play-forward' },
  close: { sf: 'chevron.down', md: 'keyboard_arrow_down', ion: 'chevron-down' },
  dismiss: { sf: 'xmark', md: 'close', ion: 'close' },
  chevron: { sf: 'chevron.right', md: 'chevron_right', ion: 'chevron-forward' },
  dropDown: { sf: 'chevron.up.chevron.down', md: 'arrow_drop_down', ion: 'caret-down' },
  bell: { sf: 'bell', md: 'notifications', ion: 'notifications-outline' },
  bellOn: { sf: 'bell.fill', md: 'notifications_active', ion: 'notifications' },
  mail: { sf: 'envelope', md: 'mail', ion: 'mail-outline' },
  person: { sf: 'person', md: 'person', ion: 'person-outline' },
  signOut: { sf: 'rectangle.portrait.and.arrow.right', md: 'logout', ion: 'log-out-outline' },
  trash: { sf: 'trash', md: 'delete', ion: 'trash-outline' },
  chart: { sf: 'chart.bar', md: 'bar_chart', ion: 'bar-chart-outline' },
  shield: { sf: 'shield', md: 'shield', ion: 'shield-outline' },
  document: { sf: 'doc.text', md: 'description', ion: 'document-text-outline' },
  history: { sf: 'clock', md: 'schedule', ion: 'time-outline' },
  phone: { sf: 'iphone', md: 'smartphone', ion: 'phone-portrait-outline' },
  external: { sf: 'arrow.up.right', md: 'open_in_new', ion: 'open-outline' },
  copy: { sf: 'doc.on.doc', md: 'content_copy', ion: 'copy-outline' },
  copied: { sf: 'checkmark', md: 'check', ion: 'checkmark' },
  refresh: { sf: 'arrow.clockwise', md: 'sync', ion: 'sync' },
  // New releases' filter.
  filter: { sf: 'line.3.horizontal.decrease', md: 'filter_list', ion: 'filter' },
  people: { sf: 'person.2.fill', md: 'group', ion: 'people' },
  search: { sf: 'magnifyingglass', md: 'search', ion: 'search' },
  minus: { sf: 'minus', md: 'remove', ion: 'remove' },
  plus: { sf: 'plus', md: 'add', ion: 'add' },
  boxOff: { sf: 'square', md: 'check_box_outline_blank', ion: 'square-outline' },
  boxOn: { sf: 'checkmark.square.fill', md: 'check_box', ion: 'checkbox' },
  expand: { sf: 'chevron.down', md: 'keyboard_arrow_down', ion: 'chevron-down' },
};

const SOLID: Partial<Record<GlyphName, ComponentProps<typeof MaterialIcons>['name']>> = {
  play: 'play-arrow',
  pause: 'pause',
  previous: 'skip-previous',
  next: 'skip-next',
};

type Props = { name: GlyphName; size: number; colour: ColorValue; weight?: SymbolWeight };

const ios = Platform.OS === 'ios';

export function Glyph({ name, size, colour, weight = 'semibold' }: Props) {
  const glyph = GLYPHS[name];
  const { fontScale } = useWindowDimensions();
  const solid = ios ? undefined : SOLID[name];
  if (solid !== undefined) {
    return (
      <View aria-hidden style={{ width: size, height: size }}>
        <MaterialIcons name={solid} size={size} style={{ lineHeight: size, includeFontPadding: false, color: colour }} />
      </View>
    );
  }
  return (
    <SymbolView
      name={{ ios: glyph.sf, android: glyph.md }}
      size={ios ? size : size / fontScale}
      tintColor={colour}
      weight={ios ? weight : undefined}
      resizeMode="scaleAspectFit"
      style={{ width: size, height: size }}
      fallback={<Ionicons name={glyph.ion} size={size} style={{ color: colour }} />}
    />
  );
}
