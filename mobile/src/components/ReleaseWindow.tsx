/** Native scroll and sticky week collisions, with a small pool of reusable Release views.
 * A screen reader keeps FlatList's focus retention and a reminder visit its native anchor. */
import { memo, useCallback, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { FlatList, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, { createAnimatedComponent, useAnimatedScrollHandler, useComposedEventHandler } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useScreenReader } from '@/lib/a11y';
import { scrollingHistory } from '@/lib/historyIdle';

import type { useAppBar } from './AppBar';
import { EMPTY_PLACE } from './EmptyState';
import { FilterEaseCell, useReleaseCells } from './filter/FilterEase';
import { FixedPullTitle, usePullTranslation } from './PullWave';
import { MIN_HEIGHT, ROW_LIST } from './ReleaseRow';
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

const Row = memo(function Row({ index, renderItem, top, slot, touch, measure, shift }: Pick<Props, 'renderItem'> & {
  shift: ReturnType<typeof usePullTranslation>;
  index: number; top: number; slot: number; touch: (slot: number) => void; measure: (height: number) => void;
}) {
  return (
    <FilterEaseCell shift={shift} style={{ position: 'absolute', top, left: 0, right: 0 }} onTouchStart={() => touch(slot)}
      onLayout={event => measure(event.nativeEvent.layout.height)}>
      {renderItem({ index })}
    </FilterEaseCell>
  );
});

function Pool({ data, renderItem, appBar, bands, footer, bottom }: Props) {
  const { height } = useWindowDimensions();
  const shift = usePullTranslation();
  const [metrics] = useState(() => rowMetrics(MIN_HEIGHT));
  const top = useRef(0);
  const touched = useRef(new Set<number>());
  const [range, setRange] = useState(() => rowWindow(data, metrics, 0, height));
  if (range.keys !== data) setRange(rowWindow(data, metrics, range.y, height, range));

  const update = useCallback((y: number) => {
    top.current = y;
    const held = new Set(touched.current);
    setRange(old => rowWindow(old.keys, metrics, y, height, old, held));
  }, [metrics, height]);
  useLayoutEffect(() => {
    const live = new Set(range.cells.map(cell => cell.slot));
    for (const slot of touched.current) if (!live.has(slot)) touched.current.delete(slot);
  }, [range]);
  useLayoutEffect(() => update(top.current), [update]);
  const onScroll = useHistoryScroll(appBar, update);
  const touch = useCallback((slot: number) => { touched.current.add(slot); }, []);
  const measureRow = useCallback((height: number) => {
    if (metrics.measure('row', height)) update(top.current);
  }, [metrics, update]);
  const children: ReactElement[] = [];
  const sticky: number[] = [];
  for (const { key, index, slot, top: y, sticky: pin } of range.cells) {
    if (slot !== undefined) {
      children.push(<Row key={slot} slot={slot} index={index} top={y} renderItem={renderItem} touch={touch} measure={measureRow} shift={shift} />);
      continue;
    }
    if (pin) sticky.push(children.length);
    const measure = (event: LayoutChangeEvent) => {
      if (metrics.measure(key, event.nativeEvent.layout.height)) update(top.current);
    };
    const title = key === 'header';
    const content = renderItem({ index });
    children.push(
      <FilterEaseCell key={key} shift={title ? undefined : shift} style={{ position: 'absolute', top: y, left: 0, right: 0 }} onLayout={measure}>
        {title && shift ? <FixedPullTitle>{content}</FixedPullTitle> : content}
      </FilterEaseCell>,
    );
  }
  return appBar.wrap(
    <Animated.ScrollView {...appBar.scroll} onScroll={onScroll} removeClippedSubviews={false} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ ...EMPTY_PLACE, paddingBottom: bottom }}
      stickyHeaderIndices={sticky} StickyHeaderComponent={bands.StickyHeaderComponent}>
      {children}
      <View pointerEvents="none" style={{ height: range.total }} />
      <Animated.View style={[EMPTY_PLACE, shift]}>{footer}</Animated.View>
    </Animated.ScrollView>,
  );
}
