/** Local wall-clock cutoffs and the announced Pacific windows for Bandcamp Friday (ADR-0031). */
import { addDays } from '@/lib/dates';
import { DAY_MS } from '@/lib/time';

import type { Preferences } from './types';

// Refresh from https://daily.bandcamp.com/features/bandcamp-fridays when Bandcamp announces dates.
// Each instant is midnight in America/Los_Angeles. The following midnight is 24 hours later on these dates.
const fridays = [
  '2026-12-04T08:00:00Z',
  '2027-02-05T08:00:00Z',
  '2027-03-05T08:00:00Z',
  '2027-05-07T07:00:00Z',
  '2027-08-06T07:00:00Z',
  '2027-09-03T07:00:00Z',
  '2027-10-01T07:00:00Z',
  '2027-11-05T07:00:00Z',
  '2027-12-03T08:00:00Z',
].map((iso) => ({ day: iso.slice(0, 10), start: Date.parse(iso) }));

const presets = [600, 840, 1080];

// Local Date resolves a gap by advancing through it and a repeat to its earlier occurrence.
function atMinute(day: Date, minute: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minute);
}

export function afterQuietHours(now: Date): Date {
  if (now.getHours() < 8) return atMinute(now, 480);
  if (now.getHours() >= 23) return atMinute(addDays(now, 1), 480);
  return now;
}

function slots(start: number, after: number, minutes: readonly number[]) {
  const first = new Date(start);
  return [first, addDays(first, 1)].flatMap((date) =>
    minutes.map((minute) => ({ minute, at: atMinute(date, minute) })),
  ).filter(({ at }) => at.getTime() >= start && at.getTime() < start + DAY_MS && at.getTime() > after);
}

export function fridayOptions(now: Date, event?: string | null): readonly { minute: number; at: Date }[] {
  for (const { start, day } of fridays) {
    if (event && day !== event) continue;
    if (start + DAY_MS <= now.getTime()) continue;
    const options = slots(start, now.getTime(), presets);
    if (options.length) return options;
  }
  return [];
}

function events(minute: number, alternate: number | null, since: number) {
  return fridays.flatMap(({ start, day }) => {
    // Resolve against opt-in, not each wake. An explicit clock time can land on the adjacent local day.
    const preferred = slots(start, since, [alternate ?? minute])[0];
    const at = alternate !== null || preferred?.at.getDay() === 5
      ? preferred?.at
      : slots(start, since, presets)[0]?.at ?? preferred?.at;
    return at ? [{ day, at }] : [];
  });
}

export function nextFriday(now: Date, minute: number, alternate: number | null): Date | null {
  return events(minute, alternate, now.getTime())[0]?.at ?? null;
}

function localDay(date: Date) {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString().slice(0, 10);
}

type Cutoff = { id: string; at: number; from: number | null; friday: string | null };

export function roundupTimes(prefs: Preferences, now: Date): readonly Cutoff[] {
  const cutoffs: Cutoff[] = [];
  const since = prefs.fridaySince ?? prefs.since;
  const dates = prefs.friday ? events(600, prefs.fridayMinute, since) : [];
  if (prefs.frequency !== 'off') {
    const step = prefs.frequency === 'daily' ? 1 : 7;
    // A weekly Friday belongs to the named event even when its local delivery falls on Saturday.
    // Other digests combine on the local delivery day. Keep past boundaries stable across wakes.
    const byName = step === 7 && prefs.weekday === 5;
    const schedule = new Map(dates.map((event) => [byName ? event.day : localDay(event.at), event]));
    const slot = (date: Date) => {
      const day = localDay(date);
      const at = atMinute(date, prefs.minute).getTime();
      const event = schedule.get(day);
      if (event && at > since && event.at.getTime() > prefs.since) {
        return { id: `friday:${event.day}`, at: event.at.getTime(), friday: event.day };
      }
      return { id: `roundup:${day}`, at, friday: null };
    };
    let offset = (prefs.weekday - now.getDay() + 7) % step - step;
    let previous = slot(addDays(now, offset - step)).at;
    while (cutoffs.length < 14 / step) {
      const current = slot(addDays(now, offset));
      if (current.at > now.getTime()) cutoffs.push({ ...current, from: Math.max(previous, prefs.since) });
      previous = current.at;
      offset += step;
    }
  }
  const event = dates.find(({ at }) => at > now);
  if (event && !cutoffs.some((item) => item.friday === event.day)) {
    cutoffs.push({ id: `friday:${event.day}`, at: event.at.getTime(), friday: event.day, from: null });
  }
  return cutoffs.sort((a, b) => a.at - b.at);
}
