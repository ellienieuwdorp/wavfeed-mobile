/** Reminder text and visit labels for the same set of matched Releases (ADR-0031). */
import { releaseDay } from '@/domain/newReleases';
import { isSameDay } from '@/lib/dates';
import { clockHour } from '../ui/copy';

function releases(count: number) {
  return count === 1 ? '1 new release' : `${count} new releases`;
}

function asOf(checked: number, at: number, hours24?: boolean) {
  const date = new Date(checked);
  const time = { ...clockHour(hours24), minute: '2-digit' } as const;
  return isSameDay(date, new Date(at)) ? date.toLocaleTimeString(undefined, time)
    : date.toLocaleString(undefined, { weekday: 'short', ...time });
}

type Summary = {
  weekly: boolean;
  friday: string | null;
  at: number;
  checked: number | null;
  complete: boolean;
  out: number;
  upcoming: number;
  onFriday: number;
  subset: boolean;
  hours24?: boolean;
};

export function roundupCopy({ weekly, friday, at, checked, complete, out, upcoming, onFriday, subset, hours24 }: Summary) {
  const name = friday ? 'Bandcamp Friday' : weekly ? 'Weekly digest' : 'Daily digest';
  const title = friday ? "It's Bandcamp Friday" : name;
  const date = friday ? releaseDay(friday) : new Date(at);
  const label = `${name} · ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  const lines: string[] = [];
  const found = complete ? '' : 'Found ';
  if (onFriday && (!out || (subset && out === onFriday))) {
    lines.push(`${found}${releases(onFriday)} from pages you follow on Friday so far.`);
  } else if (out) {
    if (onFriday && !subset) {
      lines.push(`${releases(out)} in your digest. ${found}${releases(onFriday)} from pages you follow on Friday so far.`);
    } else {
      const including = onFriday ? `, including ${onFriday} on Friday so far` : '';
      lines.push(`${found}${releases(out)} from pages you follow${including}.`);
    }
  }
  if (upcoming) {
    const noun = upcoming === 1 ? 'release' : 'releases';
    lines.push(complete ? `Pages you follow announced ${upcoming} upcoming ${noun}.`
      : `Found ${upcoming} upcoming ${noun} from pages you follow.`);
  }
  if (lines.length && checked !== null) lines.push(`As of ${asOf(checked, at, hours24)}.`);
  if (friday && !onFriday) lines.push('Explore new releases and support your favourite artists.');
  if (!lines.length) lines.push('Check New releases for music from pages you follow.');
  return { title, body: lines.join(' '), label };
}
