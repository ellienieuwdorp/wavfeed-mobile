/** Notification intent is separate from system permission. A Friday exception never changes the roundup (ADR-0031). */
import { fridayOptions, nextFriday, roundupTimes } from '../calendar';
import { selected, type Preferences } from '../types';
import { words } from './copy';

export function summary(p: Preferences, permission: 'granted' | 'denied' | 'unavailable' | 'undetermined') {
  if (permission === 'unavailable') return words.unavailable;
  if (permission === 'denied') return words.denied;
  if (!selected(p)) return words.off;
  return permission === 'granted' ? words.on : words.pending;
}

export function fridayChoices(now: Date, p: Preferences) {
  const [event] = roundupTimes({ ...p, frequency: 'off', fridaySince: p.fridaySince || now.getTime() }, now);
  if (!event) return { at: null, options: [] };
  const at = new Date(event.at);
  // After this month's delivery, options for the remaining hours belong to an event already sent.
  const cursor = new Date(Math.max(now.getTime(), Date.parse(event.friday + 'T00:00:00Z') - 1));
  const usual = nextFriday(cursor, p.minute, null);
  const fits = usual?.getDay() === 5 && usual.getHours() * 60 + usual.getMinutes() === p.minute;
  const options = !fits || p.fridayMinute !== null ? fridayOptions(cursor) : [];
  return { at, options };
}
