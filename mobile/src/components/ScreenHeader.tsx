/** Only an active filter takes a row below the title. */
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTokens } from '@/theme/tokens';

import { AppBarIntro, AppBarTitle } from './AppBar';
import { FilterEaseLine } from './filter/FilterEase';
import { FilteredBy } from './filter/FilteredBy';
import { Type } from './Type';
import { UpdateBanner } from './UpdateBanner';

type Props = { children?: ReactNode; settings?: boolean; filteredBy?: string | null; clear?: () => void; explanation?: string | null };

export function ScreenHeader({ children, settings = false, filteredBy = null, clear, explanation }: Props) {
  const { type, c } = useTokens();
  return (
    <>
      <AppBarTitle subtitle={filteredBy}>
        {filteredBy === null ? null : (
          <View style={{ paddingHorizontal: type.gutter, paddingBottom: 12 }}>
            <FilterEaseLine key={filteredBy}><FilteredBy text={filteredBy} clear={clear} /></FilterEaseLine>
            {explanation ? <Type style={{ fontSize: type.body, color: c.sub, marginTop: 8 }}>{explanation}</Type> : null}
          </View>
        )}
      </AppBarTitle>
      <AppBarIntro>
        {settings ? <View style={{ height: 12 }} /> : null}
        <UpdateBanner hideable={!settings} />
        {children}
      </AppBarIntro>
    </>
  );
}
