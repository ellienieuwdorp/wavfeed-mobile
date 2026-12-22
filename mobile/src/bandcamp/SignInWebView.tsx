/**
 * Bandcamp's own sign-in and sign-out pages in a WebView sharing the app's cookie jar: iOS
 * copies the WebView's cookies into `NSHTTPCookieStorage` under `sharedCookiesEnabled`, and Android's `CookieManager`
 * is already React Native's jar. Nothing here reads a cookie; the caller probes to learn whether sign-in took, as
 * often as `probeGate` says (finding FLOW-5).
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { useTokens } from '@/theme/tokens';

import { loadsInSheet, probeGate, type ProbeGate } from './signInProbe';

export const BANDCAMP_LOGIN_URL = 'https://bandcamp.com/login';
export const BANDCAMP_LOGOUT_URL = 'https://bandcamp.com/logout';

/** Why the sign-in page did not show: a code, never the WebView's description (ADR-0003). */
export type SignInFailure = 'page_failed';

type SignInProps = {
  /** Called once for each page that settles anywhere but `/login`, and after `onLeave`. */
  readonly onMaybeSignedIn: () => void;
  /** Called with a page the sheet does not load. */
  readonly onLeave: (url: string) => void;
  readonly onStart: () => void;
  readonly onLoaded: () => void;
  readonly onError: (failure: SignInFailure) => void;
};

export function SignInWebView({ onMaybeSignedIn, onLeave, onStart, onLoaded, onError }: SignInProps) {
  const { c } = useTokens();
  const latest = useRef(onMaybeSignedIn);
  useEffect(() => {
    latest.current = onMaybeSignedIn;
  });
  // The OS may kill the page's process while the app is in the background, leaving a blank view; a new key loads /login afresh.
  const [load, setLoad] = useState(0);
  const gate = useRef<ProbeGate | null>(null);
  useEffect(() => {
    const opened = probeGate(() => latest.current());
    gate.current = opened;
    return () => {
      opened.cancel();
      gate.current = null;
    };
  }, []);
  return (
    <WebView
      key={load}
      source={{ uri: BANDCAMP_LOGIN_URL }}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      onContentProcessDidTerminate={() => setLoad((n) => n + 1)}
      onRenderProcessGone={() => setLoad((n) => n + 1)}
      onShouldStartLoadWithRequest={(request) => {
        const loads = loadsInSheet(request);
        if (!loads) {
          onLeave(request.url);
          gate.current?.refused();
        }
        return loads;
      }}
      onNavigationStateChange={(state) => gate.current?.navigated(state)}
      onLoadStart={onStart}
      onLoad={onLoaded}
      onHttpError={() => onError('page_failed')}
      onError={() => onError('page_failed')}
      // The library's error view prints the platform's error domain, code and text; the caller's line speaks instead.
      renderError={() => <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]} />}
    />
  );
}

/** A logout page that never settles is given up, since the Account page holds navigation until it does. */
const LOGOUT_PAGE_MS = 30_000;

type SignOutProps = {
  /** Called once. False when the page failed or never settled, which on iOS can leave the WebView's own jar signed in. */
  readonly onDone: (loaded: boolean) => void;
};

/**
 * Loads the logout URL once, unseen. A loaded page is no proof the session ended: `BandcampSession.signOut()` asks.
 * Android sends a load event ahead of a network error, which that same question covers, since the jar is shared.
 */
export function SignOutWebView({ onDone }: SignOutProps) {
  const done = useRef(false);
  const finish = (loaded: boolean): void => {
    if (done.current) return;
    done.current = true;
    onDone(loaded);
  };
  const latest = useRef(finish);
  useEffect(() => {
    latest.current = finish;
  });
  useEffect(() => {
    const timer = setTimeout(() => latest.current(false), LOGOUT_PAGE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        source={{ uri: BANDCAMP_LOGOUT_URL }}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        onLoad={() => finish(true)}
        onHttpError={() => finish(false)}
        onError={() => finish(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
