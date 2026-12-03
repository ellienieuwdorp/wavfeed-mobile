/**
 * The pieces of the Settings list (the v2 client canvas, sections 6 and 7): on iOS the inset grouped list, cards at the
 * system radius with 17pt rows of at least 44pt, a separator under each row but the last from its text edge, the grey
 * press flash, a chevron on rows that open something and iOS 26's sentence case heads; on Android a flat Material list
 * with accent heads, the ripple and Material's small round buttons. Text grows up to its role's cap (review VIS-1).
 */
import { Children, createContext, useContext, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type AccessibilityRole } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { Type } from '@/components/Type';
import { scaledSize } from '@/theme/textSize';
import { PRESS_FLASH, ripple, SCROLL_PRESS_DELAY_MS, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const iosMajor = ios ? parseInt(String(Platform.Version), 10) : 0;

/** The inset grouped corner radius: 26pt from iOS 26, 10pt before. */
export const GROUP_RADIUS = iosMajor >= 26 ? 26 : 10;
const MARGIN = 16;
const INSET = 16;
const TITLE = 17;
const ROW_PAD = 11;
/** SF Pro's natural line height over its size, (ascender + descender) / units per em = 2444 / 2048, which a Text without a lineHeight draws. */
const SF_LINE = 2444 / 2048;

const LastInGroup = createContext(true);

export function GroupHead({ label }: { label: string }) {
  const { c } = useTokens();
  if (!ios) return <Type scale="head" accessibilityRole="header" style={{ fontSize: 14, fontWeight: '500', color: c.accentText, paddingHorizontal: 16, paddingTop: 24, paddingBottom: 8 }}>{label}</Type>;
  const face = iosMajor >= 26 ? { fontSize: 17, fontWeight: '600', paddingTop: 26, paddingBottom: 8 } as const : { fontSize: 13, textTransform: 'uppercase', paddingTop: 24, paddingBottom: 7 } as const;
  return <Type scale="head" accessibilityRole="header" style={{ ...face, color: c.sub, paddingHorizontal: MARGIN + INSET }}>{label}</Type>;
}

/** Where a group's foot sits, its type size and on iOS footnote's leading, shared with the sharing code's foot (CodeFoot.tsx). */
export const FOOT_BOX = ios ? { paddingHorizontal: MARGIN + INSET, paddingTop: 7 } : { paddingHorizontal: 16, paddingBottom: 8 };
export const FOOT_SIZE = ios ? 13 : 14;
export const FOOT_LINE: number | undefined = ios ? 18 : undefined;

export function GroupFoot({ text }: { text: string }) {
  const { c } = useTokens();
  if (text === '') return null;
  return <Type style={{ ...FOOT_BOX, fontSize: FOOT_SIZE, lineHeight: FOOT_LINE, color: c.sub }}>{text}</Type>;
}

export function Group({ children, gapAbove = false }: { children: ReactNode; gapAbove?: boolean }) {
  const { c } = useTokens();
  const all = Children.toArray(children);
  const rows = all.map((child, n) => (
    <LastInGroup key={n} value={n === all.length - 1}>
      {child}
    </LastInGroup>
  ));
  if (!ios) return <View style={{ marginTop: gapAbove ? 16 : 0 }}>{rows}</View>;
  return <View style={{ marginHorizontal: MARGIN, marginTop: gapAbove ? 32 : 0, backgroundColor: c.surface, borderRadius: GROUP_RADIUS, borderCurve: 'continuous', overflow: 'hidden' }}>{rows}</View>;
}

export type Tone = 'ink' | 'accent' | 'danger';

export function Cell({
  title,
  sub,
  leading,
  leadingOnTitle = false,
  trailing,
  tone = 'ink',
  navigates = false,
  role,
  checked,
  ownsFocus = false,
  onPress,
}: {
  title: ReactNode;
  sub?: string;
  leading?: ReactNode;
  leadingOnTitle?: boolean;
  trailing?: ReactNode;
  tone?: Tone;
  navigates?: boolean;
  role?: AccessibilityRole;
  checked?: boolean;
  /** The trailing control takes its own accessibility focus, so the row does not swallow it (a SwiftUI Toggle on iOS). */
  ownsFocus?: boolean;
  onPress?: () => void;
}) {
  const { c } = useTokens();
  const { fontScale } = useWindowDimensions();
  const last = useContext(LastInGroup);
  const colour = tone === 'accent' ? c.accentText : tone === 'danger' ? c.danger : c.ink;
  const onTitle = ios && leadingOnTitle && Boolean(sub);
  const titleLine = onTitle ? { alignSelf: 'flex-start', justifyContent: 'center', marginTop: ROW_PAD, height: scaledSize(TITLE, fontScale, 'row') * SF_LINE } as const : null;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessible={ownsFocus ? false : undefined}
      accessibilityRole={role ?? (onPress ? 'button' : undefined)}
      accessibilityState={checked === undefined ? undefined : { checked }}
      android_ripple={{ color: c.track }}
      unstable_pressDelay={SCROLL_PRESS_DELAY_MS}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingLeft: INSET, backgroundColor: pressed ? PRESS_FLASH : undefined })}
    >
      {leading ? <View style={{ marginRight: ios ? 12 : 16, ...titleLine }}>{leading}</View> : null}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: ios ? 44 : 56, paddingRight: INSET }}>
        {ios && !last ? <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: c.border }} /> : null}
        <View style={{ flex: 1, gap: 2, paddingVertical: ios ? ROW_PAD : 8 }}>
          {typeof title === 'string' ? <Type style={{ fontSize: ios ? TITLE : 16, color: colour }}>{title}</Type> : title}
          {sub ? <Type style={{ fontSize: ios ? 13 : 14, color: c.sub }}>{sub}</Type> : null}
        </View>
        {trailing}
        {navigates && ios ? <Glyph name="chevron" size={13} colour={c.faint} /> : null}
      </View>
    </Pressable>
  );
}

export function SwitchCell({ title, value, onChange }: { title: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <Cell
      title={title}
      trailing={<NativeSwitch value={value} onChange={onChange} label={title} />}
      ownsFocus={ios}
      role={ios ? undefined : 'switch'}
      checked={ios ? undefined : value}
      onPress={ios ? undefined : () => onChange(!value)}
    />
  );
}

export type ButtonKind = 'filled' | 'tonal' | 'outlined';

/** A 40dp Material button, fully round, its touch target stretched to 48dp. */
export function ListButton({ label, kind, busy = false, onPress }: { label: string; kind: ButtonKind; busy?: boolean; onPress?: () => void }) {
  const { c } = useTokens();
  const fill = kind === 'filled' ? c.accentText : kind === 'tonal' ? c.tint : undefined;
  const ink = kind === 'filled' ? c.onAccent : kind === 'tonal' ? c.ink : c.accentText;
  const enabled = onPress !== undefined && !busy;
  return (
    <Pressable
      onPress={enabled ? onPress : undefined}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled, busy }}
      android_ripple={ripple(kind === 'filled' ? c.onAccent : c.track)}
      hitSlop={{ top: 4, bottom: 4 }}
      style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: busy ? 16 : 20, borderRadius: 20, overflow: 'hidden', backgroundColor: fill, borderWidth: kind === 'outlined' ? 1 : 0, borderColor: c.border }}
    >
      {busy ? <ActivityIndicator size={18} color={ink} /> : null}
      <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: ink }}>{label}</Text>
    </Pressable>
  );
}

export function ButtonRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 }}>{children}</View>;
}
