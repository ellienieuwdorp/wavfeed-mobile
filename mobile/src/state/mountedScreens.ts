/**
 * What a gather chain runs on and reports to. Its state, invalidations and Tallies go to the app state provider mounted
 * when each one is made, so a tree that mounts while a chain runs follows it and a chain with no tree reports to nobody.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { BandcampSession } from '@/bandcamp/session';
import type { GatherState } from '@/fetcher/sink';
import type { Tally } from '@/tally/catalogue';

import { bandcampSession } from './storeHandle';

export type TallyTrack = (tally: Tally) => void;

type Screens = {
  readonly setGather: (state: GatherState) => void;
  readonly invalidate: () => void;
  readonly setStopped: (stopped: boolean) => void;
  readonly track: TallyTrack;
};

export type RunnerDeps = Screens & { readonly db: SQLiteDatabase; readonly session: BandcampSession };

let mounted: Screens | null = null;

/** Answers the unbind, which leaves a provider that mounted since in place. */
export function bindScreens(screens: Screens): () => void {
  mounted = screens;
  return () => {
    if (mounted === screens) mounted = null;
  };
}

export function runnerDeps(db: SQLiteDatabase): RunnerDeps {
  return {
    db,
    session: bandcampSession,
    setGather: (state) => mounted?.setGather(state),
    invalidate: () => mounted?.invalidate(),
    setStopped: (stopped) => mounted?.setStopped(stopped),
    track: (tally) => mounted?.track(tally),
  };
}
