/** Use the iPhone's region override for the same clock as its native time picker. */
import { getCalendars, useCalendars } from 'expo-localization';
import { Platform, Settings } from 'react-native';

import { clock, clockHour } from './copy';

function regionLocale() {
  if (Platform.OS !== 'ios') return;
  const raw: unknown = Settings.get('AppleLocale');
  if (typeof raw !== 'string') return;
  const region = /[@;]rg=([a-z]{2})zzzz/i.exec(raw)?.[1];
  const language = /^([a-z]{2,3})[_-]/i.exec(raw)?.[1];
  if (language && region) return `${language}-${region}`;
}

const locale = regionLocale();
/** Also read for a reminder written while no screen is up. */
export function uses24Hours(calendar = getCalendars().at(0)) {
  return calendar?.uses24hourClock ?? !new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12;
}

export function useCalendar() {
  const calendar = useCalendars().at(0);
  const hours24 = uses24Hours(calendar);
  const first = (calendar?.firstWeekday ?? 2) - 1;
  const hourLabel = (hour: number) => new Date(2024, 0, 1, hour).toLocaleTimeString(locale, clockHour(hours24));
  return { hours24, first, hourLabel, timeLabel: (minute: number) => clock(minute, locale, hours24) };
}
