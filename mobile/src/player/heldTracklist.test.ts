/// <reference types="node" />
/**
 * The held tracklist (DESIGN-UI section 10, ADR-0015 amended 2026-12-01): while a play reads its page afresh the
 * transport holds the newest stored page with its starting Track marked, re-aims on presses with no second read, and
 * never plays or shows a URL off a page too old to play (`test/transportRig.ts`).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { BandcampSession } from '@/bandcamp/session';
import type { BandcampDocument } from '@/bandcamp/wire';
import { readTracklist } from '@/store/queries';

import { deferred, page, RELEASE, rig, settle } from '../../test/transportRig';
import { shownTrack } from './transport';

type Answer = Awaited<ReturnType<BandcampSession['fetchReleasePage']>>;

const HOUR = 60 * 60_000;
const FRESH = ['https://audio.invalid/201', 'https://audio.invalid/202'] as const;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const freshPage = (secondPlays = true): Answer => ({ kind: 'ok', value: { kind: 'page', document: page(1, new Date().toISOString(), secondPlays, FRESH) } });
const replaced = (at: { calls: string[] }) => at.calls.filter((call) => call.startsWith('replace'));

/** A stored page that names both Tracks and has a file for neither. */
function silentPage(): BandcampDocument {
  const doc = page(1, hoursAgo(30));
  const payload = doc.payload as { tralbum: { trackinfo: Record<string, unknown>[] } };
  payload.tralbum.trackinfo = payload.tralbum.trackinfo.map((track) => ({ ...track, file: null }));
  return doc;
}

/** A rig over `stored` whose one page read waits for the test; `reads()` counts every read the transport sends. */
async function pending(t: Parameters<typeof rig>[0], stored: BandcampDocument | null) {
  const at = await rig(t, stored);
  const read = deferred<Answer>();
  at.fetchWith(() => read.promise);
  return { ...at, answer: async (answer: Answer) => { read.resolve(answer); await settle(); } };
}

test('a cold play draws the held tracklist and marks the asked-for Track, else the first it streams, else none', async (t) => {
  for (const scenario of [
    { name: 'no Track asked for', stored: page(1, hoursAgo(30)), from: null, starting: 0, skips: [false, true], clock: { position: 0, duration: 60 } },
    { name: 'a streaming Track asked for', stored: page(1, hoursAgo(30)), from: '102', starting: 1, skips: [true, false], clock: { position: 0, duration: 90 } },
    { name: "a Drop's Track the held page has no file for", stored: page(1, hoursAgo(30), false), from: '102', starting: 1, skips: [true, false], clock: { position: 0, duration: 90 } },
    { name: 'an asked-for Track the held page does not name', stored: page(1, hoursAgo(30)), from: '999', starting: 0, skips: [false, true], clock: { position: 0, duration: 60 } },
    { name: 'a held page that streams nothing', stored: silentPage(), from: null, starting: null, skips: [false, false], clock: { position: 0, duration: 0 } },
  ]) {
    await t.test(scenario.name, async (t) => {
      const at = await pending(t, scenario.stored);
      at.controls.play(RELEASE, scenario.from);
      await settle();
      const player = at.read();
      assert.equal(player.status, 'loading');
      assert.deepEqual(player.tracks.map((track) => track.trackId), ['101', '102']);
      assert.equal(player.starting, scenario.starting);
      assert.equal(player.track, null, 'the marked Track is not the Track in the transport');
      assert.deepEqual(at.clock(), scenario.clock);
      assert.deepEqual([player.canPrevious, player.canNext], scenario.skips);
      assert.deepEqual(replaced(at), []);
      assert.equal(at.reads(), 1);
    });
  }
});

test('row presses and next or previous re-aim the read under way, with no second read', async (t) => {
  const at = await pending(t, page(1, hoursAgo(30)));
  at.controls.play(RELEASE);
  await settle();
  at.controls.next();
  assert.equal(at.read().starting, 1);
  assert.deepEqual([at.read().canPrevious, at.read().canNext], [true, false]);
  at.controls.previous();
  assert.equal(at.read().starting, 0);
  at.controls.playAt(1);
  assert.equal(at.read().starting, 1);
  at.controls.playAt(1);
  at.controls.toggle();
  at.controls.play(RELEASE);
  assert.equal(at.read().starting, 1, 'the marked row, play and the art keep the asked-for Track');
  assert.equal(at.read().status, 'loading');
  assert.deepEqual(at.calls, ['pause'], 'nothing plays until the fresh page lands');
  await at.answer(freshPage());
  assert.deepEqual(replaced(at), [`replace ${FRESH[1]}`]);
  assert.equal(at.read().track?.trackId, '102');
  assert.equal(at.reads(), 1);
});

