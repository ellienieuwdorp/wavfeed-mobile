/** Android shows the same disclosure after sign-in and when enabling background updates in Settings (ADR-0029). */
import { copy } from '@/copy';

import { ConfirmDialog } from './ConfirmDialog';

export function KeepUpAsk({ onAnswer }: { onAnswer: (on: boolean) => void }) {
  return <ConfirmDialog {...copy.keepUpAsk} onAnswer={onAnswer} />;
}
