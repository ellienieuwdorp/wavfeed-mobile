/** Resolve validated local taps after navigation is ready. A newer tap or a changed account retires a pending read (ADR-0031). */
import { router, useNavigationContainerRef } from 'expo-router';
import { useCallback, useLayoutEffect, useRef } from 'react';

import { useAppState } from '@/state/appState';
import { gatherRunning } from '@/state/gather';
import { endLink, startVisit } from '@/state/releaseFilter';
import { standingOf } from '@/state/standing';

import { holdPreview } from './NoticePlayer';
import type { Notice } from './types';
import { readPreview } from './visit/preview';

let sequence = 0;

function releaseKey(key: unknown) {
  return typeof key === 'string' && /^[at]:[1-9]\d*$/.test(key) && Number.isSafeInteger(Number(key.slice(2)));
}

function validTarget(target: unknown) {
  if (!target || typeof target !== 'object' || !('kind' in target)) return false;
  if (target.kind === 'player') return 'key' in target && releaseKey(target.key);
  return target.kind === 'releases' && 'keys' in target && Array.isArray(target.keys) && target.keys.every(releaseKey) &&
    'label' in target && typeof target.label === 'string' && (!target.keys.length || target.label.trim().length > 0);
}

function showReleases(navigation: ReturnType<typeof useNavigationContainerRef>) {
  const state = navigation.getRootState();
  const root = state.routes[state.index];
  const current = root?.name === '__root' ? root.state?.routes[root.state.index ?? 0] : root;
  if (current?.name !== '(tabs)') {
    router.dismissTo('/releases');
    return;
  }
  const stack = current.state?.routes.find((tab) => tab.name === 'releases')?.state;
  if (!stack?.key) router.navigate('/releases');
  else navigation.dispatch({ type: 'NAVIGATE', target: stack.key, payload: { name: 'index', pop: true } });
}

export function useNoticeDestination(): (target: Notice['target']) => void {
  const navigation = useNavigationContainerRef();
  const { db, gather, runGather } = useAppState();
  const fanId = gather.lastError !== 'other_fan' && standingOf(gather.identity, gather.pausedReason) === 'connected' ? gather.identity?.fanId : undefined;
  const account = useRef<number | undefined>(undefined);
  const latest = useRef(0);
  useLayoutEffect(() => {
    account.current = fanId;
    return () => { latest.current = 0; account.current = undefined; endLink(db); };
  }, [db, fanId]);

  return useCallback((target: Notice['target']) => {
    const fan = account.current;
    if (fan === undefined || !validTarget(target)) return;
    const id = ++sequence;
    latest.current = id;
    const releases = (keys: readonly string[], label: string, missing = false) => {
      showReleases(navigation);
      startVisit(db, { kind: 'releases', keys, label, id, missing });
      if (!gatherRunning()) void runGather('refresh').catch(() => undefined);
    };
    if (target.kind === 'releases') {
      releases(target.keys, target.label);
    } else {
      void readPreview(db, target.key).catch(() => null).then((preview) => {
        if (latest.current !== id || account.current !== fan) return;
        if (preview === null) {
          releases([], '', true);
          return;
        }
        holdPreview(db, String(id), fan, preview);
        router.navigate({ pathname: '/player', params: { preview: String(id) } });
      });
    }
  }, [db, navigation, runGather]);
}
