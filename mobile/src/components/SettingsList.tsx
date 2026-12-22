/**
 * The pieces of the Settings list (the v2 client canvas, sections 6 and 7): on iOS the inset grouped list, cards at the
 * system radius with 17pt rows of at least 44pt, a separator under each row but the last from its text edge, the grey
 * press flash and iOS 26's sentence case heads; on Android groups of tiles 2dp
 * apart, with accent heads and the ripple. Text grows up to its role's cap (review VIS-1).
 */
import { Children, createContext, useContext, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Glyph, type GlyphName } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { INNER_RADIUS } from '@/components/Segmented';
import { Type } from '@/components/Type';
import { PRESS_FLASH, ripple, SCROLL_PRESS_DELAY_MS, useTokens, type Palette } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const iosMajor = ios ? parseInt(String(Platform.Version), 10) : 0;

/** The inset grouped corner radius: 26pt from iOS 26, 10pt before. */
export const GROUP_RADIUS = iosMajor >= 26 ? 26 : 10;
const MARGIN = 16;
const INSET = 16;
const TITLE = 17;
const ROW_PAD = 11;
const LastInGroup = createContext(true);

export function GroupHead({ label }: { label: string }) {
  const { c } = useTokens();
  if (!ios) return <Type accessibilityRole="header" style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: c.accentText, paddingHorizontal: MARGIN + INSET, paddingTop: 24, paddingBottom: 8 }}>{label}</Type>;
  const face = iosMajor >= 26 ? { fontSize: 17, fontWeight: '600', paddingTop: 26, paddingBottom: 8 } as const : { fontSize: 13, textTransform: 'uppercase', paddingTop: 24, paddingBottom: 7 } as const;
  return <Type scale="head" accessibilityRole="header" style={{ ...face, color: c.sub, paddingHorizontal: MARGIN + INSET }}>{label}</Type>;
}

/** Where a group's foot sits and its type, shared with the sharing code's foot (CodeFoot.tsx). */
export const FOOT_BOX = { paddingHorizontal: MARGIN + INSET, paddingTop: ios ? 7 : 8 };
export const FOOT_SIZE = ios ? 13 : 14;
export const FOOT_LINE = ios ? 18 : 20;

export function GroupFoot({ text }: { text: string }) {
  const { c } = useTokens();
  if (text === '') return null;
  return <Type style={{ ...FOOT_BOX, fontSize: FOOT_SIZE, lineHeight: FOOT_LINE, color: c.sub }}>{text}</Type>;
}

export function Group({ children }: { children: ReactNode }) {
  const { c } = useTokens();
  // The group's own corners round the first and last tile, and flex leaves no gap for a child that renders nothing.
  if (!ios) return <View style={{ marginHorizontal: MARGIN, gap: 2, borderRadius: 20, overflow: 'hidden' }}>{children}</View>;
  const all = Children.toArray(children);
  const rows = all.map((child, n) => (
    <LastInGroup key={n} value={n === all.length - 1}>
      {child}
    </LastInGroup>
  ));
  return <View style={{ marginHorizontal: MARGIN, backgroundColor: c.surface, borderRadius: GROUP_RADIUS, borderCurve: 'continuous', overflow: 'hidden' }}>{rows}</View>;
}

type Tone = 'ink' | 'accent' | 'danger';

function inkOf(c: Palette, tone: Tone): string {
  return tone === 'accent' ? c.accentText : tone === 'danger' ? c.danger : c.ink;
}

/** iOS's row. */
export function Cell({
  title,
  accessibilityLabel,
  busy = false,
  disabled = busy,
  sub,
  leading,
  trailing,
  tone = 'ink',
  strong = false,
  ownsFocus = false,
  expanded,
  onPress,
}: {
  title?: string;
  accessibilityLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  strong?: boolean;
  sub?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  tone?: Tone;
  /** The trailing control takes its own accessibility focus, so the row does not swallow it (a SwiftUI Toggle). */
  ownsFocus?: boolean;
  /** Whether the choices under the row are open, for a row that discloses some. */
  expanded?: boolean;
  onPress?: () => void;
}) {
  const { c } = useTokens();
  const last = useContext(LastInGroup);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress || disabled}
      accessible={ownsFocus ? false : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={onPress ? { busy, disabled, expanded } : undefined}
      accessibilityRole={onPress ? 'button' : undefined}
      unstable_pressDelay={SCROLL_PRESS_DELAY_MS}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingLeft: INSET, backgroundColor: pressed ? PRESS_FLASH : undefined })}
    >
      {leading ? <View style={{ marginRight: strong ? 16 : 12 }}>{leading}</View> : null}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingRight: INSET }}>
        {!last ? <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: c.border }} /> : null}
        <View style={{ flex: 1, gap: 2, paddingVertical: ROW_PAD }}>
          {title ? <Type style={{ fontSize: strong ? 18 : TITLE, lineHeight: 22, fontWeight: strong ? '600' : '400', color: inkOf(c, tone) }}>{title}</Type> : null}
          {typeof sub === 'string' ? <Type style={{ ...TILE_SUB, color: c.sub }}>{sub}</Type> : sub}
        </View>
        {busy ? <ActivityIndicator size="small" /> : trailing}
      </View>
    </Pressable>
  );
}

