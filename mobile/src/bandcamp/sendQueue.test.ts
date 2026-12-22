/// <reference types="node" />
/**
 * The session's one-at-a-time queue against a Bandcamp standing in for the global `fetch`, on a mocked clock with the
 * gap fixed at its minimum (ADR-0001): a withdrawn request never goes out, one on the wire is cut through `fetch`'s
 * signal, a press goes ahead of the waiting requests without the gap, and the request after a press is paced again. A
 * sign-out is a press and its check: only the identity endpoint saying nobody is signed in ends the session (REL-3).
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { BandcampSession, PACING_MAX_MS, PACING_MIN_MS } from './session';

const KEY = { itemType: 'a', itemId: 1 } as const;
const url = (name: string) => `https://page.bandcamp.com/album/${name}`;

async function settle() {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((done) => setImmediate(done));
}

/** Every request that reached the wire, by its album name, each answered when the test says so. */
function bandcamp(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  t.mock.method(Math, 'random', () => 0);
  const sent: string[] = [];
  const answers = new Map<string, (response: Response | Promise<Response>) => void>();
  t.mock.method(globalThis, 'fetch', (input: string | URL, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const name = String(input).split('/').at(-1) ?? '';
      sent.push(name);
      init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
      answers.set(name, resolve);
    }),
  );
  const answer = async (name: string, response: Response | Promise<Response> = new Response('', { status: 404 })) => {
    answers.get(name)?.(response);
    await settle();
  };
  return { session: new BandcampSession(), sent, answer, tick: async (ms: number) => { t.mock.timers.tick(ms); await settle(); } };
}

const GONE = { kind: 'ok', value: { kind: 'gone', status: 404 } } as const;

test('a list without an explicit end stays due for another read', async (t) => {
  let clock = Date.now();
  t.mock.method(Date, 'now', () => (clock += 1000));
  const first = { item_cache: { following_bands: {} }, following_bands: { item_count: 1, last_token: 'one' } };
  t.mock.method(globalThis, 'fetch', async (url: string) => new Response(url.endsWith('/artists_and_labels')
    ? `<script id="pagedata" data-blob="${JSON.stringify(first).replaceAll('"', '&quot;')}"></script>`
    : JSON.stringify({ items: [] })));
  const session = new BandcampSession();
  const receive = async () => {};
  assert.deepEqual(await session.fetchFollowingBands(1, 'synthetic', receive), { kind: 'ok', value: { pages: 2, seen: 0, complete: false } });
  assert.deepEqual(await session.fetchWishlistItems(1, receive), { kind: 'ok', value: { pages: 1, seen: 0, complete: false } });
});

test('a queued request withdrawn before it goes out is never sent and costs the next one no gap', async (t) => {
  const at = bandcamp(t);
  const first = at.session.fetchReleasePage(url('first'), KEY);
  const withdrawn = new AbortController();
  const second = at.session.fetchReleasePage(url('second'), KEY, { signal: withdrawn.signal });
  const third = at.session.fetchReleasePage(url('third'), KEY);
  await settle();
  withdrawn.abort();
  assert.deepEqual(await second, { kind: 'aborted' });
  await at.answer('first');
  assert.deepEqual(await first, GONE);
  await at.tick(PACING_MIN_MS - 1);
  assert.deepEqual(at.sent, ['first']);
  await at.tick(1);
  assert.deepEqual(at.sent, ['first', 'third'], 'one gap after the first, none for the withdrawn one');
  await at.answer('third');
  assert.deepEqual(await third, GONE);
});

test('a request waits no longer than a gap after the phone\'s clock is set back', async (t) => {
  const at = bandcamp(t);
  void at.session.fetchReleasePage(url('first'), KEY);
  await settle();
  await at.answer('first');
  t.mock.timers.setTime(1_000);
  void at.session.fetchReleasePage(url('second'), KEY);
  await settle();
  await at.tick(PACING_MAX_MS);
  assert.deepEqual(at.sent, ['first', 'second']);
});

test('a request already aborted is never queued', async (t) => {
  const at = bandcamp(t);
  const answer = await at.session.fetchReleasePage(url('first'), KEY, { press: true, signal: AbortSignal.abort() });
  assert.deepEqual(answer, { kind: 'aborted' });
  assert.deepEqual(at.sent, []);
});

test('a request on the wire is cut through its fetch signal and answers aborted', async (t) => {
  const at = bandcamp(t);
  const cut = new AbortController();
  const pressed = at.session.fetchReleasePage(url('pressed'), KEY, { press: true, signal: cut.signal });
  await settle();
  assert.deepEqual(at.sent, ['pressed']);
  cut.abort();
  assert.deepEqual(await pressed, { kind: 'aborted' });
  void at.session.fetchReleasePage(url('next'), KEY);
  await at.tick(PACING_MIN_MS - 1);
  assert.deepEqual(at.sent, ['pressed'], 'a request that went out still paces the next');
  await at.tick(1);
  assert.deepEqual(at.sent, ['pressed', 'next']);
});

test('every request a gather makes is cut by its signal, and reads as unanswered', async (t) => {
  const at = bandcamp(t);
  const asks: ((signal: AbortSignal) => Promise<unknown>)[] = [
    (signal) => at.session.probeIdentity({ signal }),
    (signal) => at.session.pokeFeedPage('diggerfan', signal),
    (signal) => at.session.fetchFeedUpdates(1, 1_000, signal),
    (signal) => at.session.fetchWishlistItems(1, async () => undefined, signal),
    (signal) => at.session.fetchFollowingBands(1, 'diggerfan', async () => undefined, signal),
    (signal) => at.session.fetchBandDetails(1, signal),
  ];
  for (const [i, ask] of asks.entries()) {
    const cut = new AbortController();
    const asked = ask(cut.signal);
    await at.tick(PACING_MIN_MS);
    assert.equal(at.sent.length, i + 1);
    cut.abort();
    assert.deepEqual(await asked, { kind: 'unreachable' });
  }
});

