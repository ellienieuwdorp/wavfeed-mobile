/** Local wall-clock cutoffs and the announced Pacific windows for Bandcamp Friday (ADR-0031). */
import { addDays } from '@/lib/dates';
import { DAY_MS, MINUTE_MS } from '@/lib/time';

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

export type FridayWindow = { day: number; date: Date; first: number; last: number };

function wallMinute(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

// Split at local midnight. The closing minute belongs to the next Pacific day.
function windows(start: number): FridayWindow[] {
  const beginning = new Date(start);
  const end = new Date(start + DAY_MS - 1);
  const dates = beginning.getDay() === end.getDay() ? [beginning] : [beginning, end];
  return dates.map((date) => ({
    date, day: date.getDay(),
    first: date === beginning ? wallMinute(beginning) : 0,
    last: date.getDay() === end.getDay() ? wallMinute(end) : 1439,
  }));
}

export function suggestedMinute(range: FridayWindow) {
  return presets.find((minute) => minute >= range.first && minute <= range.last) ?? range.first;
}

// Re-evaluate the saved weekday in each window after travel or a seasonal offset change.
// If the requested weekday disappears, fall back to Friday. Never infer Saturday from the hour.
function events(prefs: Preferences, since: number) {
  return fridays.flatMap(({ start, day }) => {
    const ranges = windows(start);
    // A sent event keeps the time it went out, whatever is chosen later.
    if (prefs.reminded?.day === day) {
      const { at } = prefs.reminded;
      return at > since ? [{ day, at: new Date(at), ranges }] : [];
    }
    const range = ranges.find((r) => r.day === (prefs.fridayDay ?? 5)) ?? ranges.find((r) => r.day === 5);
    if (!range) return [];
    let minute = prefs.fridayMinute;
    if (minute === null) {
      // Only a new opt-in can move the default to a later slot. A wake cannot reschedule a delivered event.
      const first = Math.max(range.first, Math.floor((since - atMinute(range.date, 0).getTime()) / MINUTE_MS) + 1);
      if (first > range.last) return [];
      minute = suggestedMinute({ ...range, first });
    }
    const at = atMinute(range.date, Math.min(range.last, Math.max(range.first, minute)));
    return at.getTime() > since && at.getTime() >= start && at.getTime() < start + DAY_MS ? [{ day, at, ranges }] : [];
  });
}

export function fridayChoices(now: Date, p: Preferences) {
  const since = (p.friday && p.fridaySince) || now.getTime();
  return events(p, since).find(({ at }) => at > now);
}

function localDay(date: Date) {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString().slice(0, 10);
}

type Cutoff = { id: string; at: number; from: number | null; friday: string | null };

function optedEvents(prefs: Preferences) {
  return prefs.friday ? events(prefs, prefs.fridaySince ?? prefs.since) : [];
}

/** Digest slots in order from two periods back, so the first has always passed. `at` is the combined time where one applies. */
function digestSlots(prefs: Preferences, now: Date) {
  if (prefs.frequency === 'off') return [];
  const step = prefs.frequency === 'daily' ? 1 : 7;
  const since = prefs.fridaySince ?? prefs.since;
  // A weekly Friday belongs to the named event even when its local delivery falls on Saturday.
  // Other digests combine on the local delivery day. Keep past boundaries stable across wakes.
  const byName = step === 7 && prefs.weekday === 5;
  const schedule = new Map(optedEvents(prefs).map((event) => [byName ? event.day : localDay(event.at), event]));
  const settled = prefs.settled && prefs.settled.until <= now.getTime() ? prefs.settled : null;
  const slot = (date: Date) => {
    const day = localDay(date);
    if (settled && day <= settled.day) return { ...settled, friday: null };
    const at = atMinute(date, prefs.minute).getTime();
    // This slot was still waiting for its Friday event when the Friday choice changed, so nothing covered it.
    const waiting = settled !== null && at <= settled.until;
    const event = schedule.get(day);
    if (event && (waiting || at > since) && event.at.getTime() > prefs.since) {
      return { day, at: event.at.getTime(), friday: event.day };
    }
    return waiting ? { ...settled, friday: null } : { day, at, friday: null };
  };
  const offset = (prefs.weekday - now.getDay() + 7) % step;
  return Array.from({ length: 14 / step + 3 }, (_, i) => slot(addDays(now, offset + (i - 2) * step)));
}

/** The last digest cutoff these choices passed. Later Friday choices cannot rebuild it. */
export function settledDigest(prefs: Preferences, now: number): Preferences['settled'] {
  const last = digestSlots(prefs, new Date(now)).filter(({ at }) => at <= now).at(-1);
  return last ? { day: last.day, at: last.at, until: now } : null;
}

export function roundupTimes(prefs: Preferences, now: Date): readonly Cutoff[] {
  const slots = digestSlots(prefs, now);
  const cutoffs: Cutoff[] = slots.flatMap(({ day, at, friday }, i) => at > now.getTime()
    ? [{ id: friday ? `friday:${friday}` : `roundup:${day}`, at, friday, from: Math.max(slots[i - 1]?.at ?? 0, prefs.since) }]
    : []).slice(0, prefs.frequency === 'daily' ? 14 : 2);
  const event = optedEvents(prefs).find(({ at }) => at > now);
  if (event && !cutoffs.some((item) => item.friday === event.day)) {
    cutoffs.push({ id: `friday:${event.day}`, at: event.at.getTime(), friday: event.day, from: null });
  }
  return cutoffs.sort((a, b) => a.at - b.at);
}

/** Treat each wake inside the freshness window as potentially the last before delivery (ADR-0031). */
export function digestWindow(prefs: Preferences, now: Date) {
  if (prefs.paused) return;
  const next = roundupTimes(prefs, now)[0];
  if (!next) return;
  const minutes = (next.at - now.getTime()) / MINUTE_MS;
  if (minutes > 180) return;
  const priority = minutes <= 15 ? 'final' : minutes <= 60 ? 'urgent' : 'fresh';
  return { priority, at: next.at } as const;
}
