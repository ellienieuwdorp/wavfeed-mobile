/// <reference types="node" />
/** Only the Fan's release and publisher ids may leave the collection reader (ADR-0004). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collectionPage } from './collection';
import { BandcampSession } from './session';

const album = { fan_id: 7, tralbum_type: 'a', tralbum_id: 10, band_id: 24, purchased: '04 Dec 2026 08:02:32 GMT' };

test('one direct collection page supplies publishers, keeping dates, download links and gifts out of the store', async (t) => {
  const items = [album, { ...album, tralbum_type: 't' }, { ...album, tralbum_type: 's' }];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.endsWith('/api/fancollection/1/collection_items'));
    assert.equal(init.credentials, 'include');
    assert.ok(typeof init.body === 'string');
    assert.deepEqual(JSON.parse(init.body), { fan_id: 7, older_than_token: 'start', count: 250 });
    return Response.json({ items, more_available: true, last_token: 'next', redownload_urls: ['private'] });
  });
  assert.deepEqual(await new BandcampSession().fetchCollectionPage(7, 'start'), {
    kind: 'ok', value: { purchases: { a10: 24, t10: 24 }, next: 'next' },
  });
});

test('missing publishers, foreign entries and a stuck cursor cannot certify an empty collection', () => {
  for (const body of [
    { items: [{ ...album, fan_id: 8 }], more_available: false },
    { items: [{ ...album, band_id: null }], more_available: false },
    { items: [album], more_available: true, last_token: 'held' },
    { items: [], error: true, more_available: false },
  ]) assert.equal(collectionPage(7, 'held', body), null);
  assert.deepEqual(collectionPage(7, 'held', { items: [], more_available: false }), { purchases: {}, next: null });
});
