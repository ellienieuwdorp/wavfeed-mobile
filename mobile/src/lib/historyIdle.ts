/** A moving release list has first use of JS. A deadline also expires after an interrupted
 * fling, a tab change or a missed end event. Only history reads wait, never writes or taps. */
const QUIET_MS = 400;
let until = 0;

export function scrollingHistory() {
  until = Date.now() + QUIET_MS;
}

export function historyDelay(extra = 0) {
  return Math.max(0, Math.min(QUIET_MS + extra, until + extra - Date.now()));
}

export async function yieldHistory(history = true) {
  do {
    await new Promise(resolve => setTimeout(resolve, history ? historyDelay() : 0));
  } while (history && historyDelay() > 0);
}
