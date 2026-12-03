/** Wakes from iOS's BGAppRefreshTask, through `modules/background-refresh`; Expo Go lacks the module and gets none. */
import { type NativeModule, requireOptionalNativeModule } from 'expo';

import type * as Wakes from './wakes';

declare class BackgroundRefresh extends NativeModule<{ run: (event: { id: number }) => void; expire: () => void }> {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Hands the task back to iOS, which then suspends the app. */
  finish(id: number): Promise<void>;
  isAllowed(): Promise<boolean>;
}

const native = requireOptionalNativeModule<BackgroundRefresh>('BackgroundRefresh');

export const onWake: typeof Wakes.onWake = (run) => {
  if (!native) return;
  let controller = new AbortController();
  const answer = async (id: number): Promise<void> => {
    controller = new AbortController();
    try {
      await run(controller.signal);
    } finally {
      await native.finish(id);
    }
  };
  native.addListener('expire', () => controller.abort());
  // Listening to `run` is what delivers a task that arrived first, so it comes last.
  native.addListener('run', ({ id }) => void answer(id));
};

export const startWakes: typeof Wakes.startWakes = async () => {
  await native?.start();
};

export const stopWakes: typeof Wakes.stopWakes = async () => {
  await native?.stop();
};

export const wakesAllowed: typeof Wakes.wakesAllowed = async () => (native ? native.isAllowed() : true);
