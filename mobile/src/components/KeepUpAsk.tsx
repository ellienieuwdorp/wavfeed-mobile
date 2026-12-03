/**
 * Asks once on Android whether wavfeed may keep up while closed (Play's disclosure for data fetched in the background):
 * once the first walk is done, after the usage ask, and never in the Demo or over Connect. Anything but the yes leaves
 * it off, and turning the switch on in Settings asks again. Renders nothing.
 */
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Alert, Platform } from 'react-native';

import { copy } from '@/copy';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { useAppState } from '@/state/appState';
import { useKeepUp } from '@/state/KeepUpProvider';
import { standingOf } from '@/state/standing';
import { readKv } from '@/store/kv';
import { useSharing } from '@/tally/Sharing';
import { usageAskDue } from '@/tally/tally';

import { USAGE_ASKED_KEY } from './FirstRunAsk';

const a = copy.keepUpAsk;
/** Long enough for a sheet to open or close over the screen the ask would land on. */
const SETTLE_MS = 1_000;
const ELSEWHERE = new Set(['/connect', '/usage']);

export function askKeepUp(setOn: (on: boolean) => void): void {
  Alert.alert(
    a.title,
    a.body,
    [
      { text: a.no, style: 'cancel', onPress: () => setOn(false) },
      { text: a.yes, onPress: () => setOn(true) },
    ],
    { cancelable: true, onDismiss: () => setOn(false) },
  );
}

export function KeepUpAsk() {
  const { db, gather } = useAppState();
  const { canSend, loaded, sharing } = useSharing();
  const { answer, setOn } = useKeepUp();
  const pathname = usePathname();
  const shown = useRef(false);
  const usageDue = usageAskDue({ canSend, loaded, sharing, fanId: gather.identity?.fanId ?? null, pathname });
  const due =
    Platform.OS === 'android' &&
    !SAMPLE_MODE &&
    loaded &&
    answer === null &&
    gather.initialWalkDone &&
    standingOf(gather.identity, gather.pausedReason) === 'connected' &&
    !ELSEWHERE.has(pathname);
  useEffect(() => {
    if (!due || shown.current) return;
    let alive = true;
    const timer = setTimeout(() => {
      void (async () => {
        if (usageDue && (await readKv(db, USAGE_ASKED_KEY)) === null) return;
        if (!alive) return;
        shown.current = true;
        askKeepUp(setOn);
      })().catch(() => undefined);
    }, SETTLE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [db, due, usageDue, setOn]);
  return null;
}
