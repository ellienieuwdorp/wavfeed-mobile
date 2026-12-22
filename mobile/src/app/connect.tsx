/** Bandcamp's sign-in sheet. The shared session, never a redirect or email link, identifies the Fan (ADR-0020). */
import { openURL } from 'expo-linking';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { signInCheck } from '@/bandcamp/signInCheck';
import type { BandcampAnswer, Identity } from '@/bandcamp/wire';
import { SignInWebView, SignOutWebView } from '@/bandcamp/SignInWebView';
import { Glyph } from '@/components/Glyph';
import { Type } from '@/components/Type';
import { copy } from '@/copy';
import { SAMPLE_MODE } from '@/dev/sampleMode';
import { announce } from '@/lib/a11y';
import { closeSheet } from '@/lib/sheet';
import { setupFan } from '@/notifications/ui/firstRun';
import { useAppState } from '@/state/appState';
import { readStoredIdentity } from '@/state/gatherSink';
import { saveSignIn } from '@/state/signIn';
import { connectFrom, failSignIn, finishSignIn, openSignIn, type SignInFailure, type SignInVisit } from '@/tally/actions';
import { useSharing } from '@/tally/Sharing';
import { pressedOpacity, ripple, useTokens } from '@/theme/tokens';

const ios = Platform.OS === 'ios';
/** The header's Cancel reads the tokens itself: `Stack.Screen` hands `headerLeft` over in a layout effect, one render late. */
function Cancel({ onCancel }: { onCancel: () => void }) {
  const { c } = useTokens();
  return ios ? (
    <Pressable onPress={onCancel} accessibilityRole="button" hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }} style={({ pressed }) => ({ opacity: pressedOpacity(pressed) })}>
      <Type scale="head" style={{ fontSize: 17, color: c.accentText }}>{copy.connect.cancel}</Type>
    </Pressable>
  ) : (
    <Pressable
      onPress={onCancel}
      accessibilityRole="button"
      accessibilityLabel={copy.connect.cancel}
      android_ripple={ripple(c.track, 20)}
      style={{ width: 48, height: 48, marginLeft: -12, alignItems: 'center', justifyContent: 'center' }}
    >
      <Glyph name="dismiss" size={24} colour={c.ink} />
    </Pressable>
  );
}

type Visit = { readonly fail: (failure: SignInFailure) => void; readonly signedIn: () => void };

/** The visit's two Tallies: the door at mount, and its one ending at a sign-in or when the screen goes. */
function useVisit(): Visit {
  const app = useAppState();
  const { track } = useSharing();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const visit = useRef<SignInVisit | null>(null);
  const tally = useRef(track);
  useEffect(() => {
    tally.current = track;
  });
  const finish = useCallback((how: 'signed_in' | 'left') => {
    if (visit.current === null) return;
    const step = finishSignIn(visit.current, how, Date.now());
    visit.current = step.visit;
    if (step.tally !== null) tally.current(step.tally);
  }, []);
  const opening = useRef({ from, db: app.db, identity: app.gather.identity });
  useEffect(() => {
    // Once per visit, with what held when it opened: a sign-in moves the gather state under it.
    const { from: param, db, identity } = opening.current;
    const door = connectFrom(param);
    if (door !== null) tally.current({ name: 'connect_opened', props: { from: door } });
    visit.current = openSignIn(Date.now(), identity !== null);
    void readStoredIdentity(db).then(
      (held) => {
        if (held !== null && visit.current !== null && !visit.current.done) visit.current = { ...visit.current, hadIdentity: true };
      },
      () => undefined,
    );
    return () => finish('left');
  }, [finish]);
  return {
    fail: useCallback((failure: SignInFailure) => {
      if (visit.current !== null) visit.current = failSignIn(visit.current, failure);
    }, []),
    signedIn: useCallback(() => finish('signed_in'), [finish]),
  };
}

const words = copy.connect;

