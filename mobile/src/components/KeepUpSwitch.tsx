/** Settings' switch for keeping up while wavfeed is closed, with what the phone's own settings allow read afresh on every return. */
import { openSettings } from 'expo-linking';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { copy } from '@/copy';
import { useKeepUp } from '@/state/KeepUpProvider';
import { wakesAllowed } from '@/state/wakes';

import { askKeepUp } from './KeepUpAsk';
import { Cell, Group, GroupFoot, SwitchCell } from './SettingsList';

const s = copy.settings;

export function KeepUpSwitch() {
  const { on, setOn } = useKeepUp();
  const [allowed, setAllowed] = useState(true);
  useFocusEffect(
    useCallback(() => {
      const read = () => void wakesAllowed().then(setAllowed, () => undefined);
      read();
      const change = AppState.addEventListener('change', (next) => {
        if (next === 'active') read();
      });
      return () => change.remove();
    }, []),
  );
  const blocked = on && !allowed;
  // Play wants its disclosure straight before every yes.
  const turn = (next: boolean) => (next && Platform.OS === 'android' ? askKeepUp(setOn) : setOn(next));
  return (
    <>
      <Group gapAbove>
        <SwitchCell title={s.keepUp} value={on} onChange={turn} />
        {blocked ? <Cell title={s.openSettings} tone="accent" onPress={() => void openSettings().catch(() => undefined)} /> : null}
      </Group>
      <GroupFoot text={blocked ? s.refreshOff : s.keepUpFoot} />
    </>
  );
}
