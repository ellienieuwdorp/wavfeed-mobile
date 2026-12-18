/** A combined exit waits for Bandcamp to answer before removing anything on the phone (ADR-0001, ADR-0031). */
import { Image } from 'expo-image';
import { useRef, useState } from 'react';

import { SignOutWebView } from '@/bandcamp/SignInWebView';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { reconcile } from '@/notifications/runtime';
import { useSharing } from '@/tally/Sharing';

import { useAppState } from './appState';
import { removeAfterGather } from './gather';
import { patchGather } from './gatherSink';
import { standingOf } from './standing';

type Action = 'signOut' | 'both' | 'remove';

export function useAccountActions() {
  const app = useAppState();
  const usage = useSharing();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<Action | null>(null);
  const active = useRef(false);

  const finish = async (action: Action) => {
    let signedOut = false;
    try {
      if (action !== 'remove') {
        const result = await app.session.signOut();
        usage.track({ name: 'signed_out', props: { result } });
        if (result !== 'ok') {
          setError('signOut');
          return;
        }
        await patchGather(app, { pausedReason: 'not_connected' });
        signedOut = true;
        await reconcile(app.db);
        if (action === 'signOut') return;
      }
      await usage.trackAndFlush({ name: 'store_removed', props: {} });
      await removeAfterGather(app.db, app.removeStore);
      await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]).catch(() => undefined);
    } catch {
      setError(signedOut ? 'both' : action === 'remove' ? 'remove' : 'signOut');
    } finally {
      active.current = false;
      setBusy(null);
    }
  };

  const run = (action: Action) => {
    if (active.current) return;
    if (action !== 'remove' && standingOf(app.gather.identity, app.gather.pausedReason) !== 'connected') return;
    active.current = true;
    setError(null);
    setBusy(action);
    if (action === 'remove' || SAMPLE_MODE) void finish(action);
  };
  // Both the WebView and the shared request jar need to visit the logout URL.
  const logoutView = !SAMPLE_MODE && busy !== null && busy !== 'remove'
    ? <SignOutWebView onDone={() => void finish(busy)} />
    : null;
  return { busy, error, run, logoutView };
}