function Action({ label, press, expanded, disabled, checking }: {
  label: string; press: () => void; expanded?: boolean; disabled?: boolean; checking?: boolean;
}) {
  const { c } = useTokens();
  const colour = expanded === undefined ? c.accentText : c.sub;
  return (
    <Pressable
      onPress={press}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded, disabled, busy: checking }}
      android_ripple={ripple(c.track)}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: ios ? 44 : 48,
        paddingHorizontal: 10, paddingVertical: 8, opacity: pressedOpacity(pressed),
      })}
    >
      {checking ? <ActivityIndicator size="small" color={colour} /> : null}
      <Type style={{ flexShrink: 1, fontSize: 15, fontWeight: expanded !== undefined ? '400' : ios ? '600' : '500', color: colour }}>{label}</Type>
      {expanded !== undefined ? (
        <View aria-hidden style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}>
          <Glyph name="expand" size={ios ? 13 : 18} colour={colour} />
        </View>
      ) : null}
    </Pressable>
  );
}

type Status =
  | { kind: 'ready' | 'pending' | 'unreachable' | 'unavailable' | 'saveFailed' | 'signingOut' | 'signOutFailed' }
  | { kind: 'refused'; message: string };

type Page = 'loading' | 'slow' | 'loaded' | 'failed';

function statusMessage(status: Status, load: Page): string | null {
  if (status.kind === 'refused') return status.message;
  if (status.kind === 'ready' || status.kind === 'pending') {
    if (load === 'failed') return words.pageFailed;
    if (load === 'slow') return words.slow;
  }
  return status.kind === 'ready' ? null : words[status.kind];
}

