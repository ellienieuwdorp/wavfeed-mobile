/// <reference types="node" />
/**
 * When the sign-in sheet probes (finding FLOW-5), driven by the navigation states a WebView sends: a load start, then
 * the settled page, sometimes settled twice.
 */
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

import { loadsInSheet, PROBE_SETTLE_MS, probeGate, type PageState } from './signInProbe';

const LOGIN = 'https://bandcamp.com/login';
const RESET = 'https://bandcamp.com/forgot_password';
const LANDING = 'https://bandcamp.com/diggerfan';

let probes: number;

beforeEach(() => {
  probes = 0;
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
});

function visit(states: readonly PageState[]): ReturnType<typeof probeGate> {
  const gate = probeGate(() => {
    probes += 1;
  });
  for (const state of states) gate.navigated(state);
  return gate;
}

const load = (url: string): PageState[] => [
  { url, loading: true },
  { url, loading: false },
];

test('a page that settles past /login probes once it holds still', () => {
  visit([...load(LOGIN), ...load(LANDING)]);
  assert.equal(probes, 0);
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 1);
});

test('a detour page and the signed-in landing after it each probe, so the landing is not missed', () => {
  const gate = visit([...load(LOGIN), ...load(RESET)]);
  mock.timers.tick(PROBE_SETTLE_MS);
  for (const state of load(LANDING)) gate.navigated(state);
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 2);
});

test('a redirect chain probes once, at its end', () => {
  visit([...load(LOGIN), ...load('https://bandcamp.com/login_cb'), ...load(LANDING)]);
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 1);
});

test('the same page settling again with no load between does not probe again, and a reload does', () => {
  const gate = visit([...load(LOGIN), ...load(LANDING)]);
  mock.timers.tick(PROBE_SETTLE_MS);
  gate.navigated({ url: LANDING, loading: false });
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 1);
  for (const state of load(LANDING)) gate.navigated(state);
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 2);
});

test('the login page itself, and a gate cancelled with its sheet, never probe', () => {
  visit(load(LOGIN));
  visit([...load(LOGIN), ...load('https://bandcamp.com/login?from=menubar')]);
  visit([...load(LANDING)]).cancel();
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 0);
});

test('a refused page probes though the login page settles again after it, and never once the sheet is gone', () => {
  const gate = visit(load(LOGIN));
  gate.refused();
  gate.navigated({ url: LOGIN, loading: false });
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 1);
  gate.refused();
  gate.cancel();
  mock.timers.tick(PROBE_SETTLE_MS);
  assert.equal(probes, 1);
});

test("the captcha's frames load wherever they are hosted, and a page only on Bandcamp, marked as iOS does or not", () => {
  const captcha = 'https://www.google.com/recaptcha/api2/anchor';
  assert.equal(loadsInSheet({ url: captcha, isTopFrame: false }), true);
  for (const mark of [{}, { isTopFrame: true }]) {
    assert.equal(loadsInSheet({ url: captcha, ...mark }), false);
    for (const url of [LOGIN, RESET, LANDING]) assert.equal(loadsInSheet({ url, ...mark }), true, url);
  }
});
