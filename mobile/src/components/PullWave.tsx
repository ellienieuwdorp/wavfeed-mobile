/** The title stays in place during overscroll. The wave follows the pull into the header's progress line (ADR-0030). */
import { useIsFocused } from 'expo-router';
import { createContext, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Platform, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, type GestureTouchEvent } from 'react-native-gesture-handler';
import Animated, {
  Easing, useAnimatedProps, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { scrollingHistory } from '@/lib/historyIdle';
import { useReduceMotion } from '@/player/motion';
import type { useRefresh } from '@/state/refresh';
import { useTokens } from '@/theme/tokens';

import { Progress, RELEASE_PHASE } from './tabProgress';
import { BASE, INK_WIDTH, waveform } from './waveform';

const ios = Platform.OS === 'ios';
const READY = 60;
const PULL_SURFACE = 168;
const BACK = { mass: 1, stiffness: 625, damping: 50 };
const Stroke = Animated.createAnimatedComponent(Path);

function clock(): number {
  'worklet';
  return Date.now();
}

// The last points of UIKit's rebound take over half a second. A shorter contraction
// pulls the far side of the wave across the screen while the rows are still easing.
const CONTRACT = 900;

function contract() {
  'worklet';
  return withTiming(0, { duration: CONTRACT, easing: Easing.inOut(Easing.quad) });
}

export function usePullWave({ enabled, onRefresh }: ReturnType<typeof useRefresh>) {
  const { top } = useSafeAreaInsets();
  const focused = useIsFocused();
  const active = enabled && focused;
  const reduce = useReduceMotion();
  // Let UIKit finish the current rebound. Switching off bounces mid-return snaps the rows through the wave.
  const [returning, setReturning] = useState(false);
  const release = () => {
    if (ios) setReturning(true);
    onRefresh();
  };
  const drag = useSharedValue(0);
  const scrollY = useSharedValue(-top);
  const atTop = useSharedValue(true);
  const finger = useSharedValue(0);
  const armed = useSharedValue(0);
  const handoff = useSharedValue(0);
  const noted = useSharedValue(0);
  const visible = useContext(Progress)?.visible;
  useAnimatedReaction(
    () => (visible?.get() ?? 0) > 0,
    (activeNow, before) => {
      if (activeNow && !before && handoff.get() > 0) handoff.set(contract());
    },
  );
  const track = (distance: number) => {
    'worklet';
    if (distance > 0) {
      const now = clock();
      if (now - noted.get() >= 100) {
        noted.set(now);
        scheduleOnRN(scrollingHistory);
      }
    }
    if ((drag.get() >= READY) !== (distance >= READY)) {
      const ready = distance >= READY ? 1 : 0;
      armed.set(reduce ? ready : withSpring(ready, { mass: 1, stiffness: 740, damping: 30 }));
    }
    drag.set(distance);
  };
  const finish = (accepted: boolean) => {
    'worklet';
    if (accepted && active && drag.get() >= READY) {
      // Let the actual fill take over. If the JS thread is busy, the release
      // keeps settling on the UI thread and can finish even without a gather.
      if (!reduce) {
        handoff.set(1);
        handoff.set((visible?.get() ?? 0) > 0
          ? withDelay(65, contract())
          : withSequence(withTiming(0.7, { duration: 1100 }), contract()));
      }
      scheduleOnRN(release);
    }
    armed.set(reduce ? 0 : withSpring(0, BACK));
    drag.set(reduce ? 0 : withSpring(0, BACK));
  };
  const held = useSharedValue(false);
  useEffect(() => {
    if (!focused || (!active && held.get())) {
      held.set(false);
      handoff.set(0);
      drag.set(0);
      armed.set(0);
    }
  }, [active, armed, drag, focused, handoff, held]);
  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      if (ios) held.set(active);
    },
    onScroll: (event) => {
      const y = event.contentOffset.y;
      if (!ios) {
        atTop.set(y <= 0);
        return;
      }
      scrollY.set(y);
      const distance = Math.max(0, -y - top);
      if (held.get() && active) track(distance);
    },
    onEndDrag: (event) => {
      if (!ios || !held.get() || !active) return;
      held.set(false);
      drag.set(Math.max(0, -event.contentOffset.y - top));
      finish(true);
    },
    onMomentumEnd: (event) => {
      // Catching the rows again also ends their momentum. Wait until they reach the top.
      if (ios && event.contentOffset.y >= -top - 0.5) scheduleOnRN(setReturning, false);
    },
  });
  // iOS supplies the vertical travel. Observe the finger without competing with the list's pan.
  const follow = (event: GestureTouchEvent) => {
    'worklet';
    const touch = event.allTouches[0];
    if (touch) finger.set(touch.absoluteX);
  };
  const pan = ios ? Gesture.Native().onTouchesDown(follow).onTouchesMove(follow)
    // Claim a downward pull before the native list intercepts vertical motion at the top.
    : Gesture.Pan().enabled(active).activeOffsetY(5).failOffsetY(-5).failOffsetX([-9, 9])
      .onTouchesDown((_event, manager) => {
        if (!atTop.get()) manager.fail();
      })
      .onStart(() => held.set(true))
      .onUpdate((event) => {
        finger.set(event.absoluteX);
        const dy = Math.max(0, event.translationY);
        const distance = 0.6 * dy / (1 + dy / 580);
        track(distance);
      })
      .onFinalize((_event, success) => {
        if (!held.get()) return;
        held.set(false);
        finish(success);
      });
  // On iOS the native gesture must attach directly to the scroll view to keep tracking a sideways drag.
  const wrap = (list: ReactElement) => ios ? <GestureDetector gesture={pan}>{list}</GestureDetector> : list;
  return { wrap, onScroll, pan, bounces: enabled || returning, scrollY, drag, armed, finger, handoff, reduce };
}

