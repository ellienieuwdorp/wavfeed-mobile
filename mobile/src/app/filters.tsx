/**
 * The Filters sheet (R5 count option C, the round-four flow and Number and icon boards): the
 * bar, the people group, then the tags. On iOS the bar holds Clear, "Filters" over the live count, and Done, on the
 * grouped sheet's own greys; on Android "Filters" and the count, then Clear as a Material text button at the row's end, a tap outside, a drag down or back closing it. The people group is the people glyph, "Bought by people you follow" and its switch, and under it
 * "At least [−] 2 [+] people" with the Releases that minimum alone keeps in the tag counts' column.
 * The tags follow, highest count first, counted after the people filter, places left out; the first few
 * show, any chosen one among them, then "Show all 34"; the search narrows them by name. Every change is written at
 * once and counted here, and the list behind follows each tap (see state/releaseFilter.ts); no change is counted. It opens with nothing chosen the first time, and Clear goes back there on both platforms. Each tag leads with its checkbox (TagMark).
 */
import { router } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Platform, PlatformColor, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { SearchField, SheetPress, Stepper, TAG_MARK, TagMark } from '@/components/filter/Controls';
import { useArmWhileOpen } from '@/components/filter/FilterEase';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { clampMinimum, filterNewReleases, PEOPLE_MAX, PEOPLE_MIN, shownTags, type TagCount } from '@/domain/releaseFilter';
import { isActive, NOTHING_CHOSEN, toReleaseFilter, withTag } from '@/state/filterSettings';
import { useReleaseFilter } from '@/state/releaseFilter';
import { useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
/** Tags shown before "Show all": what the full-height boards draw. */
const FIRST_TAGS = ios ? 9 : 8;
/** The counts' column, so the minimum's count and the tags' share one right edge. */
const COUNT_WIDTH = 34;
/**
 * The sheet's rules: 0.5pt, not a hairline, since the medium detent draws the sheet a little under full size, where a
 * one-pixel line can round away to nothing.
 */
const RULE = 0.5;
/** Where an iOS row's text starts, past the row's padding, the mark and the gap; the group's hairlines start here. */
const TEXT_COLUMN = 16 + TAG_MARK + 10;
const NO_TAGS: readonly TagCount[] = [];

export default function Filters() {
  const { c } = useTokens();
  const insets = useSafeAreaInsets();
  const { settings: saved, view, update: change } = useReleaseFilter();
  // The lists behind ease what a tap changes; their cells are armed for it while the sheet is open.
  useArmWhileOpen();
  // Counted here from the settings just tapped, so the counts move in the same frame as the control.
  const filtered = useMemo(() => (view === null ? null : filterNewReleases(view, toReleaseFilter(saved))), [view, saved]);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const settings = saved ?? NOTHING_CHOSEN;
  // Clear goes back to NOTHING_CHOSEN, so a minimum held away from its 2 is something to clear, the switch off or on.
  const clearable = isActive(settings) || settings.people.min !== NOTHING_CHOSEN.people.min;
  // Each change applies to the settings held when it lands, so two taps inside one render both count: a tap on a tag
  // flips what is held, not what the last render drew.
  const toggleTag = useCallback((name: string) => change((held) => withTag(held, name, !held.tags.includes(name))), [change]);
  const min = settings.people.min;
  const tags = filtered?.tags ?? NO_TAGS;
  const byMinimum = filtered?.byMinimum.find((m) => m.min === min)?.count ?? 0;
  const shown = useMemo(() => shownTags(tags, settings.tags, query, all ? Infinity : FIRST_TAGS), [tags, settings.tags, query, all]);
  const more = useMemo(() => {
    if (all || query.trim() !== '') return false;
    const listed = new Set(shown);
    return tags.some((tag) => !listed.has(tag));
  }, [all, query, shown, tags]);
  // The rows the list draws, each knowing whether it is ticked and where it sits in the group; FlatList mounts the
  // ones on screen, so "Show all" costs the rows it shows and not the hundreds a large store holds.
  const rows = useMemo(
    () => shown.map((tag, n): TagItem => ({ ...tag, on: settings.tags.includes(tag.normName), first: n === 0, last: n === shown.length - 1 && !more, onToggle: toggleTag })),
    [shown, settings.tags, more, toggleTag],
  );
  const count = copy.filter.count(filtered?.matching ?? 0);

  const cell = ios ? PlatformColor('secondarySystemGroupedBackground') : undefined;
  const group = ios ? { backgroundColor: cell, borderRadius: 12, borderCurve: 'continuous' as const, overflow: 'hidden' as const } : {};
  const rule = (inset: number) => (ios ? <View style={{ height: RULE, marginLeft: inset, backgroundColor: c.border }} /> : null);

  const setPeople = (on: boolean) => change((held) => ({ people: { ...held.people, on }, tags: held.tags }));

  // react-native-screens sizes an iOS sheet's ScrollView, here the FlatList's, to the sheet less the one view above it,
  // so the bar is that view, kept unflattened, and the sheet's ground is the screen's own (contentStyle in app/_layout.tsx).
  return (
    <>
      {ios ? (
        <View collapsable={false} style={{ height: 62, paddingTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }}>
          {/* Below the bar's top padding, as Clear and Done are, and never the target of a tap meant for them. */}
          <View
            accessible
            accessibilityRole="header"
            pointerEvents="none"
            style={{ position: 'absolute', top: 10, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}
          >
            <Type scale="head" style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{copy.filter.title}</Type>
            <Type scale="head" style={{ fontSize: 12, lineHeight: 14, color: c.sub, fontVariant: ['tabular-nums'] }}>{count}</Type>
          </View>
          <BarButton label={copy.filter.clearAll} disabled={!clearable} onPress={() => change(NOTHING_CHOSEN)} />
          <BarButton label={copy.filter.done} bold onPress={() => router.back()} />
        </View>
      ) : (
        <View collapsable={false}>
          <View style={{ alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: c.sub, opacity: 0.5, marginTop: 22 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10, paddingLeft: 24, paddingRight: 12 }}>
            <View accessible accessibilityRole="header" style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12 }}>
              <Type scale="head" style={{ fontSize: 24, lineHeight: 32, color: c.ink }}>{copy.filter.title}</Type>
              <Type scale="head" style={{ fontSize: 14, color: c.sub, fontVariant: ['tabular-nums'] }}>{count}</Type>
            </View>
            <TextButton label={copy.filter.clearAll} disabled={!clearable} onPress={() => change(NOTHING_CHOSEN)} />
          </View>
        </View>
      )}
      <FlatList
        data={rows}
        keyExtractor={keyOf}
        renderItem={renderTag}
        initialNumToRender={FIRST_TAGS + 4}
        maxToRenderPerBatch={12}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: ios ? 6 : 12, paddingBottom: 24 + insets.bottom }}
        ListHeaderComponent={
          <>
            <View style={group}>
              <Row onPress={() => change((held) => ({ people: { ...held.people, on: !held.people.on }, tags: held.tags }))} role="switch" checked={settings.people.on} ownsFocus={ios}>
                <Glyph name="people" size={ios ? TAG_MARK : 24} colour={c.accent} weight="regular" />
                <Type style={{ flex: 1, fontSize: ios ? 17 : 16, color: c.ink }}>{copy.filter.people}</Type>
                <NativeSwitch value={settings.people.on} onChange={setPeople} label={copy.filter.people} />
              </Row>
              {rule(TEXT_COLUMN)}
              <View
                accessible={false}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: ios ? 6 : 8, paddingHorizontal: ios ? 16 : 8, opacity: settings.people.on ? 1 : 0.6 }}
              >
                <Type style={{ fontSize: ios ? 17 : 16, lineHeight: 22, color: c.ink }} importantForAccessibility="no" accessibilityElementsHidden>
                  {copy.filter.atLeast}
                </Type>
                <Stepper value={min} min={PEOPLE_MIN} max={PEOPLE_MAX} spoken={copy.filter.minimum} onStep={(by) => change((held) => ({ people: { on: true, min: clampMinimum(held.people.min + by) }, tags: held.tags }))} />
                <Type numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flex: 1, fontSize: ios ? 17 : 16, lineHeight: 22, color: c.ink }} importantForAccessibility="no" accessibilityElementsHidden>
                  {copy.filter.peopleWord(min)}
                </Type>
                <Type style={{ minWidth: COUNT_WIDTH, textAlign: 'right', fontSize: ios ? 17 : 14, color: c.sub, fontVariant: ['tabular-nums'] }} accessibilityLabel={copy.filter.count(byMinimum)}>
                  {byMinimum}
                </Type>
              </View>
            </View>
            {ios ? null : <View style={{ height: 1, backgroundColor: c.border, margin: 8 }} />}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: ios ? 16 : 8, paddingTop: ios ? 22 : 12, paddingBottom: ios ? 7 : 8 }}>
              <Type scale="head" accessibilityRole="header" style={ios ? { fontSize: 13, color: c.sub, textTransform: 'uppercase' } : { fontSize: 14, fontWeight: '500', color: c.sub }}>
                {copy.filter.tags}
              </Type>
              <Type scale="head" style={{ fontSize: ios ? 13 : 14, color: c.sub }}>{copy.filter.anyOf}</Type>
            </View>
            <View style={{ marginBottom: ios ? 12 : 16, marginHorizontal: ios ? 0 : 8 }}>
              <SearchField value={query} onChange={setQuery} placeholder={copy.filter.search(tags.length)} />
            </View>
            {shown.length === 0 && tags.length > 0 ? (
              <View style={group}>
                <Type style={{ fontSize: ios ? 17 : 16, color: c.sub, paddingHorizontal: ios ? 16 : 8, paddingVertical: 12 }}>{copy.filter.noTags}</Type>
              </View>
            ) : null}
          </>
        }
        ListFooterComponent={
          more ? (
            <View style={ios ? { ...group, borderTopLeftRadius: 0, borderTopRightRadius: 0 } : undefined}>
              {rule(TEXT_COLUMN)}
              <SheetPress
                onPress={() => setAll(true)}
                accessibilityRole="button"
                style={{ minHeight: ios ? 44 : 40, justifyContent: 'center', paddingHorizontal: ios ? 16 : 8 }}
              >
                <Type style={ios ? { fontSize: 17, color: c.accentText } : { fontSize: 14, fontWeight: '500', color: c.accentText }}>{copy.filter.showAll(tags.length)}</Type>
              </SheetPress>
            </View>
          ) : undefined
        }
      />
    </>
  );
}

