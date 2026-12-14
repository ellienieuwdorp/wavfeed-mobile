/// <reference types="node" />
/** The artist tab embeds a short cache and carries its continuation cursor separately (ADR-0017). */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { testDb } from '../../test/nodeDb';
import { followedPages } from '../notifications/ui/followed';
import { fold } from '../store/projection';
import { insertRawDocument } from '../store/rawDocuments';
import { BandcampSession } from './session';

test('a short artist tab reaches the full picker before any catalog or wishlist read', async (t) => {
  const db = await testDb(t);
  const pages = Array.from({ length: 342 }, (_, i) => ({ band_id: i + 1, name: `Label ${i + 1}`, image_id: i + 10 }));
  const first = pages.slice(0, 12);
  const blob = {
    item_cache: { following_bands: Object.fromEntries(first.map((row) => [row.band_id, row])) },
    following_bands_data: { item_count: pages.length, sequence: first.map((row) => row.band_id), last_token: 'older' },
  };
  const html = `<script id="pagedata" data-blob="${JSON.stringify(blob).replaceAll('"', '&quot;')}"></script>`;
  let clock = Date.now();
  t.mock.method(Date, 'now', () => (clock += 1000));
  const requests: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests.push(init);
    return new Response(requests.length === 1 ? html : JSON.stringify({ followeers: pages.slice(first.length), more_available: false }));
  });
  const sizes: number[] = [];
  const result = await new BandcampSession().fetchFollowingBands(34, 'listener', async (doc) => {
    await insertRawDocument(db, doc);
    await fold(db);
    sizes.push((await followedPages(db)).length);
  });
  assert.deepEqual(sizes, [12, 342]);
  assert.deepEqual(result, { kind: 'ok', value: { pages: 2, seen: 342, complete: true } });
  assert.deepEqual(requests.map((r) => r.credentials), ['omit', 'omit']);
  const body = requests[1]?.body;
  assert.ok(typeof body === 'string');
  assert.deepEqual(JSON.parse(body), { fan_id: 34, older_than_token: 'older', count: 500 });
  assert.equal((await followedPages(db)).find((p) => p.id === '342')?.imageId, 351);
  assert.equal((await db.getFirstAsync<{ complete: number }>('select complete from projection_snapshots'))?.complete, 1);
});