test('a held row the held page does not stream takes no press', async (t) => {
  const at = await pending(t, page(1, hoursAgo(30), false));
  at.controls.play(RELEASE);
  await settle();
  at.controls.playAt(1);
  at.controls.next();
  assert.equal(at.read().starting, 0);
  assert.equal(at.read().canNext, false);
  await at.answer(freshPage());
  assert.deepEqual(replaced(at), [`replace ${FRESH[0]}`]);
});

test('the fresh page replaces the held tracklist and the mark moves to the Track it starts', async (t) => {
  const at = await pending(t, page(1, hoursAgo(30)));
  at.controls.play(RELEASE);
  await settle();
  at.controls.playAt(1);
  await at.answer(freshPage(false));
  const player = at.read();
  assert.equal(player.status, 'ready');
  assert.equal(player.starting, null);
  assert.equal(player.index, 0, 'the fresh page does not stream the asked-for Track, so its first plays');
  assert.deepEqual(player.tracks.map((track) => track.streamUrl), [FRESH[0], null]);
  assert.deepEqual(replaced(at), [`replace ${FRESH[0]}`]);
  assert.deepEqual(at.clock(), { position: 0, duration: 60 });
});

test('a failed read keeps the held tracklist and its mark, and Try again asks for the marked Track', async (t) => {
  const at = await rig(t, page(1, hoursAgo(30)));
  const read = deferred<void>();
  at.fetchWith(async () => { await read.promise; throw new Error('offline'); });
  at.controls.play(RELEASE);
  await settle();
  at.controls.next();
  read.resolve();
  await settle();
  const failed = at.read();
  assert.equal(failed.status, 'error');
  assert.deepEqual([failed.starting, failed.tracks.length, failed.track], [1, 2, null]);
  assert.deepEqual([failed.canPrevious, failed.canNext], [false, false]);
  at.controls.playAt(0);
  at.controls.previous();
  assert.equal(at.read().starting, 1, 'its rows and previous take no press');
  assert.deepEqual(replaced(at), [], 'a URL off a page past its day never plays');
  assert.equal(at.lockScreen(), 0, 'nor reaches the lock screen');
  at.fetchWith(async () => freshPage());
  // The play control's "Try again", as `usePlayControl` presses it.
  at.controls.play(RELEASE, shownTrack(at.read())?.trackId ?? null);
  assert.deepEqual([at.read().status, at.read().tracks.length, at.read().starting], ['loading', 2, 1], 'the retry keeps the sheet still');
  await settle();
  assert.equal(at.read().track?.trackId, '102');
  assert.deepEqual(replaced(at), [`replace ${FRESH[1]}`]);
  assert.equal(at.lockScreen(), 1);
});

test('a held page under its URL day plays when the fresh read fails', async (t) => {
  const at = await rig(t, page(1, hoursAgo(20)));
  at.fetchWith(async () => ({ kind: 'unreachable' }));
  at.controls.play(RELEASE, '102');
  await settle();
  assert.equal(at.reads(), 1, 'a page past 18 hours is read afresh first');
  assert.deepEqual(replaced(at), ['replace https://audio.invalid/102']);
});

test('a restored Release whose URLs died draws its saved Track and position while the page is read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = await rig(t);
  const tracklist = await readTracklist(at.db, 'a', 1);
  assert.ok(tracklist);
  at.controls.restore({ release: RELEASE, tracklist, index: 1, position: 30 });
  t.mock.timers.tick(25 * HOUR);
  const read = deferred<Answer>();
  at.fetchWith(() => read.promise);
  at.controls.toggle();
  await settle();
  assert.deepEqual([at.read().status, at.read().starting], ['loading', 1]);
  assert.deepEqual(at.clock(), { position: 30, duration: 90 });
  assert.deepEqual(replaced(at), []);
  read.resolve(freshPage());
  await settle();
  assert.deepEqual(at.calls.slice(-3), [`replace ${FRESH[1]}`, 'seek 30', 'play']);
});

test('with no stored page the player waits with no tracklist, mark or position, and presses do nothing', async (t) => {
  const at = await pending(t, null);
  at.controls.play(RELEASE);
  await settle();
  const player = at.read();
  assert.deepEqual([player.status, player.tracks.length, player.starting, player.canNext], ['loading', 0, null, false]);
  assert.deepEqual(at.clock(), { position: 0, duration: 0 });
  at.controls.next();
  at.controls.playAt(0);
  await at.answer(freshPage());
  assert.deepEqual(replaced(at), [`replace ${FRESH[0]}`]);
  assert.equal(at.reads(), 1);
});

test("a play on another Release drops the read and draws that Release's held tracklist, or none", async (t) => {
  const at = await pending(t, page(1, hoursAgo(30)));
  at.controls.play(RELEASE);
  await settle();
  at.controls.play({ ...RELEASE, itemId: '2' });
  await settle();
  assert.deepEqual([at.read().release?.itemId, at.read().tracks.length, at.read().starting], ['2', 0, null]);
});
