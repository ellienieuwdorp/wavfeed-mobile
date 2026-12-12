/// <reference types="node" />
/**
 * A Release only a discography named has no link (ADR-0030), so playing it starts by asking Bandcamp for one. The
 * answers are shaped like what `tralbum_details` and a release page send.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAND_ID, ITEM_ID, ITEM_URL, tralbumBlob } from '../../test/fixtures';
import { catalogAddress } from '../domain/catalogAddress';
import { releasePageUrl } from '../domain/parseReleasePage';
import { BandcampSession } from './session';

const KEY = { itemType: 'a', itemId: ITEM_ID } as const;
const ADDRESS = catalogAddress('https://nightgraft.bandcamp.com', { ...KEY, bandId: BAND_ID }) ?? '';

test("a catalog address is exchanged for the Release's own page, and Bandcamp's answer is stored with it", async (t) => {
  const asked: string[] = [];
  const raw: unknown[] = [];
  const details = { id: ITEM_ID, bandcamp_url: ITEM_URL.replace('https:', 'http:') };
  t.mock.method(globalThis, 'fetch', async (input: unknown) => {
    asked.push(String(input));
    if (asked.length === 1) return Response.json(details);
    return new Response(`<script data-tralbum="${JSON.stringify(tralbumBlob()).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></script>`);
  });
  const answer = await new BandcampSession().fetchReleasePage(ADDRESS, KEY, { press: true, putRaw: async (doc) => raw.push(doc.payload) });
  assert.ok(answer.kind === 'ok' && answer.value.kind === 'page');
  const { payload } = answer.value.document;
  assert.deepEqual(asked, [`https://bandcamp.com/api/mobile/22/tralbum_details?band_id=${BAND_ID}&tralbum_id=${ITEM_ID}&tralbum_type=a`, ITEM_URL]);
  assert.equal(releasePageUrl(payload), ITEM_URL);
  assert.deepEqual(raw, [{ ...KEY, bandId: BAND_ID, details }]);
});

test('a catalog address Bandcamp gives no link for ends without reading a page', async (t) => {
  const answers: readonly [Response, unknown][] = [
    [Response.json({ error: true }), { kind: 'ok', value: { kind: 'unparsable' } }],
    [new Response('', { status: 404 }), { kind: 'ok', value: { kind: 'gone', status: 404 } }],
    [new Response('', { status: 503 }), { kind: 'error', status: 503 }],
  ];
  for (const [response, expected] of answers) {
    const fetched = t.mock.method(globalThis, 'fetch', async () => response);
    assert.deepEqual(await new BandcampSession().fetchReleasePage(ADDRESS, KEY, { press: true, putRaw: async () => undefined }), expected);
    assert.equal(fetched.mock.callCount(), 1);
  }
});
