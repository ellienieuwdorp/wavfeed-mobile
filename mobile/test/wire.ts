/// <reference types="node" />
/** Bandcamp behind the real session: a stand-in for the global `fetch` whose requests a test answers when it says so. */
import type { TestContext } from 'node:test';

import { BandcampSession } from '../src/bandcamp/session';

/** Long enough for a send, its answer and what follows it. */
export async function settle() {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((done) => setImmediate(done));
}

/** Every request that reached the wire (`sent`) and each cut there (`cut`), by its last path part. */
export function bandcamp(t: TestContext) {
  const sent: string[] = [];
  const cut: string[] = [];
  const answers = new Map<string, (response: Response | Promise<Response>) => void>();
  t.mock.method(globalThis, 'fetch', (input: string | URL, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const name = String(input).split('/').at(-1) ?? '';
      sent.push(name);
      init.signal?.addEventListener('abort', () => {
        cut.push(name);
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      });
      answers.set(name, resolve);
    }),
  );
  const answer = async (name: string, response: Response | Promise<Response> = new Response('', { status: 404 })) => {
    answers.get(name)?.(response);
    await settle();
  };
  return { session: new BandcampSession(), sent, cut, answer };
}
