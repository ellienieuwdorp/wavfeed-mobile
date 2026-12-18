/**
 * The first tab offers Android background updates (ADR-0029), then notification setup (ADR-0031).
 * After setup, the optional usage sheet (ADR-0021) waits for another visit.
 */
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { SAMPLE_MODE } from '@/dev/sampleMode';
import { takeSetup } from '@/notifications/ui/firstRun';
import { showFeedFor } from '@/notifications/ui/firstVisit';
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

  useRemainingAsks(ready && !waiting && !askBackground, pathname);
  if (!ready || !askBackground) return null;
  return (
    <KeepUpAsk
      onboarding
      onAnswer={(on) => {
        setAnswered(true);
        setOn(on);
      }}
    />
  );
}

function useRemainingAsks(ready: boolean, pathname: string) {
  const { db, gather } = useAppState();
  const { canSend, loaded, sharing } = useSharing();
  const fanId = gather.identity?.fanId ?? null;
  const [checked, setChecked] = useState<number | null>(null);
  const [deferred, setDeferred] = useState(false);
  const [usageSeen, setUsageSeen] = useState(false);
  const due = ready && usageAskDue({ canSend, loaded, sharing, fanId, pathname });
  useEffect(() => {
    if (!ready || fanId === null || checked === fanId) return;
    let active = true;
    void takeSetup(db, fanId, () => active).then((offer) => {
      if (!active) return;
      setChecked(fanId);
      if (offer) {
        setDeferred(true);
        router.push('/notifications?setup=1');
      }
    }, () => undefined);
    return () => { active = false; };
  }, [db, ready, fanId, checked]);

  // Only a visit after returning to the tabs counts. The permission dialog can change AppState too.
  useEffect(() => {
    if (!ready || !deferred) return;
    let left = false;
    const change = AppState.addEventListener('change', (state) => {
      if (state === 'background') left = true;
      if (left && state === 'active') setDeferred(false);
    });
    return () => change.remove();
  }, [ready, deferred]);
  useEffect(() => {
    if (!due || deferred || checked !== fanId || usageSeen) return;
    let active = true;
    const present = () => {
      if (active) router.push('/usage');
    };
    readKv<boolean>(db, USAGE_ASKED_KEY)
      .then((held) => {
        if (!active) return;
        if (held !== null) return setUsageSeen(true);
        return writeKv(db, USAGE_ASKED_KEY, true).then(present);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [db, due, deferred, checked, fanId, usageSeen]);

  const clear = ready && pathname === '/' && checked === fanId && (!canSend || (loaded && (!due || usageSeen)));
  useEffect(() => {
    if (clear && fanId !== null) return showFeedFor(fanId);
  }, [clear, fanId]);
}
