/** What the phone holds, read from the Projection (ADR-0004), above the age of the last feed read. */
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { copy } from '@/copy';
import { useLiveQuery } from '@/state/appState';
import { readOverview } from '@/store/queries';
import { scaledSize } from '@/theme/textSize';
import { useTokens } from '@/theme/tokens';

import { Cell, Group, GroupHead, Tile, TILE_PAD, TILE_ROW, TILE_SUB } from './SettingsList';
import { Type } from './Type';

const ios = Platform.OS === 'ios';
const s = copy.settings;
/** The width "Pages you follow" needs on one line at the default text size. */
const LABEL_WIDTH = 108;
/** A window's width outside the two columns of words: the card's margins, their padding and the gap. */
const AROUND = 98;
/** The head brings its own space above, so the page's gap gives it back. */
const SECTION = { marginTop: -24 };

/** The count keeps its line while the read is out, so the page does not move under the push. */
function Stat({ stat }: { stat: ReturnType<typeof s.heldPages> | null }) {
  const { c } = useTokens();
  return (
    <View accessible={stat !== null} accessibilityLabel={stat ? `${stat.count} ${stat.label}` : undefined} style={{ gap: 2 }}>
      <Type scale="head" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: 28, lineHeight: 34, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>
        {stat?.count ?? '\u00a0'}
      </Type>
      <Type style={{ ...TILE_SUB, color: c.sub }}>{stat?.label ?? '\u00a0'}</Type>
    </View>
  );
}

export function AccountStats({ checked }: { checked: string | null }) {
  const { c } = useTokens();
  const { width, fontScale } = useWindowDimensions();
  const held = useLiveQuery(readOverview);
  const wide = (width - AROUND) / 2 >= scaledSize(LABEL_WIDTH, fontScale, 'row');
  const pages = <Stat stat={held && s.heldPages(held.followCount)} />;
  const releases = <Stat stat={held && s.heldReleases(held.releaseCount)} />;
  const column = wide ? { flex: 1 } : undefined;
  const age = <Type style={{ fontSize: ios ? 15 : 14, color: c.sub }}>{checked}</Type>;
  const words = { accessibilityLabel: `${s.lastChecked}, ${checked}` };

  if (ios) {
    const rule = wide
      ? { flex: 1, paddingLeft: 16, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: c.border }
      : undefined;
    return (
      <View style={SECTION}>
        <GroupHead label={s.heldHead} />
        <Group>
          <Cell ownsFocus sub={(
            <View style={{ flexDirection: wide ? 'row' : 'column', gap: wide ? 0 : 12 }}>
              <View style={column}>{pages}</View>
              <View style={rule}>{releases}</View>
            </View>
          )} />
          {checked === null ? null : <Cell {...words} title={s.lastChecked} sub={wide ? undefined : age} trailing={wide ? age : undefined} />}
        </Group>
      </View>
    );
  }
  const tile = { paddingHorizontal: 16, paddingVertical: TILE_PAD };
  return (
    <View style={SECTION}>
      <GroupHead label={s.heldHead} />
      <Group>
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 2 }}>
          <View style={column}><Tile><View style={tile}>{pages}</View></Tile></View>
          <View style={column}><Tile><View style={tile}>{releases}</View></Tile></View>
        </View>
        {checked === null ? null : (
          <Tile>
            <View accessible {...words} style={{ ...TILE_ROW, flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16, rowGap: 2 }}>
              <Type style={{ fontSize: 16, lineHeight: 24, color: c.ink }}>{s.lastChecked}</Type>
              {age}
            </View>
          </Tile>
        )}
      </Group>
    </View>
  );
}
