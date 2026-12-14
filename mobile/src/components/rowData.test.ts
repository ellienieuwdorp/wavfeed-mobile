/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keyedRows, sameRow, type RowProps } from './rowData';

test('a reordered list renders the release from the same snapshot as its key', () => {
  const a = { key: 'a', title: 'Moon' };
  const b = { key: 'b', title: 'Star' };
  const before = keyedRows([a, b], ({ item }) => item.title);
  const after = keyedRows([b, a], ({ item }) => item.title);
  assert.deepEqual(after.data, ['b', 'a']);
  assert.equal(after.renderItem({ index: 0 }), 'Star');
  assert.equal(before.renderItem({ index: 0 }), 'Moon');
});

test('a refresh skips identical rows but updates the press target, art, speech and faces', () => {
  const release = { itemType: 'a' as const, itemId: '4', title: 'Sea', artistCredit: null, pageName: 'Sky', artId: null, itemUrl: '', bandId: '3' };
  const fan = { fanId: '9', username: 'fan', name: 'Listener', imageId: null };
  const row: RowProps = { release, day: null, heardDay: 'Wed 7', buyers: [fan], from: '11', rule: false };
  assert.ok(sameRow(row, { ...row, release: { ...release }, buyers: [{ ...fan }] }));
  const otherPage = { ...release, bandId: '2' };
  const changes: Partial<RowProps>[] = [
    { release: otherPage }, { release: { ...release, artId: '9' } }, { from: '12' },
    { heardDay: 'Tue 6' }, { buyers: [{ ...fan, name: 'Another' }] }, { buyers: [] }, { tracksOut: 2 },
  ];
  for (const change of changes) assert.equal(sameRow(row, { ...row, ...change }), false);
});