/** Android's tile, one row of a Group. */
export function Tile({ children }: { children: ReactNode }) {
  const { c } = useTokens();
  return <View style={{ backgroundColor: c.surface, borderRadius: INNER_RADIUS, overflow: 'hidden' }}>{children}</View>;
}

/** A tile's padding above and below its words. */
export const TILE_PAD = 12;
export const TILE_ROW = { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingHorizontal: INSET, paddingVertical: TILE_PAD } as const;
const TILE_TITLE = { fontSize: 16, lineHeight: 24 } as const;
export const TILE_SUB = { fontSize: FOOT_SIZE, lineHeight: FOOT_LINE } as const;

/** Android's pressable tile: `busy` holds a spinner in the trailing glyph's place, and `children` are press targets of their own under the row. */
export function TileRow({
  title,
  accessibilityLabel,
  strong = false,
  sub,
  leading,
  trailing,
  tone = 'ink',
  checked,
  expanded,
  busy = false,
  disabled = busy,
  onPress,
  children,
}: {
  title: string;
  accessibilityLabel?: string;
  strong?: boolean;
  sub?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  tone?: Tone;
  /** Makes the whole row one switch. */
  checked?: boolean;
  expanded?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children?: ReactNode;
}) {
  const { c } = useTokens();
  return (
    <Tile>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole={checked === undefined ? 'button' : 'switch'}
        accessibilityState={checked === undefined ? { disabled, busy, expanded } : { checked }}
        // React Native adds Expand or Collapse from the state, but the action only reaches a handler if named here.
        accessibilityActions={expanded === undefined ? undefined : [{ name: expanded ? 'collapse' : 'expand' }]}
        onAccessibilityAction={expanded === undefined ? undefined : onPress}
        android_ripple={{ color: c.track }}
        unstable_pressDelay={SCROLL_PRESS_DELAY_MS}
        style={TILE_ROW}
      >
        {leading}
        <View style={{ flex: 1, gap: 2 }}>
          <Type style={{ ...TILE_TITLE, ...(strong ? { fontSize: 18, fontWeight: '600' } as const : {}), color: inkOf(c, tone) }}>{title}</Type>
          {sub ? <Type style={{ ...TILE_SUB, color: c.sub }}>{sub}</Type> : null}
        </View>
        {busy ? <ActivityIndicator size={24} color={c.accent} /> : trailing}
      </Pressable>
      {children}
    </Tile>
  );
}

const ICON_SIZE = ios ? 22 : 24;

export function SettingsLeading({ children }: { children: ReactNode }) {
  return <View aria-hidden style={{ width: ICON_SIZE, alignItems: 'center' }}>{children}</View>;
}

export function SettingsIcon({ name, danger }: { name?: GlyphName; danger?: boolean }) {
  const { c } = useTokens();
  return (
    <SettingsLeading>
      {name ? <Glyph name={name} size={ICON_SIZE} colour={danger ? c.danger : c.sub} weight="regular" /> : null}
    </SettingsLeading>
  );
}

export function SettingsRow({ icon, title, sub, tone, trailing, busy, disabled, onPress }: {
  icon?: GlyphName; title: string; sub?: string; tone?: Tone; trailing?: ReactNode; busy?: boolean; disabled?: boolean; onPress: () => void;
}) {
  const leading = <SettingsIcon name={icon} danger={tone === 'danger'} />;
  const row = { leading, title, sub, tone };
  if (!ios) return <TileRow {...row} trailing={trailing} busy={busy} disabled={disabled} onPress={onPress} />;
  return <Cell {...row} trailing={trailing} busy={busy} disabled={disabled} onPress={onPress} />;
}

/** The native Toggle owns focus on iOS. Android makes the whole tile the switch. */
export function SwitchCell({ icon, title, value, onChange, sub, children }: {
  icon: GlyphName; title: string; value: boolean; onChange: (value: boolean) => void; sub?: string; children?: ReactNode;
}) {
  const leading = <SettingsIcon name={icon} />;
  const control = <NativeSwitch value={value} onChange={onChange} label={title} />;
  if (ios) return <Cell leading={leading} title={title} sub={sub} trailing={control} ownsFocus />;
  return <TileRow leading={leading} title={title} sub={sub} trailing={control} checked={value} onPress={() => onChange(!value)}>{children}</TileRow>;
}

/** Android's filled button across a tile, under its words. */
export function TileButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      android_ripple={ripple(c.onAccent)}
      style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center', marginHorizontal: INSET, marginTop: 4, marginBottom: INSET, paddingHorizontal: 24, paddingVertical: 8, borderRadius: 24, overflow: 'hidden', backgroundColor: c.accentText }}
    >
      <Type style={{ ...TILE_SUB, fontWeight: '500', textAlign: 'center', color: c.onAccent }}>{label}</Type>
    </Pressable>
  );
}
