/// <reference types="node" />
/**
 * How a play loads its page (ADR-0001, ADR-0004, ADR-0015): behind the real session's queue a newer play withdraws the
 * older one's page read, sent or not, and a fetched page plays before the Projection folds it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { BandcampDocument } from '@/bandcamp/wire';
import { putRawFoldLater } from '@/state/land';
import { countForProjection } from '@/store/rawDocuments';

import { holdTransactions } from '../../test/nodeDb';
import { OLD_URI, page, RELEASE, rig, settle } from '../../test/transportRig';
import { bandcamp } from '../../test/wire';
import type { PlayableRelease } from './transport';

const quoted = (value: unknown) => JSON.stringify(value).replace(/"/g, '&quot;');

/** A release page as Bandcamp serves it: the `data-tralbum` and `data-band` blobs a stored page holds. */
function servedPage(doc: BandcampDocument): string {
  const { tralbum, band } = doc.payload as { tralbum: unknown; band: unknown };
  return `<html><head><script data-tralbum="${quoted(tralbum)}" data-band="${quoted(band)}"></script></head></html>`;
}

const pressed = (name: string, itemId: string): PlayableRelease => ({ ...RELEASE, itemId, url: `https://page.bandcamp.com/album/${name}` });

test('rapid plays of three Releases behind a gather request fetch only the last, and the superseded ones say nothing', async (t) => {
  const wire = bandcamp(t);
  const at = await rig(t, null, { session: wire.session });
  const lastUris = ['https://audio.invalid/301', 'https://audio.invalid/302'] as const;
  const turn = wire.session.fetchBandDetails(5);
  await settle();
  assert.equal(wire.sent.length, 1, "the gather turn's request is on the wire");

  at.controls.play(pressed('a', '1'));
  await settle();
  at.controls.play(pressed('b', '2'));
  await settle();
  assert.equal(wire.sent.length, 1, 'both presses wait for the request on the wire');
  await wire.answer(wire.sent[0] ?? '');
  await turn;
  assert.deepEqual(wire.sent.slice(1), ['b'], 'the first press was withdrawn before it went out; the second skips the gap');

  at.controls.play(pressed('c', '3'));
  await settle();
  assert.deepEqual(wire.sent.slice(1), ['b', 'c']);
  assert.deepEqual(wire.cut, ['b'], 'the second press was cut on the wire');
  assert.equal(at.read().status, 'loading');
  await wire.answer('c', new Response(servedPage(page(3, new Date().toISOString(), true, lastUris)), { headers: { 'content-type': 'text/html' } }));

  assert.equal(at.read().release?.itemId, '3');
  assert.equal(at.read().playing, true);
  assert.deepEqual(at.calls.filter((call) => call.startsWith('replace')), [`replace ${lastUris[0]}`]);
  const started = at.tallies.filter((tally) => tally.name === 'playback_started');
  assert.deepEqual(started.map((tally) => tally.props.result), ['playing'], 'no Tally and no error from a superseded load');
  assert.deepEqual(await countForProjection(at.db), { held: 1, waiting: 1 }, 'only the answered page landed');
});

test('a fetched page starts playing before its fold, and the screens follow the fold', async (t) => {
  let open: () => void = () => undefined;
  let invalidated = 0;
  const at = await rig(t, null, {
    land: (db) => {
      open = holdTransactions(t, db);
      return (doc) => putRawFoldLater({ db, invalidate: () => { invalidated += 1; } }, doc);
    },
  });
  at.fetchWith(async () => ({ kind: 'ok', value: { kind: 'page', document: page() } }));
  at.controls.play(RELEASE);
  await settle();
  assert.equal(at.read().playing, true);
  assert.equal(at.calls.at(-2), `replace ${OLD_URI}`);
  assert.deepEqual(await countForProjection(at.db), { held: 1, waiting: 1 }, 'the fold has not run');
  assert.equal(invalidated, 0);
  open();
  await settle();
  assert.deepEqual(await countForProjection(at.db), { held: 1, waiting: 0 });
  assert.equal(invalidated, 1);
});

test('forgetting withdraws the pending page read', async (t) => {
  const wire = bandcamp(t);
  const at = await rig(t, null, { session: wire.session });
  at.controls.play(pressed('a', '1'));
  await settle();
  assert.deepEqual(wire.sent, ['a']);
  at.controls.forget();
  await settle();
  assert.deepEqual(wire.cut, ['a']);
  assert.equal(at.read().release, null);
  assert.deepEqual(at.tallies.filter((tally) => tally.name === 'playback_started'), []);
  assert.deepEqual(await countForProjection(at.db), { held: 0, waiting: 0 });
});
