/** Settings keeps the phone's appearance override in the local store (ADR-0020). */
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Appearance } from 'react-native';

import { listeners } from '@/lib/listeners';
import { readKv, writeKv } from '@/store/kv';

export const APPEARANCE_KEY = 'appearance';
type Choice = 'light' | 'dark' | 'system';

export function appearancePreference(native: Pick<typeof Appearance, 'getColorScheme' | 'setColorScheme'>) {
  const { subscribe, notify } = listeners();
  let choice: Choice = 'system';
  let saved: Choice = choice;
  let pending = Promise.resolve();

  const readDark = () => (choice === 'system' ? native.getColorScheme() : choice) === 'dark';

  // Publish explicit colours in the same commit as the tab bar. Clearing the override
  // lets the native change event supply the phone's own colour again.
  function apply(next: Choice) {
    if (choice === next) return;
    choice = next;
    native.setColorScheme(next === 'system' ? 'unspecified' : next);
    notify();
  }

  async function restore(db: SQLiteDatabase) {
    const stored = await readKv<unknown>(db, APPEARANCE_KEY).catch(() => null);
    saved = stored === 'light' || stored === 'dark' ? stored : 'system';
    apply(saved);
  }

  // Taps take effect immediately. Commit in tap order and undo only a failed final tap.
  function setAppearance(db: SQLiteDatabase, next: Choice) {
    if (next === choice) return pending;
    apply(next);
    const write = pending.then(() => writeKv(db, APPEARANCE_KEY, next)).then(
      () => { saved = next; },
      () => { if (pending === write) apply(saved); },
    );
    pending = write;
    return write;
  }

  function followSystem(db: SQLiteDatabase, on: boolean) {
    return setAppearance(db, on ? 'system' : readDark() ? 'dark' : 'light');
  }

  return { subscribe, readChoice: () => choice, readDark, restore, setAppearance, followSystem };
}
