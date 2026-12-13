/** Notification intent is separate from system permission. Event times leave the regular digest preference intact (ADR-0031). */
import { selected, type Preferences } from '../types';
import { words } from './copy';

export function summary(p: Preferences, permission: 'granted' | 'denied' | 'unavailable' | 'undetermined') {
  if (permission === 'unavailable') return words.unavailable;
  if (permission === 'denied') return words.denied;
  if (!selected(p)) return words.off;
  return permission === 'granted' ? words.on : words.pending;
}
