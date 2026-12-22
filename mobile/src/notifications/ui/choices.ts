/** Notification intent is separate from system permission. Event times leave the regular digest preference intact (ADR-0031). */
import type { KeepUp } from '@/state/KeepUpProvider';

import { selected, type Permission, type Preferences } from '../types';
import { words } from './copy';

export function summary(p: Preferences, permission: Permission) {
  if (permission === 'unknown') return;
  if (permission === 'unavailable') return words.unavailable;
  if (permission === 'channel') return words.channelOff;
  if (permission === 'denied') return words.denied;
  if (permission === 'retryable' && !p.paused) return words.pending;
  if (!selected(p)) return permission === 'granted' && p.paused === false ? words.empty : words.off;
  return permission === 'granted' ? words.on : words.pending;
}

export function backgroundDetail(p: Preferences, { answer, on, allowed }: Pick<KeepUp, 'answer' | 'on' | 'allowed'>) {
  if (answer === undefined || p.paused || (p.wishlist === 'off' && !Object.keys(p.pages).length)) return;
  if (!on) return words.background;
  if (!allowed) return words.backgroundRestricted;
}