function SignIn({ visit }: { visit: Visit }) {
  const { c, type } = useTokens();
  const { db, gather, session, setGather, invalidate, runGather } = useAppState();
  const firstFan = gather.identity === null;
  const { signedIn, fail } = visit;
  // Keep the guidance in place during a check so the form below it doesn't jump.
  const [phase, setPhase] = useState<Status | { kind: 'checking'; previous: Status }>({ kind: 'ready' });
  const checking = phase.kind === 'checking';
  const status = checking ? phase.previous : phase;
  const [page, setPage] = useState(0);
  const [load, setLoad] = useState<Page>('loading');
  const [help, setHelp] = useState(false);
  const leaving = useRef<string | null>(null);
  const checks = useRef<ReturnType<typeof signInCheck> | null>(null);
  const signingOut = status.kind === 'signingOut';
  const wrongAccount = status.kind === 'refused' || status.kind === 'signOutFailed';

  useEffect(() => {
    if (load !== 'loading') return;
    // Keep an unresponsive page in place so a late load can still finish.
    const timer = setTimeout(() => setLoad('slow'), 15_000);
    return () => clearTimeout(timer);
  }, [load, page]);

  const receive = useCallback(async (answer: BandcampAnswer<Identity>, signal: AbortSignal) => {
    const link = leaving.current;
    leaving.current = null;
    if (answer.kind !== 'ok') setHelp(false);
    if (answer.kind === 'logged_out') {
      if (link !== null) openURL(link).catch(() => undefined);
      setPhase({ kind: 'pending' });
      return;
    }
    if (answer.kind !== 'ok') {
      fail(answer.kind === 'unreachable' ? 'unreachable' : 'bandcamp_error');
      setPhase({ kind: answer.kind === 'unreachable' ? 'unreachable' : 'unavailable' });
      return;
    }
    const result = await saveSignIn({
      db,
      invalidate,
      // The router moves after the Fan is published, when the guard has taken the first screen or the Demo's tabs from
      // under Connect. Setup takes Connect's place, or is still under it when a link opened Connect.
      setGather(next) {
        if (!signal.aborted) {
          checks.current?.cancel();
          signedIn();
          if (next.identity && setupFan() === next.identity.fanId) router.dismissTo('/notifications');
          else if (firstFan) router.replace('/');
          else closeSheet();
        }
        setGather(next);
      },
    }, answer.value, signal);
    if (result.kind === 'refused') {
      fail('other_fan_refused');
      setPhase({ kind: 'refused', message: words.refusal(answer.value.username, result.owner) });
    } else if (result.kind === 'saved') {
      void runGather('open');
    }
  }, [db, fail, firstFan, invalidate, runGather, setGather, signedIn]);

  const check = useCallback(() => {
    void checks.current?.check();
  }, []);
  useFocusEffect(useCallback(() => {
    if (signingOut || wrongAccount) return;
    // A check cancelled when the sheet lost focus has no result to clear its spinner.
    setPhase((old) => old.kind === 'checking' ? old.previous : old);
    const active = signInCheck((signal) => {
      setPhase((old) => old.kind === 'checking' ? old : { kind: 'checking', previous: old });
      return session.probeIdentity({ signal, press: true });
    }, receive, () => setPhase({ kind: 'saveFailed' }));
    checks.current = active;
    const subscription = AppState.addEventListener('change', active.changed);
    return () => {
      subscription.remove();
      active.cancel();
      checks.current = null;
    };
  }, [receive, session, signingOut, wrongAccount]));

  const reload = () => {
    leaving.current = null;
    setHelp(false);
    setPhase({ kind: 'ready' });
    setLoad('loading');
    setPage((n) => n + 1);
  };
  const finishSignOut = () => {
    const failed = () => setPhase({ kind: 'signOutFailed' });
    void session.signOut().then((result) => result === 'ok' ? reload() : failed(), failed);
  };
  const cancel = () => {
    checks.current?.cancel();
    closeSheet();
  };
  const needsReload = load === 'failed' || load === 'slow';
  const pending = status.kind === 'pending';
  const message = statusMessage(status, load);
  useEffect(() => {
    if (ios && message && !checking) announce(message);
  }, [checking, message]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ headerLeft: () => <Cancel onCancel={cancel} /> }} />
      <ScrollView
        style={{ flexGrow: 0, maxHeight: '42%', backgroundColor: c.raised, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}
        contentContainerStyle={{ paddingHorizontal: type.gutter - 10 }}
        keyboardShouldPersistTaps="handled"
      >
        {message ? (
          <View
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 10,
              paddingHorizontal: 10, paddingTop: 12, paddingBottom: signingOut ? 12 : 0,
            }}
          >
            {signingOut ? <ActivityIndicator color={c.accentText} /> : null}
            <Type accessibilityLiveRegion="polite" style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.ink }}>{message}</Type>
          </View>
        ) : null}
        {signingOut ? null : wrongAccount ? (
          <Action label={words.switchAccount} press={() => setPhase({ kind: 'signingOut' })} />
        ) : (
          <>
            {pending && !needsReload ? (
              <Type style={{ paddingHorizontal: 10, paddingTop: 4, fontSize: 15, lineHeight: 20, color: c.sub }}>{words.confirm}</Type>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              {needsReload || pending ? (
                <Action label={needsReload ? words.reload : words.signInAgain} press={reload} disabled={checking} />
              ) : (
                <Action label={words.help} expanded={help} press={() => setHelp(!help)} />
              )}
              <Action label={checking ? words.checking : words.check} press={check} disabled={checking} checking={checking} />
            </View>
            {help && !needsReload && !pending ? (
              <Type style={{ paddingHorizontal: 10, paddingBottom: 12, fontSize: 15, lineHeight: 20, color: c.ink }}>{words.instructions}</Type>
            ) : null}
          </>
        )}
      </ScrollView>
      {signingOut ? (
        <SignOutWebView onDone={finishSignOut} />
      ) : wrongAccount ? null : (
        <View style={{ flex: 1 }}>
          <SignInWebView
            key={page}
            onMaybeSignedIn={check}
            onLeave={(url) => {
              leaving.current = url;
            }}
            onStart={() => setLoad((old) => old === 'failed' ? 'loading' : old)}
            onLoaded={() => setLoad((old) => old === 'failed' ? old : 'loaded')}
            onError={(failure) => {
              fail(failure);
              setLoad('failed');
            }}
          />
          {load === 'loading' && !checking ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute', top: 24, alignSelf: 'center',
                flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.bg, padding: 10,
              }}
            >
              <ActivityIndicator color={c.accentText} />
              <Type style={{ color: c.sub }}>{words.loading}</Type>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

export default function Connect() {
  const visit = useVisit();
  useEffect(() => {
    if (SAMPLE_MODE) closeSheet();
  }, []);
  if (SAMPLE_MODE) return null;
  return <SignIn visit={visit} />;
}
