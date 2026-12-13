/** Setup edits a draft with the same category and schedule controls that Settings saves on each press (ADR-0031). */
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { Cell, Group, GroupFoot, GroupHead, SwitchCell, TileRow, TILE_SUB } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { roundupTimes } from '../calendar';
import type { Preferences } from '../types';
import { fridayChoices } from './choices';
import { clock, occurrence, timeValue, weekday, words } from './copy';

const ios = Platform.OS === 'ios';
const presets = [600, 840, 1080];

export function Row({ title, detail, onPress, trailing }: {
  title: string; detail?: string; onPress: () => void; trailing?: ReactNode;
}) {
  const { c } = useTokens();
  const end = trailing ?? <Glyph name="chevron" size={ios ? 14 : 22} colour={c.sub} />;
  if (!ios) return <TileRow title={title} sub={detail} trailing={end} onPress={onPress} />;
  return <Cell title={title} sub={detail && <Type style={{ ...TILE_SUB, color: c.sub }}>{detail}</Type>} trailing={end} onPress={onPress} />;
}

export function Options<K extends string | number>({ title, items, value, choose, stacked }: {
  title: string; items: readonly { key: K; label: string }[]; value: K; choose: (key: K) => void; stacked?: boolean;
}) {
  const { c } = useTokens();
  return (
    <View accessibilityRole="radiogroup" style={{ backgroundColor: c.surface, padding: 10, flexDirection: stacked ? 'column' : 'row', flexWrap: 'wrap', gap: 6 }}>
      {items.map(({ key, label }) => {
        const on = value === key;
        return (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityLabel={`${title}, ${label}`}
            accessibilityState={{ checked: on }}
            onPress={() => { if (!on) choose(key); }}
            android_ripple={ripple(c.track)}
            style={({ pressed }) => ({
              minHeight: ios ? 44 : 48, paddingVertical: 8, paddingHorizontal: 10, flexGrow: 1, maxWidth: '100%',
              borderRadius: ios ? 14 : 22, overflow: 'hidden', justifyContent: 'center', alignItems: 'center',
              backgroundColor: on ? c.accentText : c.raised, opacity: pressedOpacity(pressed),
            })}
          >
            <Type style={{ fontSize: 15, fontWeight: '500', textAlign: 'center', color: on ? c.onAccent : c.ink }}>{label}</Type>
          </Pressable>
        );
      })}
    </View>
  );
}

type Patch = (patch: Partial<Preferences>) => void;

function Day({ day, change }: { day: number; change: Patch }) {
  const { c } = useTokens();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row title={weekday(day)} onPress={() => setOpen(!open)} trailing={<Glyph name="dropDown" size={18} colour={c.accentText} />} />
      {open ? (
        <Options
          title={words.weekday} value={day}
          items={[1, 2, 3, 4, 5, 6, 0].map((key) => ({ key, label: weekday(key) }))}
          choose={(weekday) => { setOpen(false); change({ weekday }); }}
        />
      ) : null}
    </>
  );
}

function CustomTime({ minute, choose }: { minute: number; choose: (value: number) => void }) {
  const { c, dark } = useTokens();
  const value = timeValue(minute);
  const onValueChange = (_: unknown, date: Date) => choose(date.getHours() * 60 + date.getMinutes());
  return ios ? (
    <Cell title={words.custom} ownsFocus trailing={
      <DateTimePicker
        mode="time" display="compact" value={value} onValueChange={onValueChange}
        accessibilityLabel={words.custom} themeVariant={dark ? 'dark' : 'light'} accentColor={c.accentText}
      />
    } />
  ) : (
    <Row
      title={words.custom} detail={clock(minute)}
      trailing={<Glyph name="history" size={22} colour={c.accentText} />}
      onPress={() => DateTimePickerAndroid.open({ mode: 'time', value, onValueChange })}
    />
  );
}

function Time({ minute, custom, change }: { minute: number; custom: boolean; change: Patch }) {
  const choose = (minute: number) => change({ minute, fridayMinute: null });
  return (
    <>
      <GroupHead label={words.time} />
      <Group>
        <Options title={words.time} value={minute} choose={choose} items={presets.map((key) => ({ key, label: clock(key) }))} />
        {custom ? <CustomTime minute={minute} choose={choose} /> : null}
      </Group>
    </>
  );
}

export function Controls({ p, change, now, setup }: { p: Preferences; change: Patch; now: Date; setup: boolean }) {
  const roundup = p.frequency !== 'off';
  const wishlist = p.wishlist !== 'off';
  const { at, options } = fridayChoices(now, p);
  const next = roundup ? roundupTimes({ ...p, friday: false }, now)[0] : undefined;
  return (
    <>
      <Group gapAbove>
        <SwitchCell title={words.wishlist} sub={words.wishlistDetail} value={wishlist}
          onChange={(on) => change({ wishlist: on ? 'ask' : 'off' })} />
        {wishlist ? (
          <Options title={words.wishlist} items={[{ key: 'ask', label: words.ask }, { key: 'always', label: words.always }]}
            value={p.wishlist} choose={(wishlist) => change({ wishlist })} />
        ) : null}
      </Group>
      {ios ? <GroupFoot text={words.wishlistDetail} /> : null}
      <Group gapAbove>
        <SwitchCell title={words.roundup} sub={words.roundupDetail} value={roundup}
          onChange={(on) => change({ frequency: on ? 'weekly' : 'off' })} />
        {roundup ? (
          <Options title={words.roundup} items={[{ key: 'weekly', label: words.weekly }, { key: 'daily', label: words.daily }]}
            value={p.frequency} choose={(frequency) => change({ frequency })} />
        ) : null}
        {p.frequency === 'weekly' ? <Day day={p.weekday} change={change} /> : null}
      </Group>
      {ios ? <GroupFoot text={words.roundupDetail} /> : null}
      {next ? <GroupFoot text={words.next(occurrence(new Date(next.at)))} /> : null}
      <Group gapAbove>
        <SwitchCell title={words.friday} sub={words.fridayDetail} value={p.friday} onChange={(friday) => change({ friday })} />
        {p.friday && at && options.length ? (
          <Options stacked title={words.alternative} value={at.getTime()}
            items={options.map((o) => ({ key: o.at.getTime(), label: o.label }))}
            choose={(key) => change({ fridayMinute: options.find((o) => o.at.getTime() === key)?.minute ?? null })} />
        ) : null}
        {p.friday && !roundup && !setup && at && options.length ? (
          <CustomTime minute={at.getHours() * 60 + at.getMinutes()} choose={(fridayMinute) => change({ fridayMinute })} />
        ) : null}
      </Group>
      {ios ? <GroupFoot text={words.fridayDetail} /> : null}
      {p.friday ? <GroupFoot text={at ? words.next(occurrence(at)) : words.waiting} /> : null}
      {roundup || (p.friday && at && !options.length) ? <Time minute={p.minute} custom={!setup} change={change} /> : null}
    </>
  );
}
