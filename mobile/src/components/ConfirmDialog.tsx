/** Android's Material alert dialog through @expo/ui. Back and outside taps always cancel. Several choices stack with Cancel last. */
import { AlertDialog, Column, Host, Text, TextButton } from '@expo/ui/jetpack-compose';
import { useRef } from 'react';

import { useTokens } from '@/theme/tokens';

type Choice = { text: string; style?: 'destructive'; onPress: () => void };
type Dialog = { title: string; body: string; cancel: string; onCancel: () => void; choices: Choice[] };

export function ChoiceDialog({ title, body, cancel, onCancel, choices }: Dialog) {
  const { c, dark } = useTokens();
  // The dialog takes presses until React unmounts it, so only the first one counts.
  const answered = useRef(false);
  const answer = (press: () => void) => {
    if (answered.current) return;
    answered.current = true;
    press();
  };
  const button = ({ text, onPress, style }: Choice) => (
    <TextButton key={text} onClick={() => answer(onPress)} colors={{ contentColor: style === 'destructive' ? c.danger : c.accentText }}>
      <Text style={{ typography: 'labelLarge', textAlign: 'end' }}>{text}</Text>
    </TextButton>
  );
  const dismiss = button({ text: cancel, onPress: onCancel });
  // Material wraps long actions one by one and would put Cancel first.
  const stacked = choices.length > 1;
  return (
    <Host matchContents colorScheme={dark ? 'dark' : 'light'} seedColor={c.accent} style={{ position: 'absolute' }}>
      <AlertDialog colors={{ containerColor: c.surface, titleContentColor: c.ink, textContentColor: c.sub }} tonalElevation={0} onDismissRequest={() => answer(onCancel)}>
        <AlertDialog.Title>
          <Text style={{ typography: 'headlineSmall' }}>{title}</Text>
        </AlertDialog.Title>
        <AlertDialog.Text>
          <Text style={{ typography: 'bodyMedium' }}>{body}</Text>
        </AlertDialog.Text>
        {stacked ? null : <AlertDialog.DismissButton>{dismiss}</AlertDialog.DismissButton>}
        <AlertDialog.ConfirmButton>
          {stacked ? <Column horizontalAlignment="end">{choices.map(button)}{dismiss}</Column> : choices.map(button)}
        </AlertDialog.ConfirmButton>
      </AlertDialog>
    </Host>
  );
}

type Props = { title: string; body: string; no: string; yes: string; onAnswer: (yes: boolean) => void };

export function ConfirmDialog({ title, body, no, yes, onAnswer }: Props) {
  return <ChoiceDialog title={title} body={body} cancel={no} onCancel={() => onAnswer(false)} choices={[{ text: yes, onPress: () => onAnswer(true) }]} />;
}
