/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DAY_MS } from '@/lib/time';
import { reminderAlbums } from './reminders';

test('a fold keeps unrelated music out of the menus and refreshes changed wishlist actions', () => {
  const album = {
    key: 'a:1', title: 'Glacier', artist: 'Haze', bandId: '23', artId: null, day: null,
    announcedAt: null, releasedAt: null, onSaleAt: null, followed: true, wishlisted: true, preorder: null,
    observedAt: null, url: '', playing: 1, total: 4,
  };
  const initial = reminderAlbums({ owner: null, checkedAt: 0, facts: new Map() }, 1, 200, [album]);
  const unrelated = { ...album, key: 'a:2', wishlisted: false };
  assert.equal(reminderAlbums(initial, 1, 300, [{ ...album }, unrelated]), initial);
  assert.notEqual(reminderAlbums(initial, 2, 300, [album]), initial);
  assert.notEqual(reminderAlbums(initial, 1, DAY_MS, [album]), initial);
  assert.notEqual(reminderAlbums(initial, 1, 300, [{ ...album, playing: 4 }]), initial);
  assert.equal(reminderAlbums(initial, 1, 300, [{ ...album, releasedAt: 250 }]).facts.size, 0);
});
