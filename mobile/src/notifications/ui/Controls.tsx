/** Setup and Settings share a permission card and four topics. Each switch reveals its own controls (ADR-0031). */
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/Glyph';
import { NativeSwitch } from '@/components/NativeSwitch';
import { Segmented } from '@/components/Segmented';
import { Group, GroupHead, Tile } from '@/components/SettingsList';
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
        <View aria-hidden style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.tint, alignItems: 'center', justifyContent: 'center' }}>
          <Glyph name="bell" size={20} weight="medium" colour={c.accentText} />
        </View>
        <Type style={{ flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', color: c.ink }}>{words.enable}</Type>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <NativeSwitch label={words.enable} value={on} onChange={toggle} />
        </View>
      </Pressable>
      <Reveal on={!!detail}>
        {detail ? (
          <View style={{ marginHorizontal: 16, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: action ? 4 : 14 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {recover ? <View aria-hidden style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: c.wishlist }} /> : null}
              <Type accessibilityLiveRegion="polite" style={{ ...detailText, flex: 1, color: c.sub }}>{detail}</Type>
            </View>
            {action ? (
              <Pressable onPress={action} disabled={busy} accessibilityRole="button" android_ripple={ripple(c.track)}
                style={({ pressed }) => ({ minHeight: ios ? 44 : 48, justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
                <Type style={{ color: c.accentText, fontSize: ios ? 17 : 14, fontWeight: ios ? '400' : '500' }}>
                  {recover ? copy.settings.openSettings : copy.failed.tryAgain}
                </Type>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </Reveal>
    </View>
  );
}

function TopicLabel({ title, detail }: { title: string; detail: string }) {
  const { c } = useTokens();
  return (
    <View style={{ flex: 1, gap: 3 }}>
      <Type style={{ fontSize: ios ? 17 : 16, lineHeight: 22, fontWeight: ios ? '600' : '500', color: c.ink }}>{title}</Type>
      <Type style={{ ...detailText, color: c.sub }}>{detail}</Type>
    </View>
  );
}

function Topic({ title, detail, on, toggle, children, show }: {
  title: string; detail: string; on: boolean; toggle: (value: boolean) => void; children: ReactNode; show: Show;
}) {
  const { c } = useTokens();
  const control = <NativeSwitch label={title} value={on} onChange={toggle} />;
  const content = (
    <>
      <Pressable accessible={!ios} accessibilityRole={ios ? undefined : 'switch'} accessibilityState={ios ? undefined : { checked: on, expanded: on }}
        accessibilityLabel={ios ? undefined : title} accessibilityHint={ios ? undefined : detail} onPress={() => toggle(!on)} android_ripple={ripple(c.track)}
        style={({ pressed }) => ({ ...row, opacity: pressedOpacity(pressed) })}>
        <TopicLabel title={title} detail={detail} />
        {ios ? control : <View pointerEvents="none">{control}</View>}
      </Pressable>
      <Reveal on={on} show={show}>
        <View style={{
          marginHorizontal: 16, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth,
          paddingVertical: ios ? 10 : 9, gap: ios ? 6 : 4,
        }}>
          {children}
        </View>
      </Reveal>
    </>
  );
  if (!ios) return <Tile>{content}</Tile>;
  return (
    <>
      {content}
      <View style={{ height: StyleSheet.hairlineWidth, marginLeft: 16, backgroundColor: c.border }} />
    </>
  );
}

export function Controls({ p, change, now, show, choosePages }: {
  choosePages: () => void; show: Show; p: Preferences; change: (patch: Partial<Preferences>) => void; now: Date;
}) {
  const { c } = useTokens();
  const [lastWishlist, setLastWishlist] = useState<'ask' | 'always'>('ask');
  const [lastFrequency, setLastFrequency] = useState<'weekly' | 'daily'>('weekly');
  const wishlist = p.wishlist === 'off' ? lastWishlist : p.wishlist;
  const frequency = p.frequency === 'off' ? lastFrequency : p.frequency;
  const count = Object.keys(p.pages).length;
  return (
    <>
      <GroupHead label={words.topics} />
      <Group>
        <Topic show={show} title={words.friday} detail={words.details.friday} on={p.friday} toggle={(friday) => change({ friday })}>
          <Friday p={p} now={now} change={change} />
        </Topic>
        <Topic show={show} title={frequency === 'weekly' ? words.roundup : words.dailyRoundup}
          detail={p.friday && p.frequency === 'weekly' && p.weekday === 5 ? words.details.combined : words.details.roundup}
          on={p.frequency !== 'off'} toggle={(on) => {
            setLastFrequency(frequency);
            change({ frequency: on ? frequency : 'off' });
          }}>
          <Roundup p={p} frequency={frequency} change={change} />
        </Topic>
        <Topic show={show} title={words.wishlist} detail={words.details.wishlist} on={p.wishlist !== 'off'} toggle={(on) => {
          setLastWishlist(wishlist);
          change({ wishlist: on ? wishlist : 'off' });
        }}>
          <Segmented compact value={wishlist} onChange={(value) => change({ wishlist: value })}
            segments={[{ key: 'ask', label: words.ask }, { key: 'always', label: words.always }]} />
        </Topic>
        <Tile>
          <Pressable onPress={choosePages} accessibilityRole="button" accessibilityLabel={words.pages}
            accessibilityHint={words.pageHelp} accessibilityValue={{ text: words.count(count) }} android_ripple={ripple(c.track)}
            style={({ pressed }) => ({ ...row, gap: 8, opacity: pressedOpacity(pressed) })}>
            <TopicLabel title={words.pages} detail={words.pageHelp} />
            <Type style={{ color: c.sub, fontSize: ios ? 17 : 16 }}>{count}</Type>
            <Glyph name="chevron" size={ios ? 14 : 22} colour={c.sub} />
          </Pressable>
        </Tile>
      </Group>
    </>
  );
}
