/** One trailing slot in both sizes of the tab title. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { copy, releasesCount } from '@/copy';
import { useNow } from '@/lib/useNow';
import { useAppState, useLiveQuery } from '@/state/appState';
import { useGatherProgress, useSyncRunning } from '@/state/gather';
import { readStoredWalk } from '@/state/gatherSink';
import { useRefresh } from '@/state/refresh';
import { gatherStatus, type GatherStatus } from '@/state/status';
import { catalogCoverage } from '@/store/queries';
import { scaledSize } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

import { CatchUpHairline, progressValue } from './CatchUp';
import { Type } from './Type';

const Status = createContext<GatherStatus | null>(null);

/** One read and one clock for every tab, including both sizes of the collapsing title. */
export function TabStatusProvider({ children }: { children: ReactNode }) {
  const { revision, withHistory, batch } = useGatherProgress();
  const { gather } = useAppState();
  const running = useSyncRunning();
  const held = useLiveQuery(async (db) => ({
    walk: gather.initialWalkDone ? null : await readStoredWalk(db),
    coverage: gather.initialWalkDone ? await catalogCoverage(db) : null,
  }), `${running}:${gather.initialWalkDone}:${revision}`);
  const next = gatherStatus(gather, running, held?.walk ?? null, held?.coverage ?? null, useNow(), withHistory, batch);
  // Preserve progress between turns and tabs. Only a successful gather gets a final stroke.
  const [peak, setPeak] = useState(0);
  const fraction = next?.fraction ?? 0;
  const finishing = peak > 0 && next?.kind === 'current';
  const fill = finishing ? 1 : fraction === 0 || peak === 1 ? fraction : Math.max(peak, fraction);
  if (fill !== peak) setPeak(fill);
  useEffect(() => {
    if (!finishing) return;
    const timer = setTimeout(() => setPeak(0), 450);
    return () => clearTimeout(timer);
  }, [finishing]);
  const status = next && fill > 0 ? { ...next, fraction: fill } : next;
  return <Status value={status}>{children}</Status>;
}

export function TabStatus({ tab, count }: { tab: keyof typeof copy.views; count: number | null }) {
  const status = useContext(Status);
  const refresh = useRefresh(tab);
  const running = useSyncRunning();
  const { c } = useTokens();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const note = count === null ? null : releasesCount(count);
  if (!status && !note) return null;
  const value = progressValue(status?.fraction ?? null);
  const active = value !== undefined;
  const maxWidth = scaledSize(active ? 124 : 144, fontScale, 'head');
  const showCount = note !== null && (status === null || status.kind === 'pending' || status.kind === 'current');
  // Leave one point for layout rounding. Use the same budget for every month so the label stays steady.
  const compact = width < maxWidth - 1;
  const label = active
    ? compact ? status?.compact ?? `${value.now}%` : status?.label
    : showCount ? note : status?.label;
  const spoken = [note, status?.spoken].filter(Boolean).join('. ');
  const canRefresh = refresh.enabled && !running;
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
        maxWidth,
        ...(active ? { height: 18 } : { alignSelf: 'center' }),
      }}
    >
      {/* With only an absolute child, the slot's bottom is its baseline, aligned by the title row. */}
      <View style={active ? { position: 'absolute', bottom: 0, left: 0, right: 0 } : undefined}>
        <Type scale="head" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={active ? 0.9 : 0.68}
          style={{ fontSize: active ? 11.5 : 14, fontWeight: active ? '500' : '400', fontVariant: ['tabular-nums'], color: c.sub, textAlign: 'right' }}>
          {active && width === 0 ? null : label}
        </Type>
        {status?.fraction != null ? (
          <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ marginTop: 3 }}>
            <CatchUpHairline fraction={status.fraction} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
