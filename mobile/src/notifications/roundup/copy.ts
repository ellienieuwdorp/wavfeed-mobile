/** Reminder text and visit labels for the same set of matched Releases (ADR-0031). */
import { releaseDay } from '@/domain/newReleases';
import { isSameDay } from '@/lib/dates';

function releases(count: number) {
  return count === 1 ? '1 new release' : `${count} new releases`;
}

function asOf(checked: number, at: number) {
  const date = new Date(checked);
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return isSameDay(date, new Date(at)) ? time : date.toLocaleString(undefined, {
    weekday: 'short', hour: 'numeric', minute: '2-digit',
  });
}

type Summary = {
  weekly: boolean;
  friday: string | null;
  at: number;
  checked: number | null;
  out: number;
  upcoming: number;
  onFriday: number;
  subset: boolean;
};

export function roundupCopy({ weekly, friday, at, checked, out, upcoming, onFriday, subset }: Summary) {
  const name = friday ? 'Bandcamp Friday' : weekly ? 'Weekly roundup' : 'Daily roundup';
  const title = friday ? "It's Bandcamp Friday" : name;
  const date = friday ? releaseDay(friday) : new Date(at);
  const label = `${name} · ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  const lines: string[] = [];
  if (onFriday && (!out || (subset && out === onFriday))) {
    lines.push(`${releases(onFriday)} from pages you follow on Friday so far.`);
  } else if (out) {
    if (onFriday && !subset) {
      lines.push(`${releases(out)} in your roundup. Pages you follow have ${onFriday} out on Friday so far.`);
    } else {
      const including = onFriday ? `, including ${onFriday} on Friday so far` : '';
      lines.push(`${releases(out)} from pages you follow${including}.`);
    }
  }
  if (upcoming) {
    const noun = upcoming === 1 ? 'release' : 'releases';
    lines.push(`Pages you follow announced ${upcoming} upcoming ${noun}.`);
  }
  if (lines.length && checked !== null) lines.push(`As of ${asOf(checked, at)}.`);
  if (friday && !onFriday) lines.push('Explore new releases and support your favourite artists.');
  if (!lines.length) lines.push('Check New releases for music from pages you follow.');
  return { title, body: lines.join(' '), label };
}
