/** One trailing slot in both sizes of the tab title. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { copy, releasesCount } from '@/copy';
import { useSampleRefresh } from '@/dev/sampleRefresh';
import { useNow } from '@/lib/useNow';
import { useGatherDetail, useLiveQuery } from '@/state/appState';
import { useGatherProgress, useRecentStage, useSyncRunning } from '@/state/gather';
import { readStoredWalk } from '@/state/gatherSink';
import { useRefresh } from '@/state/refresh';
import { gatherStatus, type GatherStatus } from '@/state/status';
import { catalogCoverage } from '@/store/queries';
import { scaledSize } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

import { progressValue } from './CatchUp';
import { Progress, useProgress } from './tabProgress';
import { Type } from './Type';

const Status = createContext<GatherStatus | null>(null);

/** One read and one clock for every tab, including both sizes of the collapsing title. */
export function TabStatusProvider({ children }: { children: ReactNode }) {
  const { revision, withHistory, batch } = useGatherProgress();
  const gather = useGatherDetail();
  const running = useSyncRunning();
  // Only walk revisions move initial progress. Catalog coverage also follows Projection folds.
  const held = useLiveQuery(async (db) => ({
    walk: gather.initialWalkDone ? null : await readStoredWalk(db),
    coverage: gather.initialWalkDone ? await catalogCoverage(db) : null,
  }), `${running}:${gather.initialWalkDone}:${revision}`, false, gather.initialWalkDone ? 'live' : 'key');
  const preview = useSampleRefresh();
  const stage = useRecentStage();
  const recent = preview?.recent ?? stage;
  const now = useNow();
  const next = preview && gather.initialWalkDone && !gather.pausedReason
    ? gatherStatus({ ...gather, phase: preview.phase, lastSuccessAt: preview.finishedAt }, preview.finishedAt === null, null, null, now)
    : gatherStatus(gather, running, held?.walk ?? null, held?.coverage ?? null, now, withHistory, batch);
  // Preserve progress between turns and tabs. Only a successful gather gets a final stroke.
  const [peak, setPeak] = useState(0);
  const fraction = recent === null ? next?.fraction ?? 0 : peak;
  const finishing = recent === null && peak > 0 && next?.kind === 'current';
  const fill = finishing ? 1 : fraction === 0 || peak === 1 ? fraction : Math.max(peak, fraction);
  if (fill !== peak) setPeak(fill);
  useEffect(() => {
    if (!finishing) return;
    const timer = setTimeout(() => setPeak(0), 450);
    return () => clearTimeout(timer);
  }, [finishing]);
  // A pull at the head gets the words. The fill still belongs to history.
  const activity = recent === 'feed' ? copy.catchUp.recent : copy.catchUp.dates;
  const status: GatherStatus | null = recent !== null
    ? { kind: 'progress', label: activity, spoken: activity, compact: activity, fraction: fill }
    : next && fill > 0 ? { ...next, fraction: fill } : next;
  const progress = useProgress(status?.fraction ?? null, recent !== null);
  return <Status value={status}><Progress value={progress}>{children}</Progress></Status>;
}

export function TabStatus({ tab, count }: { tab: keyof typeof copy.views; count: number | null }) {
  const status = useContext(Status);
  const refresh = useRefresh(tab);
  const { c } = useTokens();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const note = count === null ? null : releasesCount(count);
  const value = progressValue(status?.fraction ?? null);
  const active = value !== undefined;
  const maxWidth = scaledSize(144, fontScale, 'head');
  const rest = scaledSize(4, fontScale, 'head');
  if (!status && !note) return null;
  const showCount = note !== null && (status === null || status.kind === 'pending' || status.kind === 'current');
  // Leave one point for layout rounding. Use the same budget for every month so the label stays steady.
  const compact = width < scaledSize(124, fontScale, 'head') - 1;
  const label = active
    ? compact ? status?.compact ?? `${value.now}%` : status?.label
    : showCount ? note : status?.label;
  const spoken = [note, status?.spoken].filter(Boolean).join('. ');
  const canRefresh = refresh.enabled;
  return (
    <View
      accessible
      accessibilityRole={active ? 'progressbar' : 'text'}
      accessibilityLabel={spoken}
      accessibilityValue={value}
      accessibilityActions={canRefresh ? [{ name: 'refresh', label: copy.catchUp.refresh }] : undefined}
      onAccessibilityAction={canRefresh ? refresh.onRefresh : undefined}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        flex: 1, marginLeft: 'auto', minWidth: scaledSize(60, fontScale, 'head'),
        maxWidth, height: scaledSize(18, fontScale, 'head'),
      }}
    >
      <Type scale="head" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}
        style={{ position: 'absolute', bottom: -rest, left: 0, right: 0, fontSize: 14, lineHeight: 18,
          fontVariant: ['tabular-nums'], color: c.sub, textAlign: 'right', includeFontPadding: false }}>
        {active && width === 0 ? null : label}
      </Type>
    </View>
  );
}
