/** Settings' background updates switch, with what the phone's own settings allow read afresh on every return. On Android it is a tile of its group. */
import { openSettings } from 'expo-linking';
import { useState } from 'react';
import { Platform } from 'react-native';

import { copy } from '@/copy';
import { useKeepUp } from '@/state/KeepUpProvider';

import { KeepUpAsk } from './KeepUpAsk';
import { Cell, SwitchCell } from './SettingsList';

const s = copy.settings;

export function KeepUpSwitch() {
  const { answer, on, allowed, setOn } = useKeepUp();
  const [asking, setAsking] = useState(false);
  if (answer === undefined) return null;
  const blocked = on && !allowed;
  const android = Platform.OS === 'android';
  return (
    <>
      <SwitchCell icon="refresh" title={s.keepUp} sub={blocked ? s.refreshOff : s.keepUpFoot} value={on}
        onChange={(next) => android && next ? setAsking(true) : setOn(next)} />
      {blocked ? <Cell title={s.openSettings} tone="accent" onPress={() => void openSettings().catch(() => undefined)} /> : null}
      {asking ? (
        <KeepUpAsk onAnswer={(accepted) => {
          setAsking(false);
          if (accepted) setOn(true);
        }} />
      ) : null}
    </>
  );
}