type Pull = ReturnType<typeof usePullWave>;
const PullContext = createContext<Pull | null>(null);

// A pooled list positions its rows independently of the title. Move them together
// on the UI thread, leaving the measured title and the scroll viewport in place.
export function usePullTranslation() {
  const pull = useContext(PullContext);
  const drag = ios ? undefined : pull?.drag;
  const shift = useAnimatedStyle(() => ({ transform: [{ translateY: drag?.get() ?? 0 }] }));
  return ios ? undefined : shift;
}

export function FixedPullTitle({ children }: { children: ReactNode }) {
  return <PullContext value={null}>{children}</PullContext>;
}

// A translated Android scroll view clips its title at the viewport edge. Move only the content below it.
export function PullSpace() {
  const gap = useContext(PullContext)?.drag;
  const space = useAnimatedStyle(() => ({ height: gap?.get() ?? 0 }));
  return <Animated.View style={space} />;
}

export function PullSurface({ pull, children }: { pull: Pull; children: ReactNode }) {
  const { pan } = pull;
  return (
    <PullContext value={pull}>
      {ios ? children : (
        <GestureDetector gesture={pan}>
          <View style={{ flex: 1 }}>{children}</View>
        </GestureDetector>
      )}
    </PullContext>
  );
}

export function Separator({ pull }: { pull: Pull }) {
  const { c } = useTokens();
  const { width, height } = useWindowDimensions();
  const { drag, armed, finger, handoff, reduce } = pull;
  const progress = useContext(Progress);
  const fill = progress?.fill;
  const visible = progress?.visible;
  const signal = progress?.signal;
  const phase = progress?.phase;
  const level = progress?.level;
  const emphasis = progress?.emphasis;
  // The shared paths are already live when a native tab becomes visible before focus.
  const curve = useDerivedValue(() => {
    const distance = drag.get();
    const release = reduce ? 0 : handoff.get();
    if (distance === 0 && release === 0 && signal) return signal.get();
    const shown = (visible?.get() ?? 0) > 0;
    const active = !reduce && phase !== undefined && shown;
    const touch = reduce ? 0.5 : Math.max(0, Math.min(1, finger.get() / width));
    return waveform(
      width, distance, touch, armed.get(), release,
      // The last gather leaves its full line behind, which would hold the released wave flat until the next one starts.
      shown ? fill?.get() ?? 0 : 0, active ? phase.get() : RELEASE_PHASE,
      active ? level?.get() ?? 0 : 0, active ? emphasis?.get() ?? 0 : 0,
    );
  });
  const track = useAnimatedProps(() => {
    const strength = Math.min(1, drag.get() / READY);
    const ready = armed.get();
    const active = visible?.get() ?? 0;
    const idle = 0.55 + 0.17 * strength + 0.28 * ready;
    const busy = 0.38 + 0.22 * Math.max(handoff.get(), emphasis?.get() ?? 0) + 0.15 * strength;
    const strokeOpacity = Math.min(1, idle + active * (busy - idle));
    const strokeWidth = 1.5 + 0.6 * strength + 0.65 * ready;
    return { d: curve.get().track, strokeOpacity, strokeWidth };
  });
  const ink = useAnimatedProps(() => ({ d: curve.get().ink, strokeOpacity: visible?.get() ?? 0 }));
  // Both strokes share one Android bitmap. A deep pull gets extra room in steps.
  const surface = useAnimatedStyle(() => {
    const distance = drag.get();
    const needed = Math.ceil((distance + BASE * 2) / PULL_SURFACE) * PULL_SURFACE;
    return { height: distance > 0 ? Math.min(height, needed) : BASE * 2 };
  });
  return (
    <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={[{ position: 'absolute', top: -BASE, left: 0, width }, surface]}>
      <Svg width={width} height="100%">
        <Stroke stroke={c.accent} strokeLinecap="round" fill="none" animatedProps={track} />
        <Stroke stroke={c.accent} strokeWidth={INK_WIDTH} strokeLinecap="round" fill="none" animatedProps={ink} />
      </Svg>
    </Animated.View>
  );
}
