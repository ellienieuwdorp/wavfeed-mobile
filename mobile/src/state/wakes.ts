/**
 * Wakes the operating system gives wavfeed while it is closed. This base file has none; `wakes.ios.ts` and
 * `wakes.android.ts` replace it on a phone.
 */
export type WakeRun = (signal: AbortSignal) => Promise<void>;

/** Called once at module load, since a wake can start the process with no screen. `signal` aborts when time runs out. */
export function onWake(_run: WakeRun): void {}

/** Asks for wakes from now on; a second call changes nothing. */
export async function startWakes(): Promise<void> {}

export async function stopWakes(): Promise<void> {}

/** False when the phone's own settings keep wavfeed from running while closed. */
export async function wakesAllowed(): Promise<boolean> {
  return true;
}
