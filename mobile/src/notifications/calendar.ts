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

export function fridayOptions(now: Date): readonly { minute: number; at: Date; label: string }[] {
  for (const { start } of fridays) {
    if (start + DAY_MS <= now.getTime()) continue;
    const options = slots(start, now.getTime(), presets);
    if (options.length) return options.map(({ minute, at }) => ({
      minute, at, label: at.toLocaleString(undefined, {
        weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      }),
    }));
  }
  return [];
}

function fridayOccurrence(now: Date, minute: number, alternate: number | null, since: number) {
  for (const { start, day } of fridays) {
    if (start + DAY_MS <= now.getTime()) continue;
    // Choose once relative to opt-in. A wake after delivery must not pick a second slot later that day.
    const preferred = slots(start, since, [alternate ?? minute])[0];
    const at = preferred && (alternate !== null || preferred.at.getDay() === 5)
      ? preferred.at
      : slots(start, since, presets)[0]?.at ?? preferred?.at;
    if (at && at > now) return { day, at };
  }
  return null;
}

export function nextFriday(now: Date, minute: number, alternate: number | null): Date | null {
  return fridayOccurrence(now, minute, alternate, now.getTime())?.at ?? null;
}

type Cutoff = { id: string; at: number; from: number | null; friday: string | null };

export function roundupTimes(prefs: Preferences, now: Date): readonly Cutoff[] {
  const cutoffs: Cutoff[] = [];
  if (prefs.frequency !== 'off') {
    const step = prefs.frequency === 'daily' ? 1 : 7;
    let offset = (prefs.weekday - now.getDay() + 7) % step;
    if (atMinute(addDays(now, offset), prefs.minute) <= now) offset += step;
    for (let i = 0; i < 14; i += step) {
      const date = addDays(now, offset + i);
      const at = atMinute(date, prefs.minute).getTime();
      const previous = atMinute(addDays(date, -step), prefs.minute).getTime();
      const localDay = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString().slice(0, 10);
      cutoffs.push({ id: `roundup:${localDay}`, at, from: Math.max(previous, prefs.since), friday: null });
    }
  }
  const event = prefs.friday && fridayOccurrence(now, prefs.minute, prefs.fridayMinute, prefs.fridaySince ?? prefs.since);
  if (event) {
    const at = event.at.getTime();
    const id = `friday:${event.day}`;
    const match = cutoffs.find((cutoff) => cutoff.at === at);
    if (match) {
      match.id = id;
      match.friday = event.day;
    } else {
      cutoffs.push({ id, at, friday: event.day, from: null });
    }
  }
  return cutoffs.sort((a, b) => a.at - b.at);
}
