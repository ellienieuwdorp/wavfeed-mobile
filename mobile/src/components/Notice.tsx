/**
 * The notice line (DESIGN-UI section 12): pinned above the mini player, and to the foot of the player sheet while it is
 * up, with its action in accent and a dismiss. On iOS the raised surface under a rule; on Android Material's snackbar,
 * the platform's one transient line: 4dp corners on the inverse surface at elevation 3, 16dp from the edges, the action
 * in the inverse primary. NoticeProvider speaks each line, so drawing it twice is heard once (VIS-2). A swipe's
 * confirmation is the snackbar with its Undo and no dismiss, as the R5 swipe canvas draws it; its action dismisses it,
 * and a screen reader, which keeps it up, gets the dismiss back.
 */
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { copy } from '@/copy';
import { useScreenReader } from '@/lib/a11y';
import { dark as darkPalette, light as lightPalette, pressedOpacity, ripple, useTokens } from '@/theme/tokens';

import { Glyph } from './Glyph';
import { useNotice } from './noticeState';
import { Type } from './Type';

/** The sentence and its action share a line, and the action drops under a sentence that would get less than 140. */
const WORDS = { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' } as const;
const SENTENCE = { flex: 1, minWidth: 140 } as const;

function Snackbar({ foot }: { foot: number }) {
  const { c, dark, type } = useTokens();
  const { notice, dismiss } = useNotice();
  const screenReader = useScreenReader();
  if (!notice) return null;
  const inverse = dark ? lightPalette : darkPalette;
  const confirmation = notice.code === null;
  const act = notice.action;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, marginHorizontal: 16, marginBottom: foot, paddingLeft: 16, borderRadius: 4, backgroundColor: c.ink, boxShadow: '0 3px 6px rgba(0,0,0,0.18), 0 1px 3px rgba(0,0,0,0.12)' }}
    >
      <View style={WORDS}>
        <Type style={{ ...SENTENCE, fontSize: type.fact, lineHeight: 20, color: c.bg, paddingVertical: 14 }}>{notice.text}</Type>
        {act ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              act.onPress();
              if (confirmation) dismiss();
            }}
            android_ripple={ripple(inverse.track)}
            hitSlop={{ top: 4, bottom: 4 }}
            style={{ minHeight: 40, marginLeft: 'auto', justifyContent: 'center', paddingHorizontal: 12, marginRight: confirmation && !screenReader ? 4 : 0, borderRadius: 20, overflow: 'hidden' }}
          >
            <Type style={{ fontSize: 14, fontWeight: '500', color: c.inverseAccent }}>{act.label}</Type>
          </Pressable>
        ) : null}
      </View>
      {confirmation && !screenReader ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.notice.dismiss}
          onPress={dismiss}
          android_ripple={ripple(inverse.track, 20)}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Glyph name="dismiss" size={24} weight="regular" colour={c.bg} />
        </Pressable>
      )}
    </View>
  );
}

function Line({ foot }: { foot: number }) {
  const { c, type } = useTokens();
  const { notice, dismiss } = useNotice();
  if (!notice) return null;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 + foot, paddingLeft: type.gutter, paddingBottom: foot, backgroundColor: c.raised, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}
    >
      <View style={{ ...WORDS, columnGap: 4 }}>
        <Type style={{ ...SENTENCE, fontSize: type.fact, color: c.ink, paddingVertical: 6 }}>{notice.text}</Type>
        {notice.action ? (
          <Pressable accessibilityRole="button" onPress={notice.action.onPress} hitSlop={6} style={({ pressed }) => ({ minHeight: 44, marginLeft: 'auto', justifyContent: 'center', paddingHorizontal: 4, opacity: pressedOpacity(pressed) })}>
            <Type style={{ fontSize: type.fact, fontWeight: '600', color: c.accentText }}>{notice.action.label}</Type>
          </Pressable>
        ) : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={copy.notice.dismiss} onPress={dismiss} style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressedOpacity(pressed) })}>
        <Glyph name="dismiss" size={14} colour={c.faint} />
      </Pressable>
    </View>
  );
}

/** `foot` is the space under the line down to the screen's edge, the line's own surface on iOS and clear on Android. */
export function Notice({ foot = 0 }: { foot?: number }) {
  return Platform.OS === 'android' ? <Snackbar foot={foot} /> : <Line foot={foot} />;
}