test('a press waits for the request on the wire, then goes ahead of the waiting ones without the gap', async (t) => {
  const at = bandcamp(t);
  void at.session.fetchReleasePage(url('turn'), KEY);
  const waiting = at.session.fetchReleasePage(url('waiting'), KEY);
  const pressed = at.session.fetchReleasePage(url('pressed'), KEY, { press: true });
  await settle();
  assert.deepEqual(at.sent, ['turn'], 'one request on the wire at a time');
  await at.answer('turn');
  assert.deepEqual(at.sent, ['turn', 'pressed'], 'the press skips the gap and the queue');
  await at.answer('pressed');
  assert.deepEqual(await pressed, GONE);

  await at.tick(PACING_MIN_MS - 100);
  assert.deepEqual(at.sent, ['turn', 'pressed'], 'the request after a press still waits its gap');
  const second = at.session.fetchReleasePage(url('second'), KEY, { press: true });
  await settle();
  assert.deepEqual(at.sent, ['turn', 'pressed', 'second'], 'a press cuts short the wait of a request already pacing');
  await at.answer('second');
  assert.deepEqual(await second, GONE);
  await at.tick(PACING_MIN_MS - 1);
  assert.deepEqual(at.sent, ['turn', 'pressed', 'second']);
  await at.tick(1);
  assert.deepEqual(at.sent, ['turn', 'pressed', 'second', 'waiting'], 'paced from the last press, not the first');
  await at.answer('waiting');
  assert.deepEqual(await waiting, GONE);
});

test('one heart skips one gap and its paced write and retry stay ahead of the gather', async (t) => {
  const at = bandcamp(t);
  const item = { itemType: 'a', itemId: '4', fanId: 1, bandId: '2', releaseUrl: url('crumb'), standInUrl: null } as const;
  const turn = at.session.fetchReleasePage(url('turn'), KEY);
  const waiting = at.session.fetchReleasePage(url('waiting'), KEY);
  await settle();
  const heart = at.session.collectItem(item);
  assert.deepEqual(at.sent, ['turn']);
  await at.answer('turn');
  await turn;
  assert.deepEqual(at.sent, ['turn', 'crumb']);
  await at.answer('crumb', new Response(`<meta id="js-crumbs-data" data-crumbs='{"collect_item_cb":"first"}'>`));
  await at.tick(PACING_MIN_MS - 1);
  assert.equal(at.sent.length, 2);
  await at.tick(1);
  assert.equal(at.sent.at(-1), 'collect_item_cb');
  await at.answer('collect_item_cb', Response.json({ error: 'invalid_crumb', crumb: 'second' }, { status: 403 }));
  const logout = at.session.signOut();
  await settle();
  assert.equal(at.sent.at(-1), 'logout');
  await at.answer('logout');
  await at.tick(PACING_MIN_MS - 1);
  assert.equal(at.sent.length, 4);
  await at.tick(1);
  assert.equal(at.sent.at(-1), 'collect_item_cb');
  await at.answer('collect_item_cb', Response.json({ ok: true }));
  assert.ok((await heart).ok);
  await at.tick(PACING_MIN_MS);
  assert.equal(at.sent.at(-1), 'collection_summary');
  await at.answer('collection_summary');
  await logout;
  await at.tick(PACING_MIN_MS);
  assert.equal(at.sent.at(-1), 'waiting');
  await at.answer('waiting');
  await waiting;
});

const page = (status = 200) => new Response('<!DOCTYPE html><html></html>', { status, headers: { 'content-type': 'text/html' } });
const ended = () => Response.json({ error: true, error_message: 'must be logged in' });
const offline = () => Promise.reject(new TypeError('Network request failed'));

for (const [name, logout, check, expected] of [
  ['the page answers and the session has ended', page, ended, 'ok'],
  ['the page is refused but the WebView had ended the session', () => page(403), ended, 'ok'],
  ['the page answers 200 and a Fan is still signed in', page, () => Response.json({ fan_id: 7 }), 'unreachable'],
  ['the check answers with a page', page, page, 'unreachable'],
  ['the check answers with JSON that names no reason', page, () => Response.json({}), 'unreachable'],
  ['the check gets no answer', page, offline, 'unreachable'],
  ['there is no network', offline, offline, 'unreachable'],
] as const) {
  test(`sign-out is ${expected} when ${name}`, async (t) => {
    const at = bandcamp(t);
    const result = at.session.signOut();
    await at.answer('logout', logout());
    await at.tick(PACING_MIN_MS);
    await at.answer('collection_summary', check());
    assert.equal(await result, expected);
    assert.deepEqual(at.sent, ['logout', 'collection_summary']);
  });
}

test('a sign-out nobody answers gives up 30 seconds after the press, its wait in the queue included', async (t) => {
  const at = bandcamp(t);
  void at.session.fetchReleasePage(url('turn'), KEY);
  await settle();
  await at.tick(10_000);
  const logout = at.session.signOut();
  await at.tick(20_000);
  assert.deepEqual(at.sent, ['turn', 'logout']);
  await at.tick(10_000);
  assert.equal(await logout, 'unreachable');
  assert.deepEqual(at.sent, ['turn', 'logout'], 'the check is not sent once the time is up');
});
