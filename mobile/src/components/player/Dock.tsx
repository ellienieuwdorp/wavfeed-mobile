/**
 * What floats on the bottom edge of a tab's safe area, top to bottom as DESIGN-UI section 11 stacks it: the notice line
 * (section 12), then the mini player where the iOS 26 tab bar's accessory is not carrying it.
 * The catch-up lives in the header. Lists pad past it with `useDockClearance()`. On New
 * releases (`filter`) the filter button stands on top, 16 from the right edge and 16 above whatever sits under it, and
 * the clearance takes it in, so the last row clears it. The tab bar itself never changes.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FilterButton } from '@/components/filter/FilterButton';
import { Notice } from '@/components/Notice';

import { MiniPlayer, playerInAccessory } from './MiniPlayer';
import { usePlayerRelease } from './playerState';

const GAP = 8;
const BUTTON_GAP = 16;

const Clearance = createContext(0);

export function useDockClearance(): number {
  return useContext(Clearance);
}

/** On Android the list fades into the `page` colour behind the bar, whole by its foot: 64 of the 72 down to the tab bar. */
function DockedPlayer({ page }: { page: string }) {
  const shown = usePlayerRelease() !== null;
  if (Platform.OS === 'ios' || !shown) return <MiniPlayer />;
  return (
    <View style={{ pointerEvents: 'box-none' }}>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: -GAP, pointerEvents: 'none', backgroundImage: `linear-gradient(to bottom, ${page}00, ${page} 88%)` }} />
      <MiniPlayer />
    </View>
  );
}

/** `page`: the tab's page colour, as six hex digits. */
export function WithDock({ children, page, filter = false }: { children: ReactNode; page: string; filter?: boolean }) {
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  const bottom = Platform.OS === 'ios' ? insets.bottom + GAP : GAP;
  const accessory = playerInAccessory();
  return (
    <Clearance value={height ? height + GAP : 0}>
      <View style={{ flex: 1 }}>
        {children}
        <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={{ position: 'absolute', left: 0, right: 0, bottom, gap: GAP, pointerEvents: 'box-none' }}>
          {filter ? (
            <View style={{ marginBottom: BUTTON_GAP - GAP, pointerEvents: 'box-none' }}>
              <FilterButton />
            </View>
          ) : null}
          <Notice />
          {accessory ? null : <DockedPlayer page={page} />}
        </View>
      </View>
    </Clearance>
  );
}
