/** Warm just the opening rows. A slow or missing portrait must never block the picker (ADR-0031). */
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { PixelRatio, useWindowDimensions } from 'react-native';

import { fanAvatarUrl, sizedImageUrl } from '@/lib/format';
import { useLiveQuery } from '@/state/appState';

import type { NotificationState } from '../context';
import { followedPages, selectedFirst } from './followed';

export const PORTRAIT = 40;

export function portrait(imageId: number | null) {
  const url = fanAvatarUrl(imageId);
  return url && sizedImageUrl(url, PixelRatio.getPixelSizeForLayoutSize(PORTRAIT));
}

/** `wanted` keeps the query off the launch path, where the Settings stack mounts with the other tabs. */
export function usePageList(selected: NotificationState['preferences']['pages'], open: boolean, wanted: boolean) {
  const [attempt, setAttempt] = useState(0);
  const rows = useLiveQuery(async (db) => wanted ? followedPages(db).catch(() => false as const) : null, `${wanted}:${attempt}`);
  const { height } = useWindowDimensions();
  const count = Math.min(16, Math.ceil(height / 64));
  const warmed = useRef(new Set<string>());
  useEffect(() => {
    if (open || !rows) return;
    const urls = new Set<string>();
    for (const { imageId } of selectedFirst(rows, selected).slice(0, count)) {
      const url = portrait(imageId);
      if (url && !warmed.current.has(url)) urls.add(url);
    }
    if (!urls.size) return;
    for (const url of urls) warmed.current.add(url);
    void Image.prefetch([...urls], 'memory-disk').catch(() => undefined);
  }, [count, open, rows, selected]);
  return { rows, count, retryQuery: () => setAttempt((n) => n + 1) };
}

// Wait for native display, including cache hits. Only the first group shares a reveal.
export function useFirstPortraits(rows: { id: string; imageId: number | null }[], count: number) {
  const [shown, show] = useState(false);
  const settled = useRef(new Set<string>());
  const pending = rows.slice(0, count).filter((row) => row.imageId !== null);
  const ready = shown || pending.length === 0;
  useEffect(() => {
    if (ready) return;
    const timeout = setTimeout(() => show(true), 350);
    return () => clearTimeout(timeout);
  }, [ready]);
  return {
    ready,
    finish: (id: string) => {
      settled.current.add(id);
      if (pending.every((row) => settled.current.has(row.id))) show(true);
    },
  };
}