/** A bar button; disabled, its label is tertiaryLabel, the light grey UIKit draws a disabled bar button in. */
function BarButton({ label, bold = false, disabled = false, onPress }: { label: string; bold?: boolean; disabled?: boolean; onPress: () => void }) {
  const { c } = useTokens();
  return (
    <SheetPress
      feedback="dim"
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={{ paddingVertical: 6 }}
    >
      <Type scale="head" style={{ fontSize: 17, fontWeight: bold ? '600' : '400', color: disabled ? PlatformColor('tertiaryLabel') : c.accentText }}>{label}</Type>
    </SheetPress>
  );
}

/**
 * Material 3's text button, the label in the accent, its ripple a pill the 48 height of its target; disabled, the label
 * is the on-surface ink at Material's 38%.
 */
function TextButton({ label, disabled = false, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  const { c } = useTokens();
  return (
    <View style={{ borderRadius: 24, overflow: 'hidden' }}>
      <SheetPress
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        style={{ minHeight: 48, paddingHorizontal: 12, justifyContent: 'center' }}
      >
        <Type scale="head" style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', letterSpacing: 0.1, color: disabled ? c.ink : c.accentText, opacity: disabled ? 0.38 : 1 }}>{label}</Type>
      </SheetPress>
    </View>
  );
}

type TagItem = TagCount & { readonly on: boolean; readonly first: boolean; readonly last: boolean; readonly onToggle: (normName: string) => void };

const keyOf = (tag: TagItem) => tag.normName;
const renderTag = ({ item }: { item: TagItem }) => (
  <TagRow name={item.name} normName={item.normName} count={item.count} on={item.on} first={item.first} last={item.last} onToggle={item.onToggle} />
);

/**
 * A tag's row, memoised on what it draws, so a tap renders the row it ticks. On iOS each row is its slice of the
 * grouped cell, rounded at the group's top and bottom, and a row after the first draws its hairline over its own top
 * edge, above the press flash, so every slice is exactly the row's height.
 */
const TagRow = memo(function TagRow({
  name,
  normName,
  count,
  on,
  first,
  last,
  onToggle,
}: {
  name: string;
  normName: string;
  count: number;
  on: boolean;
  first: boolean;
  last: boolean;
  onToggle: (normName: string) => void;
}) {
  const { c } = useTokens();
  const toggle = () => onToggle(normName);
  const slice = ios
    ? {
        backgroundColor: PlatformColor('secondarySystemGroupedBackground'),
        borderCurve: 'continuous' as const,
        overflow: 'hidden' as const,
        borderTopLeftRadius: first ? 12 : 0,
        borderTopRightRadius: first ? 12 : 0,
        borderBottomLeftRadius: last ? 12 : 0,
        borderBottomRightRadius: last ? 12 : 0,
      }
    : undefined;
  return (
    <View style={slice}>
      <Row onPress={toggle} role="checkbox" checked={on} minHeight={ios ? 44 : 48} label={`${name}, ${copy.filter.count(count)}`}>
        <TagMark on={on} onChange={toggle} />
        <Type numberOfLines={1} style={{ flex: 1, fontSize: ios ? 17 : 16, color: c.ink }}>
          {name}
        </Type>
        <Type style={{ minWidth: COUNT_WIDTH, textAlign: 'right', fontSize: ios ? 17 : 14, color: c.sub, fontVariant: ['tabular-nums'] }}>{count}</Type>
      </Row>
      {first || !ios ? null : (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: TEXT_COLUMN, right: 0, height: RULE, backgroundColor: c.border }} />
      )}
    </View>
  );
});

/**
 * One row of the sheet: the whole row presses as its control does, so a tap on the words works too. On iOS a SwiftUI
 * Toggle keeps its own focus (`ownsFocus`); otherwise the row is the control a screen reader meets.
 */
function Row({
  children,
  onPress,
  role,
  checked,
  ownsFocus = false,
  minHeight = ios ? 44 : 56,
  label,
}: {
  children: React.ReactNode;
  onPress: () => void;
  role: 'switch' | 'checkbox';
  checked: boolean;
  ownsFocus?: boolean;
  minHeight?: number;
  label?: string;
}) {
  return (
    <SheetPress
      onPress={onPress}
      accessible={!ownsFocus}
      accessibilityRole={ownsFocus ? undefined : role}
      accessibilityState={ownsFocus ? undefined : { checked }}
      accessibilityLabel={ownsFocus ? undefined : label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: ios ? 10 : 16, minHeight, paddingHorizontal: ios ? 16 : 8 }}
    >
      {children}
    </SheetPress>
  );
}
