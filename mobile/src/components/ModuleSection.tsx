/** Feed and Upcoming keep one heading in the same section as its content.
 * Both the title and link stay mounted as the native scroll offset crosses the band. */
import { useMemo, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { copy } from '@/copy';
import { scaledSize } from '@/theme/textSize';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { useModuleScroll } from './AppBar';
import { sectionGeometry, TAB_PAD, TITLE_SCALE } from './sectionGeometry';
import { Type } from './Type';

const ios = Platform.OS === 'ios';
const TARGET = ios ? 44 : 48;
const RUN = 28;

type Props = { title: string; more?: () => void; children: ReactNode };

export function ModuleSection({ title, more, children }: Props) {
  const { c, type } = useTokens();
  const { fontScale } = useWindowDimensions();
  const line = useModuleScroll();
  const [section, setSection] = useState({ y: 0, height: 0 });
  const [heading, setHeading] = useState(TARGET);
  const [link, setLink] = useState(0);
  const motion = useMemo(() => {
    if (!line || !section.height) return null;
    const { lift, travel } = sectionGeometry(section.height, heading, TARGET, link);
    const start = Animated.add(line.first, section.y);
    const past = Animated.subtract(line.distance, start);
    // If the first head starts near the bar, finish shrinking after it docks.
    const begin = start.interpolate({ inputRange: [RUN, RUN + 1], outputRange: [0, 1], extrapolateLeft: 'clamp' });
    const progress = Animated.subtract(line.distance, begin).interpolate({ inputRange: [0, RUN], outputRange: [0, 1], extrapolate: 'clamp' });
    return {
      move: past.interpolate({ inputRange: [0, travel], outputRange: [0, travel], extrapolate: 'clamp' }),
      fade: past.interpolate({ inputRange: [travel, travel + TAB_PAD], outputRange: [1, 0], extrapolate: 'clamp' }),
      surface: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - lift / heading] }),
      ground: Animated.multiply(progress, -lift),
      center: Animated.multiply(progress, -lift / 2),
      scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, TITLE_SCALE] }),
      rule: progress,
    };
  }, [line, section, heading, link]);

  return (
    <View style={{ paddingBottom: 14 }} onLayout={({ nativeEvent: { layout: { y, height } } }) => {
      setSection(old => old.y === y && old.height === height ? old : { y, height });
    }}>
      <Animated.View pointerEvents="box-none" onLayout={event => setHeading(event.nativeEvent.layout.height)}
        style={{ zIndex: 1, marginBottom: 2, transform: [{ translateY: motion?.move ?? 0 }] }}>
        <Animated.View style={{ ...StyleSheet.absoluteFill, backgroundColor: c.bg, transformOrigin: 'top center', transform: [{ scaleY: motion?.surface ?? 1 }] }} />
        <Animated.View pointerEvents="box-none" style={{
          minHeight: TARGET, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, paddingHorizontal: type.gutter,
          opacity: motion?.fade ?? 1,
        }}>
          <Animated.View style={{ flexBasis: scaledSize(144, fontScale, 'head'), flexGrow: 1, flexShrink: 1, paddingVertical: 5,
            transformOrigin: 'left center', transform: [{ translateY: motion?.center ?? 0 }, { scale: motion?.scale ?? 1 }] }}>
            <Type scale="head" accessibilityRole="header" style={{ fontSize: type.moduleHead, fontWeight: ios ? '700' : '600', color: c.ink }}>{title}</Type>
          </Animated.View>
          {more ? (
            <Pressable accessibilityRole="link" accessibilityLabel={copy.feed.viewMoreOf(title)} hitSlop={{ left: 12, right: 12 }}
              // Pressability can measure the link before its native translation. Allow that travel
              // only after a hit on the visible link. ScrollView still takes over vertical drags.
              pressRetentionOffset={{ top: 20, bottom: section.height + 20, left: 20, right: 20 }}
              android_ripple={ripple(c.track, 40)} onPress={more}
              style={({ pressed }) => ({ minHeight: TARGET, justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
              <Animated.View style={{ transform: [{ translateY: motion?.center ?? 0 }] }}>
                <Type onLayout={event => setLink(event.nativeEvent.layout.height)} style={{ fontSize: ios ? 15 : 14, fontWeight: '500', color: c.accentText }}>{copy.feed.viewMore}</Type>
              </Animated.View>
            </Pressable>
          ) : null}
          <Animated.View pointerEvents="none" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 1, backgroundColor: c.weekBandEdge,
            opacity: motion?.rule ?? 0, transform: [{ translateY: motion?.ground ?? 0 }] }} />
        </Animated.View>
      </Animated.View>
      {children}
    </View>
  );
}
