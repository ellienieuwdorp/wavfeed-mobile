/** Measure at the available width before opening, then scroll just enough to expose the last choice (ADR-0031). */
import { useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { useReduceMotion } from '@/player/motion';

const ease = { duration: 240, easing: Easing.inOut(Easing.cubic) };

export function Reveal({ on, show, children, lazy = false }: {
  on: boolean; lazy?: boolean; show?: (edge: number, animated: boolean) => void; children: ReactNode;
}) {
  const [height, measure] = useState(0);
  const reduce = useReduceMotion();
  const reveal = useAnimatedStyle(() => {
    const target = on ? height : 0;
    return {
      height: reduce ? target : withTiming(target, ease),
      opacity: reduce ? Number(on) : withTiming(Number(on), ease),
    };
  });
  // Existing choices must not scroll Settings on mount. A Page first mounts its controls on tap.
  const opening = useRef(lazy || !on);
  if (lazy && !height && !on) return null;
  return (
    <Animated.View style={[{ overflow: 'hidden' }, reveal]} pointerEvents={on ? 'auto' : 'none'}
      onLayout={show && ((e) => {
        if (!on) {
          opening.current = true;
          return;
        }
        if (!opening.current || !height || e.nativeEvent.layout.height < height - 1) return;
        opening.current = false;
        if (typeof e.currentTarget !== 'number') e.currentTarget.measureInWindow((_, y, __, h) => show(y + h, !reduce));
      })}
      accessibilityElementsHidden={!on} importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}>
      <View onLayout={(e) => measure(e.nativeEvent.layout.height)} style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
        {children}
      </View>
    </Animated.View>
  );
}
