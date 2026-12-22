/** A combined exit waits for Bandcamp to confirm the session ended before removing anything on the phone (ADR-0001, ADR-0031). */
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
/** `signOut` and `signOutBoth` are a sign-out Bandcamp did not confirm, `unsaved` and `both` a failure after it did. */
type Failure = Action | 'signOutBoth' | 'unsaved';

export function useAccountActions() {
  const app = useAppState();
  const usage = useSharing();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const active = useRef(false);
  const connected = standingOf(app.gather.identity, app.gather.pausedReason) === 'connected';
  const [wasConnected, setWasConnected] = useState(connected);
  if (connected !== wasConnected) {
    setWasConnected(connected);
    // Signing in again ends any line about the sign-out. A logout that was not saved never left `connected`, so its line stays.
    if (connected) setError(error === 'both' || error === 'remove' ? 'remove' : null);
  }

  const finish = async (action: Action, loaded = true) => {
    const unconfirmed = action === 'both' ? 'signOutBoth' : action;
    let signedOut = false;
    try {
      if (action !== 'remove') {
        const result = loaded ? await app.session.signOut() : 'unreachable';
        usage.track({ name: 'signed_out', props: { result } });
        if (result !== 'ok') {
          setError(unconfirmed);
          return;
        }
        signedOut = true;
        await patchGather(app, { pausedReason: 'not_connected' });
        await reconcile(app.db);
        if (action === 'signOut') return;
      }
      await usage.trackAndFlush({ name: 'store_removed', props: {} });
      await removeAfterGather(app.db, app.removeStore);
      await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]).catch(() => undefined);
    } catch {
      setError(!signedOut ? unconfirmed : action === 'both' ? 'both' : 'unsaved');
    } finally {
      active.current = false;
      setBusy(null);
    }
  };

  const run = (action: Action) => {
    if (active.current) return;
    if (action !== 'remove' && !connected) return;
    active.current = true;
    setError(null);
    setBusy(action);
    if (action === 'remove' || SAMPLE_MODE) void finish(action);
  };
  // Both the WebView and the shared request jar need to visit the logout URL.
  const logoutView = !SAMPLE_MODE && busy !== null && busy !== 'remove'
    ? <SignOutWebView onDone={(loaded) => void finish(busy, loaded)} />
    : null;
  return { busy, error, run, logoutView };
}
