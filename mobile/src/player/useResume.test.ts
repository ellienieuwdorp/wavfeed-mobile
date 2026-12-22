/// <reference types="node" />
/**
 * The last-played Release across launches as the player provider keeps it: a pause or leaving
 * the foreground saves where the Release was, the next launch restores it there, and a change of Fan empties the
 * player and restores nothing of the other Fan's. Only React's hooks, AppState and the transport are stood in; the
 * saves and the restore read a real store through `resume.ts`.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';

import { hooks, load } from '../../test/compile';

import { FAN_ID, OTHER_FAN_ID } from '../../test/fixtures';
import { PLAYED, playedStore, SECOND } from '../../test/playedStore';
import * as resume from './resume';
import type { PlayerClock, Transport } from './useTransport';


type Player = Pick<Transport, 'status' | 'release' | 'index' | 'playing' | 'track'>;
const IDLE: Player = { status: 'idle', release: null, index: null, playing: false, track: null };

function playing(on: boolean): Player {
  return { status: 'ready', release: PLAYED, index: 1, playing: on, track: { trackId: SECOND } as Transport['track'] };
}

async function settle() {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((done) => setImmediate(done));
}

/** One launch: the hook mounted once, re-rendered with each `render`, its effects run when their deps change. */
function launch(t: TestContext, db: SQLiteDatabase, fanId: number | null) {
  const { restart, unmount, ...react } = hooks();
  let toForeground: ((next: string) => void) | null = null;
  const AppState = {
    addEventListener: (_name: string, listener: (next: string) => void) => {
      toForeground = listener;
      return { remove() { toForeground = null; } };
    },
  };
  const stubs: Record<string, unknown> = { react, 'react-native': { AppState }, './resume': resume };
  const api = load<typeof import('./useResume')>(new URL('./useResume.ts', import.meta.url), (id) => stubs[id], {
    setTimeout, clearTimeout, setInterval, clearInterval,
  });
  const restored: resume.Resume[] = [];
  let forgotten = 0;
  const restore = (r: resume.Resume) => { restored.push(r); };
  const forget = () => { forgotten += 1; };
  const render = (player: Player, clock: PlayerClock, fan: number | null = fanId, settingUp = false) => {
    restart();
    return api.useResume({ ...player, restore, forget } as Transport, clock, db, fan, settingUp);
  };
  t.after(unmount);
  return {
    render, unmount, restored, forgotten: () => forgotten,
    leaveForeground: () => toForeground?.('background'),
  };
}

const AT_REST: PlayerClock = { position: 0, duration: 0 };

/** A launch past its restore. */
async function opened(t: TestContext, db: SQLiteDatabase, fanId: number) {
  const app = launch(t, db, fanId);
  assert.equal(app.render(IDLE, AT_REST), false, 'the chrome waits for the restore read');
  await settle();
  assert.equal(app.render(IDLE, AT_REST), true);
  return app;
}

test('a pause saves where the Release was, and the next launch restores it there, paused', async (t) => {
  const db = await playedStore(t);
  const first = await opened(t, db, FAN_ID);
  assert.deepEqual(first.restored, []);
  first.render(playing(true), { position: 50, duration: 402.1 });
  first.render(playing(false), { position: 123.4, duration: 402.1 });
  await settle();
  first.unmount();

  const next = await opened(t, db, FAN_ID);
  assert.deepEqual(next.restored.map((r) => [r.release, r.index, r.position]), [[PLAYED, 1, 123.4]]);
});

test('leaving the foreground while playing saves the position the clock has reached', async (t) => {
  const db = await playedStore(t);
  const first = await opened(t, db, FAN_ID);
  first.render(playing(true), { position: 10, duration: 402.1 });
  await settle();
  first.render(playing(true), { position: 95.2, duration: 402.1 });
  first.leaveForeground();
  await settle();
  first.unmount();

  const next = await opened(t, db, FAN_ID);
  assert.deepEqual(next.restored.map((r) => r.position), [95.2]);
});

test("a change of Fan, as over the Demo into setup, empties the player and saves nothing of it under the new Fan", async (t) => {
  const db = await playedStore(t);
  const first = await opened(t, db, FAN_ID);
  first.render(playing(false), { position: 40, duration: 402.1 });
  await settle();
  assert.equal(first.forgotten(), 0);
  first.render(playing(false), { position: 40, duration: 402.1 }, OTHER_FAN_ID, true);
  assert.equal(first.forgotten(), 1);
  await settle();
  first.unmount();

  const other = await opened(t, db, OTHER_FAN_ID);
  assert.deepEqual(other.restored, []);
});

test('setup resumed by the same Fan empties the player, and the next launch restores the place it reached', async (t) => {
  const db = await playedStore(t);
  const first = await opened(t, db, FAN_ID);
  first.render(playing(true), { position: 10, duration: 402.1 });
  assert.equal(first.forgotten(), 0);
  first.render(playing(true), { position: 95.2, duration: 402.1 }, FAN_ID, true);
  assert.equal(first.forgotten(), 1);
  await settle();
  first.unmount();
  const next = await opened(t, db, FAN_ID);
  assert.deepEqual(next.restored.map((r) => r.position), [95.2]);
});
