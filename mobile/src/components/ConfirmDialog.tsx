/** Material's alert dialog through @expo/ui, for Android: open while mounted, and anything but the yes answers no. */
import { AlertDialog, Host, Text, TextButton } from '@expo/ui/jetpack-compose';
import { useRef } from 'react';

import { useTokens } from '@/theme/tokens';

type Props = { title: string; body: string; no: string; yes: string; danger?: boolean; onAnswer: (yes: boolean) => void };

export function ConfirmDialog({ title, body, no, yes, danger = false, onAnswer }: Props) {
  const { c, dark } = useTokens();
  // The dialog takes presses until React unmounts it, so only the first one counts.
  const answered = useRef(false);
  const answer = (said: boolean) => {
    if (answered.current) return;
    answered.current = true;
    onAnswer(said);
  };
  const button = (label: string, said: boolean, colour: string) => (
    <TextButton onClick={() => answer(said)} colors={{ contentColor: colour }}>
      <Text style={{ typography: 'labelLarge' }}>{label}</Text>
    </TextButton>
  );
  return (
    <Host matchContents colorScheme={dark ? 'dark' : 'light'} seedColor={c.accent} style={{ position: 'absolute' }}>
      <AlertDialog colors={{ containerColor: c.surface, titleContentColor: c.ink, textContentColor: c.sub }} tonalElevation={0} onDismissRequest={() => answer(false)}>
        <AlertDialog.Title>
          <Text style={{ typography: 'headlineSmall' }}>{title}</Text>
        </AlertDialog.Title>
        <AlertDialog.Text>
          <Text style={{ typography: 'bodyMedium' }}>{body}</Text>
        </AlertDialog.Text>
        <AlertDialog.DismissButton>{button(no, false, c.accentText)}</AlertDialog.DismissButton>
        <AlertDialog.ConfirmButton>{button(yes, true, danger ? c.danger : c.accentText)}</AlertDialog.ConfirmButton>
      </AlertDialog>
    </Host>
  );
}
