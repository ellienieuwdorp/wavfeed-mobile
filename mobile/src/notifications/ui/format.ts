/** Use the iPhone's region override for the same clock as its native time picker. */
import { useCalendars } from 'expo-localization';
import { Platform, Settings } from 'react-native';

import { clock } from './copy';

function regionLocale() {
  if (Platform.OS !== 'ios') return;
  const raw: unknown = Settings.get('AppleLocale');
  if (typeof raw !== 'string') return;
  const region = /[@;]rg=([a-z]{2})zzzz/i.exec(raw)?.[1];
  const language = /^([a-z]{2,3})[_-]/i.exec(raw)?.[1];
  if (language && region) return `${language}-${region}`;
}

const locale = regionLocale();
export function useCalendar() {
  const calendar = useCalendars().at(0);
  const hours24 = calendar?.uses24hourClock ?? !new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12;
  const first = (calendar?.firstWeekday ?? 2) - 1;
  const hourLabel = (hour: number) => new Date(2024, 0, 1, hour).toLocaleTimeString(locale, {
    hour: hours24 ? '2-digit' : 'numeric', hourCycle: hours24 ? 'h23' : 'h12',
  });
  return { hours24, first, hourLabel, timeLabel: (minute: number) => clock(minute, locale, hours24) };
}
