/** Native scroll and sticky week collisions, with a small pool of reusable Release views.
 * A screen reader keeps FlatList's focus retention and a reminder visit its native anchor. */
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { FlatList, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, { createAnimatedComponent, useAnimatedScrollHandler, useComposedEventHandler } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useScreenReader } from '@/lib/a11y';
import { scrollingHistory } from '@/lib/historyIdle';

import type { useAppBar } from './AppBar';
import { EMPTY_PLACE } from './EmptyState';
import { FilterEaseCell, useReleaseCells } from './filter/FilterEase';
import { FixedPullTitle, usePullTranslation } from './PullWave';
import { ListWidth, MIN_HEIGHT, ROW_LIST } from './ReleaseRow';
import { rowMetrics } from './rowMetrics';
import { rowWindow } from './rowWindow';
import type { useWeekBands } from './WeekHead';

type Props = {
  data: string[];
  renderItem: (at: { index: number }) => ReactElement | null;
  appBar: ReturnType<typeof useAppBar>;
  bands: ReturnType<typeof useWeekBands>['bands'];
  visit: boolean;
  footer: ReactElement | undefined;
  bottom: number;
};

const FocusList = createAnimatedComponent(FlatList<string>);

function useHistoryScroll(appBar: Props['appBar'], update?: (y: number) => void) {
  const scroll = useAnimatedScrollHandler((event, context: { y?: number; noted?: number }) => {
    const y = Math.max(0, event.contentOffset.y);
    const now = Date.now();
    if (y > 0 && now - (context.noted ?? 0) >= 100) {
      context.noted = now;
      scheduleOnRN(scrollingHistory);
    }
    if (!update) return;
    if (Math.abs(y - (context.y ?? 0)) < MIN_HEIGHT * 3 && y !== 0) return;
    if (context.y === y) return;
    context.y = y;
    scheduleOnRN(update, y);
  });
  return useComposedEventHandler([appBar.scroll.onScroll ?? null, scroll]);
}

export function ReleaseWindow(props: Props) {
  const reader = useScreenReader();
  if (!reader && !props.visit) return <Pool {...props} />;
  return <Flow {...props} />;
}

function Flow({ data, renderItem, appBar, bands, visit, footer, bottom }: Props) {
  const onScroll = useHistoryScroll(appBar);
  const cells = useReleaseCells(MIN_HEIGHT);
  return appBar.wrap(
    <FocusList data={data} renderItem={renderItem} keyExtractor={key => key}
      maintainVisibleContentPosition={visit ? { minIndexForVisible: 0 } : undefined}
      {...ROW_LIST} {...cells} {...bands} {...appBar.scroll} onScroll={onScroll} contentInsetAdjustmentBehavior="automatic"
      ListFooterComponent={footer} ListFooterComponentStyle={EMPTY_PLACE}
      contentContainerStyle={{ ...EMPTY_PLACE, paddingBottom: bottom }} />,
  );
}

const Row = memo(function Row({ index, renderItem, top, slot, touch, measure }: Pick<Props, 'renderItem'> & {
  index: number; top: number; slot: number; touch: (slot: number) => void; measure: (height: number) => void;
}) {
  const onTouchStart = useCallback(() => touch(slot), [touch, slot]);
  const onLayout = useCallback((event: LayoutChangeEvent) => measure(event.nativeEvent.layout.height), [measure]);
  return (
    <FilterEaseCell pooled style={{ position: 'absolute', top, left: 0, right: 0 }}
      onTouchStart={onTouchStart}
      onLayout={onLayout}>
      {renderItem({ index })}
    </FilterEaseCell>
  );
});

const FixedContent = memo(function FixedContent({ index, renderItem, fixedTitle }: Pick<Props, 'renderItem'> & {
  index: number; fixedTitle?: boolean;
}) {
  const content = renderItem({ index });
  return fixedTitle ? <FixedPullTitle>{content}</FixedPullTitle> : content;
});

const FixedCell = memo(function FixedCell({ cellKey, index, top, renderItem, measure, shift, fixedTitle }: Pick<Props, 'renderItem'> & {
  cellKey: string; index: number; top: number; measure: (key: string, height: number) => void;
  shift?: ReturnType<typeof usePullTranslation>; fixedTitle?: boolean;
}) {
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    measure(cellKey, event.nativeEvent.layout.height);
  }, [cellKey, measure]);
  return (
    <FilterEaseCell shift={shift} style={{ position: 'absolute', top, left: 0, right: 0 }} onLayout={onLayout}>
      <FixedContent index={index} renderItem={renderItem} fixedTitle={fixedTitle} />
    </FilterEaseCell>
  );
});

