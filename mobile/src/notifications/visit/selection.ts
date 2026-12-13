/** One reminder's finite set of Releases, in their current positions including any Drops (ADR-0031). */
import type { NewReleasesView } from '@/domain/newReleases';
import type { Notice } from '../types';
import { visitCopy } from './copy';

export type Visit = Extract<Notice['target'], { kind: 'releases' }> & { readonly id: number; readonly missing?: boolean };

export function selectVisit(view: NewReleasesView, visit: Visit) {
  if (!visit.keys.length) return { view, label: visitCopy.all, explanation: visit.missing ? visitCopy.missing : null };
  const keys = new Set(visit.keys);
  const seen = new Set<string>();
  const matches = (release: { itemType: string; itemId: string }) => {
    const key = `${release.itemType}:${release.itemId}`;
    if (!keys.has(key)) return false;
    seen.add(key);
    return true;
  };
  const upcoming = view.upcoming.filter(matches);
  const weeks = view.weeks.flatMap(({ weekStart, releases }) => {
    const entries = releases.filter((entry) => matches(entry.release));
    return entries.length ? [{ weekStart, releases: entries }] : [];
  });
  if (!seen.size) return { view, label: visitCopy.all, explanation: visitCopy.stale };
  return { view: { upcoming, weeks }, label: visit.label, explanation: seen.size < keys.size ? visitCopy.changed : null };
}
