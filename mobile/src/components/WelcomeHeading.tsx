/** Welcome and the last sign-in step share the wavfeed mark, heading and introduction. */
import { Image } from 'expo-image';
import { Platform, View } from 'react-native';

import { copy } from '@/copy';
import { useTokens } from '@/theme/tokens';

import { Type } from './Type';

const ios = Platform.OS === 'ios';
const MARK = require('../../assets/images/splash-icon.png');

export function WelcomeHeading({ title, sub, onMarkDisplayed }: { title: string; sub: string; onMarkDisplayed?: () => void }) {
  const { c } = useTokens();
  return (
    <View>
      {/* Android skips the memory cache by default and would load the mark again on each step. */}
      <Image onDisplay={onMarkDisplayed} source={MARK} cachePolicy={ios ? undefined : 'memory-disk'} tintColor={c.accent} accessible accessibilityLabel={copy.welcome.mark} style={{ width: 76, height: 35 }} />
      <Type accessibilityRole="header" scale="head" style={{
        marginTop: 22, fontSize: ios ? 34 : 32, lineHeight: 39, fontWeight: ios ? '700' : '500', letterSpacing: -0.7, color: c.ink,
      }}>{title}</Type>
      <Type style={{ marginTop: 10, fontSize: 17, lineHeight: 24, color: c.sub }}>{sub}</Type>
    </View>
  );
}