function Pool({ data, renderItem, appBar, bands, footer, bottom }: Props) {
  const { width, height } = useWindowDimensions();
  const shift = usePullTranslation();
  const [metrics] = useState(() => rowMetrics(MIN_HEIGHT));
  const top = useRef(0);
  // A swipe commit or open menu can outlive touch end. Retire that slot when it leaves the window.
  const touched = useRef(new Set<number>());
  const frame = useRef<number | null>(null);
  const [range, setRange] = useState(() => rowWindow(data, metrics, 0, height));
  if (range.keys !== data) setRange(rowWindow(data, metrics, range.y, height, range));

  const flush = useCallback(() => {
    frame.current = null;
    const held = new Set(touched.current);
    const y = top.current;
    setRange(old => rowWindow(old.keys, metrics, y, height, old, held));
  }, [metrics, height]);

  // Coalesce bursty scroll and layout notifications to at most one window update per frame.
  const schedule = useCallback((y: number) => {
    top.current = y;
    if (frame.current === null) frame.current = requestAnimationFrame(flush);
  }, [flush]);

  useLayoutEffect(() => {
    flush();
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [flush]);

  useLayoutEffect(() => {
    const live = new Set(range.cells.map(cell => cell.slot));
    for (const slot of touched.current) if (!live.has(slot)) touched.current.delete(slot);
  }, [range]);
  const onScroll = useHistoryScroll(appBar, schedule);
  const touch = useCallback((slot: number) => { touched.current.add(slot); }, []);
  const measureRow = useCallback((measured: number) => {
    if (metrics.measure('row', measured)) schedule(top.current);
  }, [metrics, schedule]);
  const measureFixed = useCallback((key: string, measured: number) => {
    if (metrics.measure(key, measured)) schedule(top.current);
  }, [metrics, schedule]);

  let headerCell: ReactElement | null = null;
  const bodyCells: ReactElement[] = [];
  const weekCells: ReactElement[] = [];
  for (const { key, index, slot, top: y, sticky: pin } of range.cells) {
    if (slot !== undefined) {
      bodyCells.push(<Row key={slot} slot={slot} index={index} top={y} renderItem={renderItem} touch={touch} measure={measureRow} />);
      continue;
    }
    if (key === 'header') {
      headerCell = <FixedCell key={key} cellKey={key} index={index} top={y} renderItem={renderItem} measure={measureFixed} fixedTitle={!!shift} />;
      continue;
    }
    if (pin) {
      // ScrollView reads style directly off stickyHeaderIndices children to position ScrollViewStickyHeader.
      weekCells.push(
        <FilterEaseCell key={key} shift={shift} style={{ position: 'absolute', top: y, left: 0, right: 0 }}
          onLayout={(event) => measureFixed(key, event.nativeEvent.layout.height)}>
          <FixedContent index={index} renderItem={renderItem} />
        </FilterEaseCell>,
      );
      continue;
    }
    bodyCells.push(<FixedCell key={key} cellKey={key} index={index} top={y} renderItem={renderItem} measure={measureFixed} />);
  }
  const weekStart = headerCell ? 2 : 1;
  const weekCount = weekCells.length;
  const sticky = useMemo(
    () => Array.from({ length: weekCount }, (_, i) => weekStart + i),
    [weekStart, weekCount],
  );

  const contentContainerStyle = useMemo(() => ({ ...EMPTY_PLACE, paddingBottom: bottom }), [bottom]);
  const bodyStyle = useMemo(() => ({ height: range.total }), [range.total]);

  return (
    <ListWidth value={width}>
      {appBar.wrap(
        <Animated.ScrollView {...appBar.scroll} onScroll={onScroll} removeClippedSubviews={false} contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={contentContainerStyle}
          stickyHeaderIndices={sticky} StickyHeaderComponent={bands.StickyHeaderComponent}>
          {/* Translate shelf, gaps and pooled rows as one layer on Android while keeping sticky weeks as direct ScrollView children. */}
          {shift ? (
            <Animated.View pointerEvents="box-none" style={[bodyStyle, shift]}>
              {bodyCells}
            </Animated.View>
          ) : (
            <View pointerEvents="box-none" style={bodyStyle}>
              {bodyCells}
            </View>
          )}
          {headerCell}
          {weekCells}
          {shift ? <Animated.View style={[EMPTY_PLACE, shift]}>{footer}</Animated.View> : footer}
        </Animated.ScrollView>,
      )}
    </ListWidth>
  );
}
