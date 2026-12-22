/// <reference types="node" />
/** The fixture album as a Fan plays it, and a store that holds its row and its page unless a test leaves one out. */
import type { TestContext } from 'node:test';

import type { PlayableRelease } from '../src/player/transport';
import { insertRawDocument } from '../src/store/rawDocuments';
import { ITEM_ID, releasePagePayload } from './fixtures';
import { testDb } from './nodeDb';

export const PLAYED: PlayableRelease = {
  itemType: 'album', itemId: String(ITEM_ID), title: 'Slow Harbour', artist: 'Nightgraft',
  url: 'https://nightgraft.bandcamp.com/album/slow-harbour', artUrl: null, hue: 210, label: null,
};
/** Its second Track, 402.1 seconds long. */
export const SECOND = '55501123';

export async function playedStore(t: TestContext, { row = true, page = true } = {}) {
  const db = await testDb(t);
  if (row) {
    await db.runAsync(
      `insert into releases (item_type, item_id, band_id, title, url, first_seen_at, last_seen_at)
       values ('a', ?, 1, 'Slow Harbour', ?, '2026-10-01', '2026-10-01')`,
      [ITEM_ID, PLAYED.url],
    );
  }
  if (page) await insertRawDocument(db, { endpoint: 'release_page', payload: releasePagePayload(), fetchedAt: '2026-10-15T09:00:00.000Z' });
  return db;
}
