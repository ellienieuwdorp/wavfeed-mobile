/**
 * After sign-in the first tab offers Android background updates (ADR-0029) before the separate usage sheet (ADR-0021).
 * The saved switch answer covers both onboarding and Settings. The first history walk can still be running.
 */
import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { SAMPLE_MODE } from '@/dev/sampleMode';
import { useAppState } from '@/state/appState';
import { useKeepUp } from '@/state/KeepUpProvider';
import { standingOf } from '@/state/standing';
import { readKv, writeKv } from '@/store/kv';
import { useSharing } from '@/tally/Sharing';
import { usageAskDue } from '@/tally/tally';

import { KeepUpAsk } from './KeepUpAsk';

const USAGE_ASKED_KEY = 'usageAsked';
const TABS = new Set(['/', '/releases', '/settings']);

export function FirstRunAsk() {
  const { gather } = useAppState();
  const { answer, setOn } = useKeepUp();
  const pathname = usePathname();
  // A failed write must not reopen the dialog over the next question.
  const [answered, setAnswered] = useState(false);

  const ready = TABS.has(pathname) && standingOf(gather.identity, gather.pausedReason) === 'connected';
  const needsAnswer = Platform.OS === 'android' && !SAMPLE_MODE && !answered;
  const waiting = needsAnswer && answer === undefined;
  const askBackground = needsAnswer && answer === null;

  useUsageAsk(ready && !waiting && !askBackground, pathname);
  if (!ready || !askBackground) return null;
  return (
    <KeepUpAsk
      onAnswer={(on) => {
        setAnswered(true);
        setOn(on);
      }}
    />
  );
}

/** Only a build that can send presents the sheet. The flag survives a dismissal and goes with the store. */
function useUsageAsk(ready: boolean, pathname: string) {
  const { db, gather } = useAppState();
  const { canSend, loaded, sharing } = useSharing();
  const asked = useRef(false);
  const due = ready && usageAskDue({
    canSend,
    loaded,
    sharing,
    fanId: gather.identity?.fanId ?? null,
    pathname,
  });
  useEffect(() => {
    if (!due || asked.current) return;
    let active = true;
    const present = () => {
      if (active) router.push('/usage');
    };
    readKv<boolean>(db, USAGE_ASKED_KEY)
      .then((held) => {
        if (!active || held !== null) return;
        asked.current = true;
        return writeKv(db, USAGE_ASKED_KEY, true).then(present);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [db, due]);
}
