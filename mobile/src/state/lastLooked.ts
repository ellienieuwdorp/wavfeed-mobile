/**
 * Where "Since you last looked" stands in New releases (DESIGN-UI section 3): one mark in `kv`, the day of the newest
 * row the view held when the Fan left it. The mark in use changes only once the view has been out of sight for the
 * gather interval, so the rule holds still while the Fan reads. It is a calendar day, since a Release's clock time
 * changes once its page dates it.
 */
import { useNavigation } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';

import type { NewReleasesView } from '@/domain/newReleases';
import { GATHER_INTERVAL_MS } from '@/fetcher/cadence';
import { readKv, writeKv } from '@/store/kv';
import { reportCode } from '@/tally/errors';

import { useAppState } from './appState';

const LOOKED_KEY = 'releases_last_looked';

/** A row's local calendar day as a number no time zone shifts. */
export function lookedDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

async function readMark(db: SQLiteDatabase): Promise<number | null> {
  const held = await readKv<unknown>(db, LOOKED_KEY);
  return typeof held === 'number' ? held : null;
}

type Tabs = {
  getState: () => { readonly index: number; readonly routes: readonly { readonly name: string }[] };
  addListener: (type: 'state', listener: () => void) => () => void;
};

/** The visit's mark: rows on a later `lookedDay` are new. `undefined` until read, null before any visit ended. */
export function useLastLooked(view: NewReleasesView | null): number | null | undefined {
  const { db, gather } = useAppState();
  const fanId = gather.identity?.fanId;
  const navigation = useNavigation<{ getParent: () => Tabs | undefined }>();
  const [mark, setMark] = useState<number | null>();

  // A sign-in from the Demo empties `kv` under the mounted view, so another Fan reads it again.
  useEffect(() => {
    let alive = true;
    readMark(db).then(
      (held) => {
        if (alive) setMark(held);
      },
      (error: unknown) => {
        reportCode('query_failed', error);
        if (alive) setMark(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [db, fanId]);

  const leave = useEffectEvent((): number | null => {
    const newest = view?.weeks[0]?.releases[0]?.date;
    if (newest === undefined) return null;
    const day = lookedDay(newest);
    void writeKv(db, LOOKED_KEY, day);
    return day;
  });

  useEffect(() => {
    const tabs = navigation.getParent();
    if (tabs === undefined) return undefined;
    let looking = false;
    let left: { readonly at: number; readonly day: number | null } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const endVisit = () => {
      if (left !== null && left.day !== null) setMark(left.day);
      left = null;
    };
    // A sheet over the tab or a list pushed inside it leaves the tab selected, so neither ends the visit.
    const look = () => {
      const { index, routes } = tabs.getState();
      const now = routes[index]?.name === 'releases' && AppState.currentState !== 'background';
      if (now === looking) return;
      looking = now;
      clearTimeout(timer);
      if (!now) {
        left = { at: Date.now(), day: leave() };
        // Behind another tab the rule moves out of sight; a suspended app runs no timer and catches up on return.
        timer = setTimeout(endVisit, GATHER_INTERVAL_MS);
      } else if (left !== null && Date.now() - left.at >= GATHER_INTERVAL_MS) endVisit();
    };
    look();
    const offTabs = tabs.addListener('state', look);
    const app = AppState.addEventListener('change', look);
    return () => {
      clearTimeout(timer);
      offTabs();
      app.remove();
    };
  }, [navigation, fanId]);

  return mark;
}
