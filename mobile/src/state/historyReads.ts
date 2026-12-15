/** A large history can take longer to read than the interval between folds (ADR-0030). Finish one complete
 * view, give input up to one read's worth of quiet time, then take the newest version once. */
import { historyDelay } from '../lib/historyIdle';

export function historyReads(read: () => Promise<void>) {
  let stopped = false;
  let reading = false;
  let pending = false;
  let next = 0;
  let extra = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function request() {
    if (stopped || timer !== null) return;
    if (reading) {
      pending = true;
      return;
    }
    const wait = Math.max(next - Date.now(), next ? historyDelay(extra) : 0);
    if (wait <= 0) run();
    else timer = setTimeout(() => {
      timer = null;
      request();
    }, wait);
  }

  function run() {
    timer = null;
    reading = true;
    pending = false;
    const start = Date.now();
    void read().finally(() => {
      reading = false;
      const end = Date.now();
      const cost = Math.max(0, end - start);
      next = end + Math.min(4000, cost);
      // A large SQLite result can land during the next flick. Give expensive
      // rereads more room between gestures without holding up a first visit.
      extra = Math.min(800, cost);
      if (pending) request();
    });
  }

  return {
    request,
    stop() {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    },
  };
}
