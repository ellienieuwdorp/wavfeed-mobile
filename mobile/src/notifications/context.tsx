/** One shared choice and permission state for setup, Settings, Pages and wishlist actions (ADR-0031). */
import { createContext, useContext } from 'react';

import type { PageMode, Preferences, ReleaseFact } from './types';

export type NotificationState = {
  preferences: Preferences;
  facts: readonly ReleaseFact[];
  loaded: boolean;
  permission: 'granted' | 'denied' | 'undetermined' | 'unavailable';
  update: (patch: Partial<Preferences>) => Promise<void>;
  setPage: (bandId: string, mode: PageMode) => Promise<void>;
  request: () => Promise<void>;
  watch: (key: string, enabled: boolean) => Promise<void>;
};

export const NotificationContext = createContext<NotificationState | null>(null);

export function useNotifications() {
  const state = useContext(NotificationContext);
  if (!state) throw new Error('Missing NotificationsProvider');
  return state;
}
