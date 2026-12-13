/** Each editor commits one choice. Back and the scrim discard its local draft (ADR-0031). */
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/Glyph';
import { Segmented } from '@/components/Segmented';
import { Cell, Group, GroupFoot } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { WideButton } from '@/components/WideButton';
import { useTokens } from '@/theme/tokens';

import { roundupTimes } from '../calendar';
import type { Preferences } from '../types';
import { fridayChoices } from './choices';
import { nextLabel, timeLabel } from './format';
import { timeValue, weekday, words } from './copy';
import { Options, Row } from './Rows';

const ios = Platform.OS === 'ios';
export type Topic = 'wishlist' | 'roundup' | 'friday';

function CustomTime({ minute, choose, title = words.time }: { title?: string; minute: number; choose: (value: number) => void }) {
  const { c, dark } = useTokens();
  const value = timeValue(minute);
  const onValueChange = (_: unknown, date: Date) => choose(date.getHours() * 60 + date.getMinutes());
  return ios ? (
    <Cell title={title} ownsFocus trailing={
      <DateTimePicker
        mode="time" display="compact" value={value} onValueChange={onValueChange}
        accessibilityLabel={title} themeVariant={dark ? 'dark' : 'light'} accentColor={c.accentText}
      />
    } />
  ) : (
    <Row
      title={title} trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Type style={{ fontSize: 16, color: c.accentText }}>{timeLabel(minute)}</Type>
          <Glyph name="history" size={20} colour={c.accentText} />
        </View>
      }
      onPress={() => DateTimePickerAndroid.open({ mode: 'time', value, onValueChange })}
    />
  );
}

type Props = {
  topic: Topic; p: Preferences; now: Date; enabled: boolean;
  save: (patch: Partial<Preferences>) => void; close: () => void;
};

export function Editor({ topic, p, now, enabled, save, close }: Props) {
  const { c, dark } = useTokens();
  const { bottom } = useSafeAreaInsets();
  const [wishlist, setWishlist] = useState(p.wishlist === 'off' ? 'ask' : p.wishlist);
  const [frequency, setFrequency] = useState(p.frequency === 'off' ? 'weekly' : p.frequency);
  const [day, setDay] = useState(p.weekday);
  const [minute, setMinute] = useState(p.minute);
  const [fridayMinute, setFridayMinute] = useState(p.fridayMinute);
  const [days, setDays] = useState(false);
  const ordinary = { frequency, minute, weekday: day };
  const friday = { friday: true, fridayMinute };
  const next = roundupTimes({ ...p, ...ordinary, friday: false }, now)[0];
  const { at, options } = fridayChoices(now, {
    ...p, ...friday, fridaySince: p.friday && p.fridayMinute === fridayMinute ? p.fridaySince : now.getTime(),
  });
  const showDay = options.some((option) => option.at.getDay() !== 5);
  const submit = () => save(topic === 'wishlist' ? { wishlist } : topic === 'roundup' ? ordinary : friday);
  const cancel = () => days ? setDays(false) : close();
  return (
    <Modal transparent animationType="slide" onRequestClose={cancel} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessible={false} onPress={cancel} style={{ position: 'absolute', inset: 0, backgroundColor: '#0005' }} />
        <View accessibilityViewIsModal style={{
          maxHeight: '90%', backgroundColor: dark ? c.bg : c.raised, paddingTop: 24,
          paddingBottom: Math.max(bottom, 16), borderTopLeftRadius: 28, borderTopRightRadius: 28,
        }}>
          <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 16 }}>
            <Type accessibilityRole="header" scale="head"
              style={{ fontSize: ios ? 22 : 24, fontWeight: ios ? '600' : '500', color: c.ink, paddingHorizontal: 24 }}>
              {days ? words.weekday : words[topic]}
            </Type>
            {days ? (
              <Group>
                <Options title={words.weekday} value={frequency === 'daily' ? -1 : day}
                  items={[{ key: -1, label: words.everyDay }, ...[1, 2, 3, 4, 5, 6, 0].map((key) => ({ key, label: weekday(key) }))]}
                  choose={(key) => {
                    if (key !== -1) setDay(key);
                    setFrequency(key === -1 ? 'daily' : 'weekly');
                    setDays(false);
                  }} />
              </Group>
            ) : topic === 'wishlist' ? (
              <>
                <View style={{ marginHorizontal: 16 }}>
                  <Segmented value={wishlist} onChange={setWishlist}
                    segments={[{ key: 'ask', label: words.ask }, { key: 'always', label: words.always }]} />
                </View>
                <GroupFoot text={wishlist === 'ask' ? words.askDetail : words.alwaysDetail} />
              </>
            ) : topic === 'roundup' ? (
              <>
                <Group>
                  <Row title={words.weekday} onPress={() => setDays(true)} trailing={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Type style={{ color: c.accentText, fontSize: 16 }}>{frequency === 'weekly' ? weekday(day) : words.everyDay}</Type>
                      <Glyph name="dropDown" size={16} colour={c.accentText} />
                    </View>
                  } />
                  <CustomTime minute={minute} choose={setMinute} />
                </Group>
                {next ? <GroupFoot text={words.next(nextLabel(new Date(next.at)))} /> : null}
              </>
            ) : at ? (
              <>
                <Group>
                  <Options title={words.friday} value={at.getTime()} items={options.map((o) => ({
                    key: o.at.getTime(), label: (showDay ? weekday(o.at.getDay()) + ' · ' : '') + timeLabel(o.minute),
                  }))} choose={(key) => setFridayMinute(options.find((o) => o.at.getTime() === key)?.minute ?? null)} />
                  <CustomTime title={words.custom} minute={at.getHours() * 60 + at.getMinutes()} choose={setFridayMinute} />
                </Group>
                <GroupFoot text={words.next(nextLabel(at))} />
              </>
            ) : <GroupFoot text={words.waiting} />}
          </ScrollView>
          <View style={{ paddingHorizontal: 16 }}>
            {!days ? <WideButton kind="filled" label={enabled ? words.done : words.enable} onPress={submit} /> : null}
            <WideButton kind="plain" label={words.cancel} onPress={cancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
