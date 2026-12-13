/** Settings' background updates switch, with what the phone's own settings allow read afresh on every return. On Android it is a tile of its group. */
import { openSettings } from 'expo-linking';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { copy } from '@/copy';
import { useKeepUp } from '@/state/KeepUpProvider';
import { wakesAllowed } from '@/state/wakes';

import { KeepUpAsk } from './KeepUpAsk';
import { Cell, Group, GroupFoot, SwitchCell } from './SettingsList';

const s = copy.settings;

export function KeepUpSwitch() {
  const { answer, on, setOn } = useKeepUp();
  const [asking, setAsking] = useState(false);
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
  if (answer === undefined) return null;
  const blocked = on && !allowed;
  if (Platform.OS === 'android') {
    // Play wants its disclosure straight before every yes.
    return (
      <>
        <SwitchCell
          title={s.keepUp}
          sub={s.keepUpFoot}
          value={on}
          onChange={(next) => (next ? setAsking(true) : setOn(false))}
        />
        {asking ? (
          <KeepUpAsk
            onAnswer={(accepted) => {
              setAsking(false);
              if (accepted) setOn(true);
            }}
          />
        ) : null}
      </>
    );
  }
  return (
    <>
      <Group gapAbove>
        <SwitchCell title={s.keepUp} value={on} onChange={setOn} />
        {blocked ? <Cell title={s.openSettings} tone="accent" onPress={() => void openSettings().catch(() => undefined)} /> : null}
      </Group>
      <GroupFoot text={blocked ? s.refreshOff : s.keepUpFoot} />
    </>
  );
}
