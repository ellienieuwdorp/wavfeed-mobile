/** A large history can take longer to read than the interval between folds (ADR-0030). Finish one complete
 * view, give input up to one read's worth of quiet time, then take the newest version once. */
import { historyDelay } from '../lib/historyIdle';

export function historyReads(read: () => Promise<void>) {
  let stopped = false;
  let reading = false;
  let pending = false;
  let next = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function request() {
    if (stopped || timer !== null) return;
    if (reading) {
      pending = true;
      return;
    }
    const wait = Math.max(next - Date.now(), next ? historyDelay() : 0);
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
      next = end + Math.max(0, Math.min(4000, end - start));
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
