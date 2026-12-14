/** The title stays in place during overscroll. The wave follows the pull into the header's progress line (ADR-0030). */
import { createContext, useContext, type ReactElement, type ReactNode } from 'react';
import { Platform, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, type GestureTouchEvent } from 'react-native-gesture-handler';
import Animated, {
  Easing, useAnimatedProps, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { useReduceMotion } from '@/player/motion';
import type { useRefresh } from '@/state/refresh';
import { useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
const READY = 60;
const BACK = { mass: 1, stiffness: 625, damping: 50 };
const Stroke = Animated.createAnimatedComponent(Path);

export function usePullWave({ enabled, onRefresh }: ReturnType<typeof useRefresh>, blocked: boolean, titleTop: number) {
  const { top } = useSafeAreaInsets();
  const active = enabled && !blocked;
  const reduce = useReduceMotion();
  const gap = useSharedValue(0);
  const drag = useSharedValue(0);
  const atTop = useSharedValue(true);
  const pulse = useSharedValue(0);
  const slot = useSharedValue({ x: 0, y: 0 });
  const finger = useSharedValue(0);
  const flight = useSharedValue(1);
  const armed = useSharedValue(0);
  const track = (distance: number) => {
    'worklet';
    if (flight.get() < 1) flight.set(1);
    if ((drag.get() >= READY) !== (distance >= READY)) {
      const ready = distance >= READY ? 1 : 0;
      armed.set(reduce ? ready : withSpring(ready, { mass: 1, stiffness: 740, damping: 30 }));
    }
    drag.set(distance);
  };
  const finish = (accepted: boolean) => {
    'worklet';
    if (accepted && active && drag.get() >= READY) {
      scheduleOnRN(onRefresh);
      if (!reduce) {
        flight.set(0);
        flight.set(withTiming(1, { duration: 330, easing: Easing.linear }, (done) => {
          if (done) pulse.set(withSequence(withTiming(0.65, { duration: 65 }), withSpring(0, BACK)));
        }));
      }
    }
    armed.set(0);
    drag.set(reduce ? 0 : withSpring(0, BACK));
    if (!ios) gap.set(reduce ? 0 : withSpring(0, BACK));
  };
  const onScroll = useAnimatedScrollHandler<{ held: boolean }>({
    onBeginDrag: (_event, ctx) => {
      ctx.held = active;
    },
    onScroll: (event, ctx) => {
      const y = event.contentOffset.y;
      if (!ios) {
        atTop.set(y <= 0);
        return;
      }
      const distance = Math.max(0, -y - top);
      gap.set(distance);
      if (ctx.held) track(distance);
    },
    onEndDrag: (event, ctx) => {
      if (!ios || !ctx.held) return;
      ctx.held = false;
      drag.set(Math.max(0, -event.contentOffset.y - top));
      finish(true);
    },
  });
  // iOS supplies the vertical travel. Observe the finger without competing with the list's pan.
  const follow = (event: GestureTouchEvent) => {
    'worklet';
    const touch = event.allTouches[0];
    if (touch) finger.set(touch.absoluteX);
  };
  const pan = ios ? Gesture.Native().onTouchesDown(follow).onTouchesMove(follow)
    : Gesture.Pan().enabled(active).activeOffsetY(9).failOffsetY(-9).failOffsetX([-14, 14])
      .onTouchesDown((_event, manager) => {
        if (!atTop.get()) manager.fail();
      })
      .onUpdate((event) => {
        finger.set(event.absoluteX);
        const dy = Math.max(0, event.translationY);
        const distance = 0.6 * dy / (1 + dy / 580);
        track(distance);
        gap.set(distance);
      })
      .onEnd((_event, success) => finish(success));
  // On iOS the native gesture must attach directly to the scroll view to keep tracking a sideways drag.
  const wrap = (list: ReactElement) => ios ? <GestureDetector gesture={pan}>{list}</GestureDetector> : list;
  return { wrap, onScroll, pan, gap, drag, flight, armed, finger, pulse, slot, reduce, origin: top + titleTop };
}

type Pull = ReturnType<typeof usePullWave>;
const PullContext = createContext<Pull | null>(null);
export const usePullTarget = () => useContext(PullContext);

// A translated Android scroll view clips its title at the viewport edge. Move only the content below it.
export function PullSpace() {
  const gap = usePullTarget()?.gap;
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
      <Wave pull={pull} />
    </PullContext>
  );
}

function smooth(value: number) {
  'worklet';
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function Wave({ pull }: { pull: Pull }) {
  const { c, type } = useTokens();
  const { width, height } = useWindowDimensions();
  const { gap, drag, flight, armed, slot, finger, reduce, origin } = pull;
  const gutter = type.gutter;
  const style = useAnimatedStyle(() => ({
    opacity: slot.get().x > 0 ? (flight.get() < 1 ? 1 : smooth((drag.get() - 3) / 22) * (0.48 + 0.52 * armed.get())) : 0,
  }));
  const path = useAnimatedProps(() => {
    const t = flight.get();
    const distance = gap.get();
    if (t === 1 && drag.get() <= 0) return { d: 'M0 0' };
    const target = slot.get();
    const span = width - 2 * gutter;
    const touch = reduce ? 0.5 : Math.max(0, Math.min(1, (finger.get() - gutter) / span));
    const merging = t < 1;
    const lift = merging ? smooth(t / 0.88) : 0;
    const ready = merging ? 1 : armed.get();
    const amplitude = Math.min(26, distance * 0.3) * (0.78 + 0.22 * ready) * (1 - lift);
    const mid = target.y;
    const dy = 15 + distance * 0.5;
    let x: number = gutter;
    let y = mid + dy;
    let d = '';
    // Horizontal tangents join adjacent crests. The outer ends stay anchored while the finger moves the middle.
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      const weight = Math.sin(Math.PI * u);
      const at = u + weight * (touch - 0.5) * 0.22;
      const near = Math.exp(-((at - touch) ** 2) * 36);
      const envelope = weight * (0.18 + 0.52 * weight + 0.55 * near);
      // Fold the right end into the track first. The tail travels below the title until it clears the words.
      const converge = merging ? smooth((t - 0.22 * (1 - u)) / 0.78) : 0;
      const nextX = (gutter + span * at) * (1 - converge) + target.x * converge;
      const rise = merging ? smooth((t - 0.46 + 0.29 * u) / (0.54 + 0.1 * u)) : 0;
      const nextY = mid + dy * (1 - rise) + (i % 2 ? 1 : -1) * amplitude * envelope;
      const handle = (nextX - x) * 0.39;
      d += i === 0 ? `M${nextX} ${nextY}` : `C${x + handle} ${y} ${nextX - handle} ${nextY} ${nextX} ${nextY}`;
      x = nextX;
      y = nextY;
    }
    return { d };
  });
  return (
    <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={[{ position: 'absolute', top: origin, left: 0 }, style]}>
      <Svg width={width} height={height / 2}>
        <Stroke stroke={c.accent} strokeWidth={2.75} strokeLinecap="round" fill="none" animatedProps={path} />
      </Svg>
    </Animated.View>
  );
}
