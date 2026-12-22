/**
 * Android's background updates question (ADR-0029) comes over first-run setup, before its notification choices
 * (ADR-0031), or over the first tab on an install that has never answered. The optional usage sheet (ADR-0021) waits
 * for another visit after setup.
 */
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { SAMPLE_MODE } from '@/dev/sampleMode';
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
  const { gather, settingUp } = useAppState();
  const { answer, setOn } = useKeepUp();
  const pathname = usePathname();

  const here = settingUp ? pathname === '/notifications' : TABS.has(pathname);
  const ready = here && standingOf(gather.identity, gather.pausedReason) === 'connected';
  const needsAnswer = Platform.OS === 'android' && !SAMPLE_MODE && answer == null;

  useUsageAsk(ready && !settingUp && !needsAnswer, pathname);
  if (!ready || !needsAnswer || answer === undefined) return null;
  return <KeepUpAsk onboarding onAnswer={setOn} />;
}

function useUsageAsk(ready: boolean, pathname: string) {
  const { db, gather, settingUp } = useAppState();
  const { canSend, loaded, sharing } = useSharing();
  const fanId = gather.identity?.fanId ?? null;
  const [deferred, setDeferred] = useState(false);
  const [usageSeen, setUsageSeen] = useState(false);
  if (settingUp && !deferred) setDeferred(true);
  const due = ready && usageAskDue({ canSend, loaded, sharing, fanId, pathname });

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
    if (!due || deferred || usageSeen) return;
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
  }, [db, due, deferred, usageSeen]);

  const clear = ready && pathname === '/' && (!canSend || (loaded && (!due || usageSeen)));
  useEffect(() => {
    if (clear && fanId !== null) return showFeedFor(fanId);
  }, [clear, fanId]);
}
