/** Setup and Settings share a permission card and four topics. Each switch reveals its own controls (ADR-0031). */
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { Segmented } from '@/components/Segmented';
import { Group, GroupHead, SettingsIcon, Tile } from '@/components/SettingsList';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import type { Preferences } from '../types';
import { Friday } from './Friday';
import { Reveal } from './Reveal';
import { Roundup } from './Schedule';
import { words } from './copy';

const ios = Platform.OS === 'ios';
const row = { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: ios ? 13 : 15, gap: 12 } as const;
const detailText = { fontSize: ios ? 15 : 14, lineHeight: 20 };

type Show = (bottom: number, animated: boolean) => void;

export function Master({ on, toggle, busy, detail, recover, retry }: {
  on: boolean; toggle: (next: boolean) => void; busy: boolean; detail?: string; recover?: () => void; retry?: () => void;
}) {
  const { c } = useTokens();
  const action = recover ?? retry;
  return (
    <View style={{ marginHorizontal: 16, borderRadius: ios ? 22 : 18, backgroundColor: c.surface, overflow: 'hidden' }}>
      <Pressable onPress={() => toggle(!on)} disabled={busy}
        accessibilityRole="switch" accessibilityState={{ checked: on, disabled: busy }}
        accessibilityLabel={words.enable} accessibilityHint={recover ? words.denied : undefined} android_ripple={ripple(c.track)}
        style={({ pressed }) => ({ ...row, minHeight: ios ? 62 : 64, paddingVertical: ios ? 12 : 8, opacity: pressedOpacity(pressed) })}>
        <SettingsIcon name="bell" />
        <Type style={{ flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', color: c.ink }}>{words.enable}</Type>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <NativeSwitch label={words.enable} value={on} onChange={toggle} />
        </View>
      </Pressable>
      <Reveal on={!!detail}>
        {detail ? (
          <>
            <View style={{ marginHorizontal: 16, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 12, flexDirection: 'row', gap: 8 }}>
              {recover ? <View aria-hidden style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: c.wishlist }} /> : null}
              <Type accessibilityLiveRegion="polite" style={{ ...detailText, flex: 1, color: c.sub }}>{detail}</Type>
            </View>
            {action ? (
              <Pressable onPress={action} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }} android_ripple={ripple(c.track)}
                style={({ pressed }) => ({ opacity: pressedOpacity(pressed) })}>
                <View style={{
                  marginHorizontal: 16, minHeight: ios ? 50 : 56, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12,
                  borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth,
                }}>
                  <Type style={{ flex: 1, color: c.accentText, fontSize: ios ? 17 : 16, lineHeight: 22, fontWeight: ios ? '400' : '500' }}>
                    {recover ? words.openSettings : copy.failed.tryAgain}
                  </Type>
                  {recover ? <View aria-hidden><Glyph name="external" size={ios ? 15 : 20} colour={c.accentText} /></View> : null}
                </View>
              </Pressable>
            ) : null}
          </>
        ) : null}
      </Reveal>
    </View>
  );
}

function TopicLabel({ title, detail }: { title: string; detail?: string }) {
  const { c } = useTokens();
  return (
    <View style={{ flex: 1, gap: 3 }}>
      <Type style={{ fontSize: ios ? 17 : 16, lineHeight: 22, fontWeight: ios ? '600' : '500', color: c.ink }}>{title}</Type>
      {detail ? <Type style={{ ...detailText, color: c.sub }}>{detail}</Type> : null}
    </View>
  );
}

function Line() {
  const { c } = useTokens();
  return ios ? <View style={{ height: StyleSheet.hairlineWidth, marginLeft: 16, backgroundColor: c.border }} /> : null;
}

