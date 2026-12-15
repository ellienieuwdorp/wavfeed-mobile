/** Keep the local weekday explicit and limit each time column to the announced window (ADR-0031). */
import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, type ScrollViewInstance, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/Glyph';
import { Segmented } from '@/components/Segmented';
import { Type } from '@/components/Type';
import { WideButton } from '@/components/WideButton';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { fridayChoices, suggestedMinute, type FridayWindow } from '../calendar';
import type { Preferences } from '../types';
import { weekday, words } from './copy';
import { useCalendar } from './format';

const ios = Platform.OS === 'ios';

function Column({ label, low, high, value, format, choose }: {
  label: string; low: number; high: number; value: number; format: (n: number) => string; choose: (n: number) => void;
}) {
  const { c, dark } = useTokens();
  const scroll = useRef<ScrollViewInstance>(null);
  const items = Array.from({ length: high - low + 1 }, (_, index) => low + index);
  if (ios) return (
    <Host style={{ flex: 1, height: 216 }} colorScheme={dark ? 'dark' : 'light'} alignment="center">
      <Picker label={label} selection={value} onSelectionChange={choose} modifiers={[pickerStyle('wheel')]}>
        {items.map((n) => <SwiftText key={n} modifiers={[tag(n)]}>{format(n)}</SwiftText>)}
      </Picker>
    </Host>
  );
  return (
    <View style={{ flex: 1, height: 240, backgroundColor: c.raised, borderRadius: 20, overflow: 'hidden' }}>
      <ScrollView ref={scroll} accessibilityRole="radiogroup" accessibilityLabel={label} nestedScrollEnabled
        onContentSizeChange={() => scroll.current?.scrollTo({ y: Math.max(0, value - low - 2) * 48, animated: false })}>
        {items.map((n) => (
          <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: n === value }}
            accessibilityLabel={`${label} ${format(n)}`} onPress={() => choose(n)} android_ripple={ripple(c.track)}
            style={{ height: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 20, backgroundColor: value === n ? c.tint : undefined }}>
            <Type scale="head" style={{ fontSize: 20, fontWeight: value === n ? '600' : '400', color: value === n ? c.accentText : c.ink }}>{format(n)}</Type>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function FridayTime({ ranges, at, close, save }: {
  ranges: FridayWindow[]; at: Date; close: () => void; save: (day: number, minute: number) => void;
}) {
  const { c } = useTokens();
  const insets = useSafeAreaInsets();
  const { timeLabel, hourLabel, hours24 } = useCalendar();
  const [day, chooseDay] = useState(at.getDay());
  const [times, setTimes] = useState<Record<number, number>>({ [day]: at.getHours() * 60 + at.getMinutes() });
  const range = ranges.find((r) => r.day === day);
  if (!range) return null;
  const minute = times[day] ?? suggestedMinute(range);
  const hour = Math.floor(minute / 60);
  const choose = (n: number) => setTimes((old) => ({ ...old, [day]: Math.max(range.first, Math.min(n, range.last)) }));
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.38)', paddingTop: insets.top }}>
        <Pressable accessible={false} onPress={close} style={{ position: 'absolute', inset: 0 }} />
        <View style={{ width: '100%', maxWidth: 520, maxHeight: '100%', backgroundColor: c.surface, borderTopLeftRadius: 32, borderTopRightRadius: 32 }}>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: insets.bottom + 16, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Type accessibilityRole="header" scale="head" style={{ flex: 1, fontSize: 22, fontWeight: '600', color: c.ink }}>{words.friday}</Type>
              <Pressable onPress={close} accessibilityLabel={words.dismiss} accessibilityRole="button"
                style={{ width: 48, height: 48, marginRight: -10, justifyContent: 'center', alignItems: 'center' }}>
                <Glyph name="dismiss" size={20} colour={c.sub} />
              </Pressable>
            </View>
            {ranges.length > 1 ? <Segmented compact value={String(day)} onChange={(key) => chooseDay(Number(key))}
              segments={ranges.map((r) => ({ key: String(r.day), label: weekday(r.day) }))} /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 }}>
              <Type style={{ fontSize: 16, color: c.ink }}>{words.timing}</Type>
              <Type style={{ fontSize: 16, color: c.sub }}>{timeLabel(range.first)} – {timeLabel(range.last)}</Type>
            </View>
            {!ios ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {[words.hour, words.minute].map((label) => (
                  <Type key={label} style={{ flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '500', color: c.sub }}>{label}</Type>
                ))}
              </View>
            ) : null}
            <View key={day} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Column label={words.hour} low={Math.floor(range.first / 60)} high={Math.floor(range.last / 60)}
                value={hour} format={hourLabel} choose={(h) => choose(h * 60 + minute % 60)} />
              {ios && hours24 ? <Type style={{ fontSize: 24, fontWeight: '600', color: c.ink }}>:</Type> : null}
              <Column label={words.minute} low={Math.max(0, range.first - hour * 60)} high={Math.min(59, range.last - hour * 60)}
                value={minute % 60} format={(n) => String(n).padStart(2, '0')} choose={(m) => choose(hour * 60 + m)} />
            </View>
            <WideButton kind="filled" label={words.setTime(weekday(day), timeLabel(minute))} onPress={() => save(day, minute)} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function Friday({ p, now, change }: { p: Preferences; now: Date; change: (patch: Partial<Preferences>) => void }) {
  const { c } = useTokens();
  const { timeLabel } = useCalendar();
  const [open, setOpen] = useState(false);
  const event = fridayChoices(now, p);
  if (!event) return <Type style={{ color: c.sub }}>{words.waiting}</Type>;
  const { at, ranges } = event;
  const time = timeLabel(at.getHours() * 60 + at.getMinutes());
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 }}>
      <Type style={{ flex: 1, color: c.ink, fontSize: 16 }}>{words.everyFriday}</Type>
      <Pressable accessibilityRole="button" accessibilityLabel={words.timing} accessibilityValue={{ text: `${weekday(at.getDay())} ${time}` }}
        onPress={() => setOpen(true)} hitSlop={{ top: 6, bottom: 6 }} android_ripple={ripple(c.track)}
        style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, overflow: 'hidden',
          backgroundColor: ios ? c.track : c.tint, opacity: pressedOpacity(pressed) })}>
        <Type style={{ fontWeight: '500', color: ios ? c.ink : c.accentText, fontSize: 16 }}>{weekday(at.getDay(), 'short')} {time}</Type>
      </Pressable>
      {open && p.friday ? <FridayTime key={event.day} ranges={ranges} at={at} close={() => setOpen(false)}
        save={(fridayDay, fridayMinute) => { setOpen(false); change({ fridayDay, fridayMinute }); }} /> : null}
    </View>
  );
}
