/** Only an active filter takes a row below the title. */
import { View } from 'react-native';

import { useTokens } from '@/theme/tokens';

import { AppBarTitle } from './AppBar';
import { FilterEaseLine } from './filter/FilterEase';
import { FilteredBy } from './filter/FilteredBy';
import { UpdateBanner } from './UpdateBanner';

export function ScreenHeader({ settings = false, filteredBy = null }: { settings?: boolean; filteredBy?: string | null }) {
  const { type } = useTokens();
  return (
    <>
      <AppBarTitle subtitle={filteredBy}>
        {filteredBy === null ? null : (
          <View style={{ paddingHorizontal: type.gutter, paddingBottom: 12 }}>
            <FilterEaseLine key={filteredBy}><FilteredBy text={filteredBy} /></FilterEaseLine>
          </View>
        )}
      </AppBarTitle>
      <UpdateBanner hideable={!settings} />
    </>
  );
}
