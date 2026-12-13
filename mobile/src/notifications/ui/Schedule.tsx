/** Compact local times, one repeating weekday and the next announced Friday in the Fan's time zone (ADR-0031). */
import { Host, TimePickerDialog } from '@expo/ui/jetpack-compose';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Segmented } from '@/components/Segmented';
import { Type } from '@/components/Type';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import type { Preferences } from '../types';
import { fridayChoices } from './choices';
import { useCalendar } from './format';
import { timeValue, weekday, words } from './copy';

const ios = Platform.OS === 'ios';
type Schedule = { p: Preferences; change: (patch: Partial<Preferences>) => void };

function Time({ label, localDay, minute, choose }: { label: string; localDay?: string; minute: number; choose: (value: number) => void }) {
  const { c, dark } = useTokens();
  const [open, setOpen] = useState(false);
  const { hours24, timeLabel } = useCalendar();
  const value = timeValue(minute);
  const save = (date: Date) => {
    setOpen(false);
    choose(date.getHours() * 60 + date.getMinutes());
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: ios ? 40 : 48 }}>
      <Type style={{ flex: 1, color: c.ink, fontSize: 16 }}>{label}</Type>
      {localDay ? <Type style={{ color: c.sub, fontSize: 15 }}>{localDay}</Type> : null}
      {ios ? (
        <DateTimePicker mode="time" display="compact" value={value} onValueChange={(_, date) => save(date)}
          accessibilityLabel={label} themeVariant={dark ? 'dark' : 'light'} accentColor={c.accentText} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${words.time}`} accessibilityValue={{ text: timeLabel(minute) }}
          android_ripple={ripple(c.track)} onPress={() => setOpen(true)}
          hitSlop={{ top: 6, bottom: 6 }}
          style={{ minHeight: 36, justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.tint, overflow: 'hidden' }}>
          <Type style={{ color: c.accentText, fontWeight: '500', fontSize: 16 }}>{timeLabel(minute)}</Type>
        </Pressable>
      )}
      {open ? (
        <Host matchContents colorScheme={dark ? 'dark' : 'light'} seedColor={c.accent} style={{ position: 'absolute' }}>
          <TimePickerDialog initialDate={value.toISOString()} onDismissRequest={() => setOpen(false)} onDateSelected={save}
            is24Hour={hours24}
            elementColors={{ containerColor: c.surface, selectorColor: c.accentText, clockDialSelectedContentColor: c.onAccent }} />
        </Host>
      ) : null}
    </View>
  );
}

export function Roundup({ p, frequency, change }: Schedule & { frequency: 'weekly' | 'daily' }) {
  const { c } = useTokens();
  const { first } = useCalendar();
  const daily = frequency === 'daily';
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Type style={{ flexGrow: 1, fontSize: 16, color: c.ink }}>{words.repeat}</Type>
        <View style={{ minWidth: '60%', flexGrow: 1 }}>
          <Segmented compact segments={[{ key: 'weekly', label: words.weekly }, { key: 'daily', label: words.daily }]}
            value={frequency} onChange={(value) => change({ frequency: value })} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', marginHorizontal: -6 }}>
        {Array.from({ length: 7 }, (_, index) => {
          const day = (first + index) % 7;
          const chosen = daily || p.weekday === day;
          return (
            <Pressable key={day} accessibilityRole="button" accessibilityLabel={words.every(weekday(day))}
              accessibilityState={{ selected: chosen }} onPress={() => change({ frequency: 'weekly', weekday: day })}
              style={({ pressed }) => ({
                flex: 1, minHeight: ios ? 44 : 48, justifyContent: 'center', alignItems: 'center', opacity: pressedOpacity(pressed),
              })}>
              <View style={{
                width: '82%', aspectRatio: 1, maxWidth: 38, maxHeight: 38, borderRadius: 40, alignItems: 'center', justifyContent: 'center',
                backgroundColor: chosen ? c.accentText : c.track,
              }}>
                <Type scale="head" style={{ fontWeight: '600', fontSize: 16, color: chosen ? c.onAccent : c.ink }}>{weekday(day, 'narrow')}</Type>
              </View>
            </Pressable>
          );
        })}
      </View>
      <Time label={daily ? words.everyDay : words.every(weekday(p.weekday))} minute={p.minute} choose={(minute) => change({ minute })} />
    </>
  );
}

export function Friday({ p, now, change }: Schedule & { now: Date }) {
  const { c } = useTokens();
  const { timeLabel } = useCalendar();
  const { at, options } = fridayChoices(now, p);
  if (!at) return <Type style={{ color: c.sub }}>{words.waiting}</Type>;
  const spansDays = options.some((slot) => slot.at.getDay() !== at.getDay());
  return (
    <>
      <Time label={words.everyFriday} localDay={at.getDay() === 5 ? undefined : weekday(at.getDay())}
        minute={at.getHours() * 60 + at.getMinutes()} choose={(fridayMinute) => change({ fridayMinute })} />
      {spansDays ? <View style={{ flexDirection: 'row', gap: 6 }}>
        {options.map((slot) => {
          const chosen = at.getTime() === slot.at.getTime();
          return (
            <Pressable key={slot.minute} accessibilityRole="button" accessibilityState={{ selected: chosen }}
              onPress={() => change({ fridayMinute: slot.minute })} android_ripple={ripple(c.track)}
              style={({ pressed }) => ({
                flex: 1, minHeight: ios ? 44 : 48, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed),
                borderRadius: 16, backgroundColor: chosen ? c.tint : c.track, overflow: 'hidden',
              })}>
              <Type style={{ color: chosen ? c.accentText : c.ink, fontSize: 15, textAlign: 'center' }}>
                {slot.at.toLocaleDateString(undefined, { weekday: 'short' })}{' '}{timeLabel(slot.minute)}
              </Type>
            </Pressable>
          );
        })}
      </View> : null}
    </>
  );
}