function Topic({ title, detail, on, toggle, children, show, disabled }: {
  title: string; detail: string; on: boolean; toggle: (value: boolean) => void; children: ReactNode; show: Show; disabled: boolean;
}) {
  const { c } = useTokens();
  // The SwiftUI switch takes its own focus while it works. Everywhere else the row speaks as the switch.
  const whole = !ios || disabled;
  const content = (
    <>
      <Pressable accessible={whole} accessibilityRole={whole ? 'switch' : undefined}
        accessibilityState={whole ? { checked: on, disabled, expanded: on } : undefined}
        accessibilityLabel={whole ? title : undefined} accessibilityHint={whole ? detail : undefined}
        disabled={disabled} onPress={() => toggle(!on)} android_ripple={ripple(c.track)}
        style={({ pressed }) => ({ ...row, opacity: pressedOpacity(pressed) })}>
        <TopicLabel title={title} detail={detail} />
        <View pointerEvents={whole ? 'none' : 'auto'}><NativeSwitch label={title} value={on} onChange={toggle} /></View>
      </Pressable>
      <Reveal on={on} show={show}>
        <View pointerEvents={disabled ? 'none' : 'auto'} accessibilityElementsHidden={disabled}
          importantForAccessibility={disabled ? 'no-hide-descendants' : 'auto'}
          style={{
            marginHorizontal: 16, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth,
            paddingVertical: ios ? 10 : 9, gap: ios ? 6 : 4,
          }}>
          {children}
        </View>
      </Reveal>
    </>
  );
  return ios ? content : <Tile>{content}</Tile>;
}

export function Controls({ p, change, now, show, choosePages, disabled = false }: {
  choosePages: () => void; show: Show; p: Preferences; change: (patch: Partial<Preferences>) => void; now: Date; disabled?: boolean;
}) {
  const { c } = useTokens();
  const [lastWishlist, setLastWishlist] = useState<'ask' | 'always'>('always');
  const [lastFrequency, setLastFrequency] = useState<'weekly' | 'daily'>('weekly');
  const wishlist = p.wishlist === 'off' ? lastWishlist : p.wishlist;
  const frequency = p.frequency === 'off' ? lastFrequency : p.frequency;
  const count = Object.keys(p.pages).length;
  const shared = { show, disabled };
  return (
    <>
      <GroupHead label={words.topics} />
      <Group>
        <Topic {...shared} title={words.roundup}
          detail={p.friday && p.frequency === 'weekly' && p.weekday === 5 ? words.details.combined : words.details.roundup}
          on={p.frequency !== 'off'} toggle={(on) => {
            setLastFrequency(frequency);
            change({ frequency: on ? frequency : 'off' });
          }}>
          <Roundup p={p} frequency={frequency} change={change} />
        </Topic>
        <Line />
        <Tile>
          <Pressable onPress={choosePages} disabled={disabled} accessibilityRole="button" accessibilityLabel={words.releaseAlerts}
            accessibilityState={{ disabled }} accessibilityHint={words.pageHelp} accessibilityValue={{ text: words.count(count) }} android_ripple={ripple(c.track)}
            style={({ pressed }) => ({ ...row, gap: 8, opacity: pressedOpacity(pressed) })}>
            <TopicLabel title={words.releaseAlerts} />
            <Type style={{ color: c.sub, fontSize: ios ? 17 : 16, maxWidth: '45%', textAlign: 'right' }}>{words.pageCount(count)}</Type>
            <Glyph name="chevron" size={ios ? 14 : 22} colour={c.sub} />
          </Pressable>
        </Tile>
        <Line />
        <Topic {...shared} title={words.wishlist} detail={words.details.wishlist} on={p.wishlist !== 'off'} toggle={(on) => {
          setLastWishlist(wishlist);
          change({ wishlist: on ? wishlist : 'off' });
        }}>
          <Segmented compact value={wishlist} onChange={(value) => change({ wishlist: value })}
            segments={[{ key: 'always', label: words.always }, { key: 'ask', label: words.ask }]} />
        </Topic>
        <Line />
        <Topic {...shared} title={words.friday} detail={words.details.friday} on={p.friday} toggle={(friday) => change({ friday })}>
          <Friday p={p} now={now} change={change} />
        </Topic>
      </Group>
    </>
  );
}
