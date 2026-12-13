/** A route carries only a transient visit number. The corresponding preview lives in this store's memory (ADR-0031). */
import { useLocalSearchParams } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useMemo, type ReactNode } from 'react';

import { isCurrent, toPlayable } from '@/components/playable';
import { PreviewProvider, usePlayerActions, usePlayerRelease } from '@/components/player/playerState';
import { useAppState } from '@/state/appState';
import { standingOf } from '@/state/standing';

import { previewPlayer, type Preview } from './visit/preview';

const previews = new WeakMap<SQLiteDatabase, { id: string; fanId: number; preview: Preview }>();

export function holdPreview(db: SQLiteDatabase, id: string, fanId: number, preview: Preview) {
  previews.set(db, { id, fanId, preview });
}

export function NoticePlayer({ children }: { children: ReactNode }) {
  const { db, gather } = useAppState();
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  const current = usePlayerRelease();
  const actions = usePlayerActions();
  const held = useMemo(() => {
    const saved = previews.get(db);
    return saved?.id === preview ? saved : undefined;
  }, [db, preview]);
  useEffect(() => () => {
    if (previews.get(db)?.id === preview) previews.delete(db);
  }, [db, preview]);
  if (!held || gather.lastError === 'other_fan' || held.fanId !== gather.identity?.fanId ||
      standingOf(gather.identity, gather.pausedReason) !== 'connected' || isCurrent(current, held.preview.row)) return children;
  const player = previewPlayer(held.preview, toPlayable(held.preview.row), actions);
  return <PreviewProvider preview={player}>{children}</PreviewProvider>;
}
