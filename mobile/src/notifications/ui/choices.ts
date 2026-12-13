/** Notification intent is separate from system permission. Event times leave the regular digest preference intact (ADR-0031). */
import { fridayOptions, roundupTimes } from '../calendar';
import { selected, type Preferences } from '../types';
import { words } from './copy';

export function summary(p: Preferences, permission: 'granted' | 'denied' | 'unavailable' | 'undetermined') {
  if (permission === 'unavailable') return words.unavailable;
  if (permission === 'denied') return words.denied;
  if (!selected(p)) return words.off;
  return permission === 'granted' ? words.on : words.pending;
}

export function fridayChoices(now: Date, p: Preferences) {
  const [event] = roundupTimes({ ...p, frequency: 'off', friday: true, fridaySince: (p.friday && p.fridaySince) || now.getTime() }, now);
  if (!event) return { at: null, options: [] };
  const at = new Date(event.at);
  // The chosen event can be a later month even with time left in this month's window.
  return { at, options: fridayOptions(now, event.friday) };
}
