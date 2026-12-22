/** Prompts follow a press. A tap waits for the store and navigator, even after a cold launch (ADR-0031). */
import { useRootNavigationState } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useLaunchSettled } from '@/lib/launch';
import { dayKey, useNow } from '@/lib/useNow';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { useAppState, useStoreVersion } from '@/state/appState';
import { historyReads } from '@/state/historyReads';
import { reminderAlbums, type ReminderAlbums } from '@/wishlist/reminders';
import { standingOf } from '@/state/standing';

import { NotificationContext, type NotificationState } from './context';
import { useNoticeDestination } from './destination';
import { readFacts } from './facts';
import { listen, permission } from './native';
import { activeFan, changes, selection } from './preferences';
import { editChoices, reconcile, takeTap } from './runtime';
import { NO_REMINDERS, pageChoices, type Preferences, type ReleaseFact } from './types';

const initial = { loaded: false, preferences: NO_REMINDERS, permission: 'unavailable' as NotificationState['permission'] };
const RECHECK_MS = 5_000;
const empty = new Map<string, ReleaseFact>();

function useTaps(owner: number | null) {
  const { db } = useAppState();
  const ready = !!useRootNavigationState().key;
  const visit = useNoticeDestination();
  useEffect(() => {
    if (!ready || owner === null) return;
    let alive = true;
    const remove = listen((id) => {
      void takeTap(db, owner, id).then((target) => {
        if (alive && target) visit(target);
      }).catch(() => undefined);
    });
    return () => { alive = false; remove(); };
  }, [db, owner, ready, visit]);
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { db, gather } = useAppState();
  const version = useStoreVersion();
  const owner = !SAMPLE_MODE && standingOf(gather.identity, gather.pausedReason) === 'connected'
    ? gather.identity?.fanId ?? null : null;
  useTaps(owner);
  const settled = useLaunchSettled();
  const now = useNow();
  const day = dayKey(now);
  const offset = now.getTimezoneOffset();
  const [snapshot, setSnapshot] = useState({ ...initial, owner: null as number | null });
  const wantsFacts = snapshot.owner === owner && !snapshot.preferences.paused && snapshot.preferences.wishlist !== 'off';
  const [music, setMusic] = useState<ReminderAlbums>({ owner: null, facts: empty, checkedAt: 0 });
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  // A retry shares the refresh it repeats, so whichever of them lands first counts and a slow read is not discarded.
  const read = useCallback(async (retry = false) => {
    if (owner === null) return;
    const id = retry ? latest.current : ++latest.current;
    const [{ prefs }, status] = await Promise.all([selection(db, owner), permission()]).catch((error: unknown) => {
      if (id === latest.current) setFailed(true);
      throw error;
    });
    if (id !== latest.current) return status;
    setFailed(false);
    // A failed check says nothing new, so keep the last answer for this Fan.
    setSnapshot((old) => ({ owner, preferences: prefs, loaded: true,
      permission: status === 'unknown' && old.loaded && old.owner === owner ? old.permission : status }));
    return status;
  }, [db, owner]);

  useEffect(() => {
    const refresh = () => { void read().catch(() => undefined); };
    refresh();
    const unsubscribe = changes.subscribe(refresh);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => { unsubscribe(); sub.remove(); };
  }, [read, day, offset]);

  // A first read that fails, or never ends, is tried again too: until one lands every choice is held shut.
  const answered = snapshot.owner === owner && snapshot.permission !== 'unknown' && !failed;
  useEffect(() => {
    if (owner === null || answered) return;
    const timer = setInterval(() => { void read(true).catch(() => undefined); }, RECHECK_MS);
    return () => clearInterval(timer);
  }, [read, owner, answered]);

  useEffect(() => {
    if (!settled) return;
    const resume = () => { void reconcile(db); };
    resume();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') resume(); });
    return () => sub.remove();
  }, [db, owner, day, offset, settled]);

  const factsReader = useRef<ReturnType<typeof historyReads> | null>(null);
  useEffect(() => {
    if (!settled || !wantsFacts || owner === null) return;
    let active = true;
    const reader = historyReads(async () => {
      const checkedAt = Date.now();
      const facts = await readFacts(db, checkedAt).catch(() => null);
      if (active && facts !== null) setMusic((old) => reminderAlbums(old, owner, checkedAt, facts));
    });
    factsReader.current = reader;
    return () => {
      active = false;
      reader.stop();
      factsReader.current = null;
    };
  }, [db, owner, wantsFacts, settled]);
  useEffect(() => factsReader.current?.request(), [db, owner, wantsFacts, settled, version]);

  // Rejects unless the choices were saved, so no screen takes a cancelled edit for a saved one.
  const edit = useCallback(async (patch: (p: Preferences) => Partial<Preferences>, ask = false) => {
    if (owner === null || !await editChoices(db, owner, patch, ask)) throw new Error('The choices were not saved');
    await activeFan(db).then((fan) => fan === owner ? read() : undefined).catch(() => undefined);
  }, [db, owner, read]);
  const value = useMemo<NotificationState>(() => ({
    ...(owner === null ? { ...initial, loaded: true } : snapshot.owner === owner ? snapshot : initial),
    facts: owner === music.owner ? music.facts : empty,
    checkedAt: owner === music.owner ? music.checkedAt : 0,
    update: (patch) => edit(() => patch),
    request: async () => {
      if (owner === null || await activeFan(db) !== owner) return false;
      const asked = await permission(true);
      if (await activeFan(db) !== owner) return false;
      const status = await read();
      await reconcile(db);
      if (status !== 'granted' && (asked === 'unknown' || status === 'unknown')) throw new Error('Could not check notification permission');
      return status === 'granted';
    },
    setPage: (id, mode) => edit((p) => ({ pages: pageChoices(p, id, mode) })),
    watch: (key, enabled) => edit((p) =>
      p.paused || p.wishlist === 'off' ? {} : { watches: { ...p.watches, [key]: enabled } }, enabled),
  }), [snapshot, music, owner, edit, read, db]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
