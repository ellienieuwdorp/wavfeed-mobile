/// <reference types="node" />
/** The banner press uses the installed binary's capability, including old builds without its bridge. */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';

import { drawn, load } from '../../test/compile';
import * as listeners from '../lib/listeners';
import * as storeBuild from '../lib/storeBuild';

type Element = { type: unknown; props: { children?: unknown; onPress?: () => void } };
const OLD = 'a'.repeat(40);
const APK = { build: 10, fingerprint: 'b'.repeat(40), url: 'https://dl.wavfeed.com/android/wavfeed-10.apk', md5: 'c'.repeat(32) };
const store = { build: 10, fingerprint: APK.fingerprint };

const cases = [
  { name: 'preview with the launcher but no declared permission opens the download', platform: 'android', channel: 'preview', launcher: true, permission: false, install: false },
  { name: 'a preview binary that declares the permission installs without guessing from its channel', platform: 'android', channel: 'preview', launcher: true, permission: true, install: true },
  { name: 'an old APK binary without the capability bridge opens the download', platform: 'android', channel: 'apk', launcher: true, permission: null, install: false },
  { name: 'a website APK with the declared permission downloads and hands Android the verified file', platform: 'android', channel: 'apk', launcher: true, permission: true, install: true },
  { name: 'a binary without the launcher opens the download even with the permission', platform: 'android', channel: 'apk', launcher: false, permission: true, install: false },
  { name: 'a Play install opens Play even if native APK capabilities are present', platform: 'android', channel: 'production', launcher: true, permission: true, install: false, store: 'market://details?id=com.wavfeed.app' },
  { name: 'an iPhone opens TestFlight', platform: 'ios', channel: 'production', launcher: true, permission: true, install: false, store: 'itms-beta://beta.itunes.apple.com/v1/app/6817516210' },
] as const;

for (const scenario of cases) {
  test(scenario.name, async () => {
    const { platform, channel, launcher, permission } = scenario;
    const opened: string[] = [], downloaded: string[] = [], intents: unknown[] = [];
    const jsx = (type: unknown, props: object) => ({ type, props });
    const native: Record<string, unknown> = {
      expo: { requireOptionalNativeModule: (name: string) => {
        assert.ok(['ExpoIntentLauncher', 'ExpoApkInstallPermission'].includes(name), name);
        if (name === 'ExpoIntentLauncher') return launcher ? {} : null;
        return permission === null ? null : { declaresInstallPackages: permission };
      } },
      react: { useEffect: () => {}, useState: (first: unknown) => [first, () => {}], useSyncExternalStore: () => ({ answer: { apk: APK, android: store, ios: store }, hidden: null }) },
      'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': { Platform: { OS: platform }, Pressable: 'Pressable', View: 'View' },
      'expo-application': { nativeBuildVersion: '3' },
      'expo-updates': { runtimeVersion: OLD, isEnabled: true, channel },
      'expo-linking': { openURL: async (url: string) => { opened.push(url); } },
      'expo-file-system/legacy': {
        cacheDirectory: 'file:///cache/', deleteAsync: async () => {}, getInfoAsync: async () => ({ exists: true, md5: APK.md5 }), getContentUriAsync: async () => 'content://wavfeed/cache/wavfeed-10.apk',
        createDownloadResumable: (url: string) => { downloaded.push(url); return { downloadAsync: async () => ({ status: 200 }) }; },
      },
      'expo-intent-launcher': { startActivityAsync: async (action: string, params: object) => { intents.push({ action, params: { ...params } }); } },
      '@/lib/listeners': listeners, '@/lib/storeBuild': storeBuild, '@/state/appState': { useAppState: () => ({}) },
      '@/theme/tokens': { useTokens: () => ({ c: {} }), type: {}, ripple: () => ({}), pressedOpacity: () => 1 },
      './Glyph': { Glyph: 'Glyph' }, './Type': { Type: 'Type' },
    };
    // The channel and platform are binary facts read at module load, so each scenario loads the banner and its copy afresh.
    const run = <T>(file: string) => load<T>(new URL(file, import.meta.url), (id) => native[id]);
    native['@/copy'] = run('../copy.ts');
    native['@/lib/apkInstall'] = run('../lib/apkInstall.ts');
    const tree = drawn(run<{ UpdateBanner: (props: object) => Element }>('./UpdateBanner.tsx').UpdateBanner({ hideable: false }));
    const press = tree.find((element) => element.type === 'Pressable');
    assert.ok(press);
    const text = tree.filter((element) => element.type === 'Type').map((element) => element.props.children);
    press.props.onPress?.();
    await setImmediate();
    assert.deepEqual(opened, scenario.install ? [] : ['store' in scenario ? scenario.store : APK.url]);
    assert.deepEqual(downloaded, scenario.install ? [APK.url] : []);
    assert.deepEqual(intents, scenario.install ? [{ action: 'android.intent.action.VIEW', params: { data: 'content://wavfeed/cache/wavfeed-10.apk', flags: 1, type: 'application/vnd.android.package-archive' } }] : []);
    assert.ok(text.includes(scenario.install ? 'Install build 10' : 'store' in scenario ? platform === 'ios' ? 'Open TestFlight' : 'Open Google Play' : 'Download build 10'));
  });
}
