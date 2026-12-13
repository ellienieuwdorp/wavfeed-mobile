/// <reference types="node" />
/**
 * The gather diff over real gather turns: the phone's own sink and store on `node:sqlite`, a Bandcamp
 * that serves a purchase feed five Stories a page, and a clock that moves a second per request.
 */
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import { FAN, ok, resetRig, rig, stories, turn } from '../../test/gatherRig';
import { EMPTY_GATHER_STATE } from '../fetcher/sink';
import type { GatherReason } from '../fetcher/turn';
import type { Tally } from './catalogue';
import { gatherTallies } from './tally';

/** One chain of a single turn, measured the way `runChain` will: state and walk before, state after. */
async function chain(budgetMs: number, reason: GatherReason = 'open'): Promise<Tally[]> {
  const { db, sink, clock: startedAt } = rig;
  const before = await sink.readGatherState();
  const walkAtStart = await sink.readWalk();
  const last = await turn(budgetMs, reason);
  const after = await sink.readGatherState();
  const feedPages = (await db.getFirstAsync<{ n: number }>(
    "select count(*) as n from raw_documents where endpoint = 'fan_dash_feed_updates'",
  ))?.n ?? 0;
  return gatherTallies(before, after, {
    reason, last, turns: 1, retries: 0, startedAt, endedAt: rig.clock, walkAtStart, feedPages,
    releasePagesFailed: 0, sweepBreakerOpened: false,
  });
}

describe('the gather diff', () => {
  beforeEach(async (t) => {
    await resetRig(t);
    rig.feed = stories(23, 1000);
    rig.releasePage = () => ({ kind: 'error', status: 404 });
  });

  test('the chain that finishes the first walk sends one sync_run_finished, and later chains none', async () => {
    const first = await chain(600_000);
    assert.equal(rig.cursors.length, 14, "the depth probe's eight, five full pages and the empty one that ends the walk");
    assert.deepEqual(first, [
      { name: 'sync_run_finished', props: { pages: '6 to 20', stories: '21 to 100', took: '10 to 60s' } },
      {
        name: 'gather_finished',
        props: {
          reason: 'open', outcome: 'done', turns: '1', retries: '0', walk_pending: false, failure: 'none', paused: 'none',
          status_class: 'none', took: '10 to 60s', release_pages_failed: '0', sweep_breaker_opened: false,
          failed_step: 'none', status_code: 'none', feed_retried: false,
        },
      },
    ]);
    rig.clock += 15 * 60_000;
    assert.deepEqual((await chain(600_000, 'timer')).map((t) => t.name), ['gather_finished']);
  });

  test('a first walk resumed after twenty minutes counts its time from the walk start, not the chain start', async () => {
    const cut = await chain(3_500);
    assert.deepEqual(cut.map((t) => t.name), ['gather_finished']);
    assert.equal(cut[0]?.name === 'gather_finished' && cut[0].props.walk_pending, true);
    rig.clock += 20 * 60_000;
    rig.cursors.length = 0;
    const [sync, gather] = await chain(600_000);
    // The cut came mid-probe: the probe searches on between its kept bounds, then the walk's two pages.
    assert.equal(rig.cursors.length, 10);
    assert.equal(sync?.name === 'sync_run_finished' && sync.props.took, '10m+');
    assert.equal(gather?.name === 'gather_finished' && gather.props.took, '10 to 60s');
  });

  test('an unreachable Bandcamp ends the chain failed with its code, and no Sync Run', async () => {
    rig.probe = { kind: 'unreachable' };
    const [only, ...rest] = await chain(600_000);
    assert.deepEqual(rest, []);
    assert.equal(only?.name, 'gather_finished');
    assert.deepEqual(
      [only.props.outcome, only.props.failure, only.props.paused, only.props.status_class, only.props.failed_step],
      ['failed', 'bandcamp_unreachable', 'none', 'none', 'probe'],
    );
  });

  test('a signed-out probe pauses the chain: logged_out once a Fan was held, not_connected before', async () => {
    rig.probe = { kind: 'logged_out' };
    const [fresh] = await chain(600_000);
    assert.equal(fresh?.name === 'gather_finished' && fresh.props.paused, 'not_connected');
    rig.probe = ok(FAN);
    await chain(600_000);
    rig.probe = { kind: 'logged_out' };
    const [held] = await chain(600_000);
    assert.equal(held?.name === 'gather_finished' && held.props.paused, 'logged_out');
    assert.equal(held?.name === 'gather_finished' && held.props.outcome, 'paused');
  });

  test('a chain paused at the probe does not repeat the failure an earlier chain left standing', async () => {
    await chain(600_000);
    rig.probe = { kind: 'unreachable' };
    const [offline] = await chain(600_000);
    assert.equal(offline?.name === 'gather_finished' && offline.props.failure, 'bandcamp_unreachable');
    rig.probe = { kind: 'logged_out' };
    for (let i = 0; i < 2; i += 1) {
      const [paused] = await chain(600_000, 'timer');
      assert.deepEqual(
        paused?.name === 'gather_finished' && [paused.props.outcome, paused.props.failure, paused.props.paused],
        ['paused', 'none', 'logged_out'],
      );
    }
  });
});

test('a failure with an HTTP status carries its class, and no failure carries none', () => {
  const chainFacts = {
    reason: 'open',
    last: { reason: 'open', outcome: 'failed', walkPending: true, status: 0, failedStep: 'feed_page', feedRetried: true },
    turns: 1,
    retries: 2,
    startedAt: 0, endedAt: 1, walkAtStart: null, feedPages: 0, releasePagesFailed: 0, sweepBreakerOpened: false,
  } as const;
  const propsOf = (lastError: 'bandcamp_error' | null, lastStatus: number | null) => {
    const [tally] = gatherTallies(EMPTY_GATHER_STATE, { ...EMPTY_GATHER_STATE, lastError, lastStatus }, chainFacts);
    return tally?.name === 'gather_finished' ? tally.props : null;
  };
  const classOf = (lastError: 'bandcamp_error' | null, lastStatus: number | null) => propsOf(lastError, lastStatus)?.status_class;
  assert.deepEqual(
    [classOf('bandcamp_error', 429), classOf('bandcamp_error', 503), classOf('bandcamp_error', null), classOf(null, 429)],
    ['4xx', '5xx', 'none', 'none'],
  );
  const codeOf = (lastStatus: number | null) => propsOf('bandcamp_error', lastStatus)?.status_code;
  assert.deepEqual(
    [codeOf(200), codeOf(400), codeOf(403), codeOf(418), codeOf(503), codeOf(0), codeOf(null), propsOf(null, 400)?.status_code],
    ['2xx', '400', '403', 'other_4xx', '5xx', 'none', 'none', 'none'],
  );
  assert.deepEqual([propsOf(null, null)?.failed_step, propsOf(null, null)?.feed_retried], ['feed_page', true]);
});
