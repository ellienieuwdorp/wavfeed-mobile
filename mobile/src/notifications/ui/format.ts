/** Use the iPhone's region override for the same clock as its native time picker. */
import { Platform, Settings } from 'react-native';

import { clock, occurrence } from './copy';

function regionLocale() {
  if (Platform.OS !== 'ios') return;
  const raw: unknown = Settings.get('AppleLocale');
  if (typeof raw !== 'string') return;
  const region = /[@;]rg=([a-z]{2})zzzz/i.exec(raw)?.[1];
  const language = /^([a-z]{2,3})[_-]/i.exec(raw)?.[1];
  if (language && region) return `${language}-${region}`;
}

const locale = regionLocale();
export const timeLabel = (minute: number) => clock(minute, locale);
export const nextLabel = (at: Date) => occurrence(at, locale);
