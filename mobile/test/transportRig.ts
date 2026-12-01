/// <reference types="node" />
/**
 * The production transport for its tests, over stored release pages with recorded native commands. Only React hook
 * plumbing and the native player are stood in; tracklist loading, selection, starts and Tallies run their production
 * owners. It renders no screen and exercises no native audio or event scheduling.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { TestContext } from 'node:test';
import vm from 'node:vm';
import type { SQLiteDatabase } from 'expo-sqlite';

import { openTestStore } from './nodeDb';
import type { BandcampSession } from '../src/bandcamp/session';
import type { BandcampDocument } from '../src/bandcamp/wire';
import type { ReleaseKey } from '../src/domain/endpoints';
import * as start from '../src/player/start';
import * as transport from '../src/player/transport';
import type { TransportTallies, useTransport } from '../src/player/useTransport';
import { insertRawDocument } from '../src/store/rawDocuments';
import * as actions from '../src/tally/actions';
import type { Tally } from '../src/tally/catalogue';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');
const source = ts.transpileModule(readFileSync(new URL('../src/player/useTransport.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
export const RELEASE: transport.PlayableRelease = {
  itemType: 'album', itemId: '1', title: 'Upcoming', artist: 'Page',
  url: 'https://page.bandcamp.com/album/upcoming', artUrl: null, hue: 0,
};
export const OLD_URI = 'https://audio.invalid/101';
export const NEW_URI = 'https://audio.invalid/102';

export function page(itemId = 1, fetchedAt = new Date().toISOString(), secondPlays = true, uris: readonly [string, string] = [OLD_URI, NEW_URI]): BandcampDocument {
  return {
    endpoint: 'release_page', fetchedAt,
    payload: {
      itemType: 'a', itemId, band: { id: 7 },
      tralbum: {
        current: { id: itemId, type: 'album', band_id: 7 },
        trackinfo: [
          { id: 101, track_num: 1, title: 'Earlier Drop', duration: 60, streaming: 1, file: { 'mp3-128': uris[0] } },
          { id: 102, track_num: 2, title: 'Later Drop', duration: 90, streaming: 1, file: secondPlays ? { 'mp3-128': uris[1] } : null },
        ],
      },
    },
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

export async function settle() {
  await new Promise<void>((done) => setImmediate(done));
}

function mount(deps: transport.TransportDeps & TransportTallies) {
  const slots: unknown[] = [];
  const effects: (() => void | (() => void))[] = [];
  const cleanups: (() => void)[] = [];
  const calls: string[] = [];
  let lockScreen = 0;
  let onStatus: ((status: Record<string, unknown>) => void) | null = null;
  let cursor = 0;
  let mounted = false;
  let refuses = false;
  const hooks = {
    useCallback: <T>(fn: T) => fn,
    useMemo: <T>(fn: () => T) => fn(),
    useRef: <T>(current: T) => {
      const at = cursor++;
      if (!mounted) slots[at] = { current };
      return slots[at];
    },
    useState: <T>(initial: T) => {
      const at = cursor++;
      if (!mounted) slots[at] = initial;
      return [slots[at], (next: T | ((before: T) => T)) => {
        slots[at] = typeof next === 'function' ? (next as (before: T) => T)(slots[at] as T) : next;
      }];
    },
    useEffect: (effect: () => void | (() => void)) => { if (!mounted) effects.push(effect); },
  };
  const audio = {
    replace: ({ uri }: { uri: string }) => { calls.push(`replace ${uri}`); },
    play: () => { calls.push('play'); if (refuses) throw new Error('Session activation failed'); },
    pause: () => { calls.push('pause'); },
    seekTo: async (seconds: number) => { calls.push(`seek ${seconds}`); },
    setActiveForLockScreen: () => { lockScreen += 1; },
    clearLockScreenControls: () => {},
    updateLockScreenMetadata: () => {},
    addListener: (_name: string, listener: (status: Record<string, unknown>) => void) => {
      onStatus = listener;
      return { remove() { onStatus = null; } };
    },
  };
  const imports: Record<string, unknown> = {
    react: hooks,
    'expo-audio': { useAudioPlayer: () => audio, setAudioModeAsync: async () => {} },
    '@/dev/sampleMode': { SAMPLE_MODE: false },
    '@/tally/actions': actions,
    './start': start, './transport': transport,
  };
  const module = { exports: {} as { useTransport: typeof useTransport } };
  vm.runInNewContext(source, {
    module, exports: module.exports, Date, AbortController,
    require: (name: string) => { assert.ok(name in imports, `unexpected dependency ${name}`); return imports[name]; },
  }, { filename: 'useTransport.ts' });
  const view = () => {
    cursor = 0;
    const result = module.exports.useTransport(deps);
    if (!mounted) {
      mounted = true;
      for (const effect of effects) { const cleanup = effect(); if (cleanup) cleanups.push(cleanup); }
    }
    return result;
  };
  const read = () => view().transport;
  const controls = read();
  const emit = (status: Record<string, unknown>) => onStatus?.({
    isLoaded: true, playing: true, isBuffering: false, timeControlStatus: 'playing', didJustFinish: false, duration: 90, ...status,
  });
  return { controls, read, clock: () => ({ ...view().clock }), calls, emit, lockScreen: () => lockScreen, refuse: (on: boolean) => { refuses = on; }, unmount: () => cleanups.forEach((cleanup) => cleanup()) };
}

type RigOptions = {
  /** The session the transport asks; by default one whose page reads the test answers with `fetchWith`. */
  readonly session?: BandcampSession;
  /** How a fetched page lands; by default stored with no fold. */
  readonly land?: (db: SQLiteDatabase) => transport.TransportDeps['putRawFoldLater'];
};

export async function rig(t: TestContext, stored: BandcampDocument | null = page(), options: RigOptions = {}) {
  const { db, close } = await openTestStore();
  t.after(close);
  if (stored) await insertRawDocument(db, stored);
  const tallies: Tally[] = [];
  let reads = 0;
  let fetchPage: BandcampSession['fetchReleasePage'] = async () => { throw new Error('unexpected page fetch'); };
  const session = options.session ?? ({
    fetchReleasePage: (url: string, key: ReleaseKey) => { reads += 1; return fetchPage(url, key); },
  } as BandcampSession);
  const land = options.land?.(db) ?? ((doc: BandcampDocument) => insertRawDocument(db, doc));
  const mounted = mount({ db, session, putRawFoldLater: land, track: (tally) => tallies.push(tally), screen: () => 'releases' });
  t.after(mounted.unmount);
  return { ...mounted, db, tallies, reads: () => reads, fetchWith: (fn: BandcampSession['fetchReleasePage']) => { fetchPage = fn; } };
}
