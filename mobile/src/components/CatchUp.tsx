/** One left-anchored fill. Repeated updates retarget the running animation from its current position. */
import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';

import { useReduceMotion } from '@/player/motion';
import { useTokens } from '@/theme/tokens';

export function progressValue(fraction: number | null) {
  return fraction === null ? undefined : { min: 0, max: 100, now: Math.round(fraction * 100) };
}

export function CatchUpHairline({ fraction }: { fraction: number }) {
  const { c } = useTokens();
  const reduce = useReduceMotion();
  const [fill] = useState(() => new Animated.Value(fraction));
  useEffect(() => {
    if (reduce) {
      fill.setValue(fraction);
      return;
    }
    const ease = Animated.timing(fill, {
      toValue: fraction, duration: fraction === 1 ? 240 : 550, easing: Easing.out(Easing.poly(2)),
      useNativeDriver: true, isInteraction: false,
    });
    ease.start();
    return () => ease.stop();
  }, [fill, fraction, reduce]);
  return (
    <View style={{ height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: c.track }}>
      <Animated.View style={{ flex: 1, backgroundColor: c.accent, transformOrigin: 'left', transform: [{ scaleX: fill }] }} />
    </View>
  );
}
