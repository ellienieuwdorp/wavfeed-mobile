/** Settings' switch for keeping up while wavfeed is closed, with what the phone's own settings allow read afresh on every return. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { copy } from '@/copy';
import { useKeepUp } from '@/state/KeepUpProvider';
import { wakesAllowed } from '@/state/wakes';

import { Group, GroupFoot, SwitchCell } from './SettingsList';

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
  return (
    <>
      <Group gapAbove>
        <SwitchCell title={s.keepUp} value={on} onChange={setOn} />
      </Group>
      <GroupFoot text={allowed ? s.keepUpFoot : s.refreshOff} />
    </>
  );
}
