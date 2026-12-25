/** The switch as the screens read it, asking for wakes or stopping them as what it says and who is signed in change. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { SAMPLE_MODE } from '@/dev/sampleMode';

import { useAppState } from './appState';
import { keepsUp, loadKeepUp, saveKeepUp, wakesWanted } from './keepUp';
import { startWakes, stopWakes, wakesAllowed } from './wakes';

export type KeepUp = {
  /** Null before an answer, undefined until the store has been read. */
  readonly answer: boolean | null | undefined;
  /** The unanswered question was turned down before release alerts. */
  readonly again: boolean;
  readonly on: boolean;
  readonly allowed: boolean;
  readonly setOn: (on: boolean) => void;
};

const KeepUpContext = createContext<KeepUp | null>(null);

/** Each start or stop waits for the one before, so the last one asked for holds. */
let settled: Promise<void> = Promise.resolve();

function wakes(wanted: boolean): void {
  settled = settled.then(wanted ? startWakes : stopWakes).catch((error: unknown) => {
    console.warn('wakes did not change:', error instanceof Error ? error.message : String(error));
  });
}

export function KeepUpProvider({ children }: { children: ReactNode }) {
  const { db, gather } = useAppState();
  const [answer, setAnswer] = useState<boolean | null | undefined>(undefined);
  const [again, setAgain] = useState(false);
  useEffect(() => {
    let alive = true;
    // If the preference cannot be read, leave updates off and let the rest of onboarding proceed.
    loadKeepUp(db).then(
      (held) => {
        if (!alive) return;
        setAnswer(held.answer);
        setAgain(held.again);
      },
      () => {
        if (alive) setAnswer(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [db]);

  const on = answer !== undefined && keepsUp(answer);
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    let latest = 0;
    const read = () => {
      const current = ++latest;
      void wakesAllowed().then((value) => {
        if (current === latest) setAllowed(value);
      }, () => undefined);
    };
    read();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    return () => { latest++; sub.remove(); };
  }, []);
  const wanted = answer === undefined ? null : wakesWanted(answer, gather);
  useEffect(() => {
    if (wanted !== null && !SAMPLE_MODE) wakes(wanted);
  }, [wanted]);

  const setOn = useCallback(
    (next: boolean) => {
      setAnswer(next);
      // A first answer that was not saved leaves updates off without asking again over the next question.
      saveKeepUp(db, next).catch(() => setAnswer(answer ?? false));
    },
    [db, answer],
  );
  const value = useMemo(() => ({ answer, again, on, allowed, setOn }), [answer, again, on, allowed, setOn]);
  return <KeepUpContext.Provider value={value}>{children}</KeepUpContext.Provider>;
}

export function useKeepUp(): KeepUp {
  const held = useContext(KeepUpContext);
  if (!held) throw new Error('useKeepUp needs a KeepUpProvider above it');
  return held;
}
