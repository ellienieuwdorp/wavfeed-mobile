/** One identity check at a time for the open sheet. Only Bandcamp's answer can confirm a Fan (ADR-0020). */
import type { AppStateStatus } from 'react-native';

import type { BandcampAnswer, Identity } from './wire';

type Answer = BandcampAnswer<Identity>;

export function signInCheck(
  probe: (signal: AbortSignal) => Promise<Answer>,
  receive: (answer: Answer, signal: AbortSignal) => Promise<void>,
  failed: () => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let running = false;
  let requests = 0;
  async function check(): Promise<void> {
    if (controller.signal.aborted) return;
    requests++;
    if (running) return;
    running = true;
    try {
      for (;;) {
        const started = requests;
        const answer = await probe(signal);
        if (signal.aborted) return;
        // A landing or a return from email may have arrived after the request went out.
        if (started !== requests && (answer.kind === 'logged_out' || answer.kind === 'unreachable')) continue;
        await receive(answer, signal);
        return;
      }
    } catch {
      if (!signal.aborted) failed();
    } finally {
      running = false;
    }
  }
  let away = false;
  function changed(next: AppStateStatus): void {
    if (next === 'background') away = true;
    if (next === 'active' && away) {
      away = false;
      void check();
    }
  }
  return { check, changed, cancel: () => controller.abort() };
}
