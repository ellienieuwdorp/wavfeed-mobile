/**
 * The three tabs on Android as native tabs (the v2 client canvas, section
 * 7): Material's bottom navigation with the pill indicator behind the active icon and labels always shown. Feed's
 * crests and New releases' calendar are images with a selected state of their own, the gear the Material Symbol, all tinted by the bar. iOS uses `_layout.ios.tsx`. Each tab owns a stack for its app bar; the floating
 * player rides inside the tab's stack, above this bar (see TabStack). The tab host takes the token scheme as its day or
 * night mode in the same mount as the bar's colours, so the configuration change `Appearance.setColorScheme` sends
 * cannot restyle the bar ahead of them. The router renders an `md` glyph to an image only once the bar has mounted, so the
 * gear is rendered as this module loads and handed over ready.
 */
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { unstable_getMaterialSymbolSourceAsync } from 'expo-symbols';
import { useState } from 'react';
import type { ImageSourcePropType } from 'react-native';

import { ScreenFailed } from '@/components/Failed';
import { TabStatusProvider } from '@/components/TabStatus';
import { TAB_GLYPHS } from '@/components/tabGlyphs';
import { copy } from '@/copy';
import { useTokens } from '@/theme/tokens';

/** A screen that throws while drawing shows its fallback under the tab bar. */
export const unstable_settings = { anchor: '(feed)', screenErrorBoundary: ScreenFailed };

let gear: ImageSourcePropType | null = null;
// The size and colour the router asks for itself; the bar tints it.
void unstable_getMaterialSymbolSourceAsync('settings', 24, 'white').then((image) => { gear = image; }, () => undefined);

export default function TabsLayout() {
  return <TabStatusProvider><Tabs /></TabStatusProvider>;
}

function Tabs() {
  const { c, dark } = useTokens();
  // Fixed for the mount, so a gear that comes late never swaps the icon under the bar.
  const [settingsIcon] = useState(() => (gear === null ? { md: 'settings' as const } : { src: gear }));
  return (
    <NativeTabs
      tintColor={c.accent}
      backgroundColor={c.raised}
      indicatorColor={c.tint}
      iconColor={{ default: c.sub, selected: c.ink }}
      labelStyle={{ default: { color: c.sub, fontSize: 12, fontWeight: '500' }, selected: { color: c.ink, fontSize: 12, fontWeight: '500' } }}
      labelVisibilityMode="labeled"
      rippleColor={c.track}
      backBehavior="initialRoute"
      unstable_nativeProps={{ colorScheme: dark ? 'dark' : 'light' }}
    >
      <NativeTabs.Trigger name="(feed)">
        <NativeTabs.Trigger.Icon src={TAB_GLYPHS.feed} />
        <NativeTabs.Trigger.Label>{copy.views.feed}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="releases">
        <NativeTabs.Trigger.Icon src={TAB_GLYPHS.releases} />
        <NativeTabs.Trigger.Label>{copy.views.releases}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Icon {...settingsIcon} />
        <NativeTabs.Trigger.Label>{copy.views.settings}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
