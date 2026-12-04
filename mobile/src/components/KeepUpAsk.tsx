/**
 * Asks once on Android whether wavfeed may keep up while closed (Play's disclosure for data fetched in the background):
 * once the first walk is done, after the usage ask, and never in the Demo or over Connect. Anything but the yes leaves
 * it off, and turning the switch on in Settings asks again.
 */
import { usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { copy } from '@/copy';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { useAppState } from '@/state/appState';
import { useKeepUp } from '@/state/KeepUpProvider';
import { standingOf } from '@/state/standing';
import { readKv } from '@/store/kv';
import { useSharing } from '@/tally/Sharing';
import { usageAskDue } from '@/tally/tally';

import { ConfirmDialog } from './ConfirmDialog';
import { USAGE_ASKED_KEY } from './FirstRunAsk';

const a = copy.keepUpAsk;
/** Long enough for a sheet to open or close over the screen the ask would land on. */
const SETTLE_MS = 1_000;
const ELSEWHERE = new Set(['/connect', '/usage']);

/** The ask, as the node to render and what opens it. */
export function useKeepUpAsk(setOn: (on: boolean) => void): { dialog: ReactNode; ask: () => void } {
  const [open, setOpen] = useState(false);
  const ask = useCallback(() => setOpen(true), []);
  const answer = (on: boolean) => {
    setOpen(false);
    setOn(on);
  };
  return { dialog: open ? <ConfirmDialog title={a.title} body={a.body} no={a.no} yes={a.yes} onAnswer={answer} /> : null, ask };
}

export function KeepUpAsk() {
  const { db, gather } = useAppState();
  const { canSend, loaded, sharing } = useSharing();
  const { answer, setOn } = useKeepUp();
  const { dialog, ask } = useKeepUpAsk(setOn);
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
        ask();
      })().catch(() => undefined);
    }, SETTLE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [db, due, usageDue, ask]);
  return dialog;
}
