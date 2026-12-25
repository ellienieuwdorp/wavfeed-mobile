/**
 * Lets `node --test` load the app's TypeScript as Metro would: Node strips the types, and this hook resolves the `@/`
 * alias and extensionless imports to `.ts` files. A store import reaches `expo-sqlite`, whose stand-in refuses to open
 * and to delete, since tests hand the store a `node:sqlite` database (test/nodeDb.ts), unless a test sets
 * `globalThis.__openDatabaseAsync` or `__deleteDatabaseAsync`. The Bandcamp session reaches `react-native` for
 * `Platform.select`, whose stand-in answers the `default` case; the gather runner reaches it for `AppState`, whose
 * `currentState` a test may move and whose listener it may call as `heard`; `expo-keep-awake` is a no-op. The
 * accessibility settings (lib/a11y.ts) name `AccessibilityInfo` only in closures a test replaces, so its stand-in is
 * empty. Metro's `__DEV__` is false. Each test process shares Node's compile cache; coverage is less exact with it.
 */
import { existsSync } from 'node:fs';
import { enableCompileCache, registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
if (!process.env.NODE_V8_COVERAGE) enableCompileCache(resolve(SRC, '../node_modules/.cache/node-compile'));
const NATIVE = new Map([
  ['expo-sqlite', "export function openDatabaseAsync(name) { if (globalThis.__openDatabaseAsync) return globalThis.__openDatabaseAsync(name); throw new Error('tests open their store with test/nodeDb.ts'); } export async function deleteDatabaseAsync(name) { if (globalThis.__deleteDatabaseAsync) return globalThis.__deleteDatabaseAsync(name); throw new Error('tests delete their store files with node:fs'); }"],
  ['react-native', 'export const Platform = { OS: "web", select: (cases) => cases.default }; export const AppState = { currentState: "active", addEventListener: (_, heard) => { AppState.heard = heard; } }; export const AccessibilityInfo = {}; export const Settings = { get() {} };'],
  ['expo-localization', 'export const getCalendars = () => [], useCalendars = getCalendars;'],
  // Match the async native API without a thread-pool race against the player rig’s event-loop turn.
  ['expo-crypto', `import { hash } from 'node:crypto';
   export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' };
   export async function digestStringAsync(algorithm, text) {
     return hash(algorithm, text, 'hex');
   }`],
  ['expo-keep-awake', 'export const activateKeepAwakeAsync = async () => {}; export const deactivateKeepAwake = async () => {};'],
  // expo-router reads its own options here, and app.json sets none.
  ['expo-constants', 'export default { expoConfig: null };'],
]);

globalThis.__DEV__ = false;

registerHooks({
  resolve(specifier, context, next) {
    if (NATIVE.has(specifier)) return { url: `native:${specifier}`, shortCircuit: true };
    let base = null;
    if (specifier.startsWith('@/')) base = resolve(SRC, specifier.slice(2));
    else if (/^\.\.?\//.test(specifier) && context.parentURL?.startsWith('file:')) {
      base = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (base !== null) {
      for (const file of [`${base}.ts`, `${base}/index.ts`]) {
        if (existsSync(file)) return next(pathToFileURL(file).href, context);
      }
    }
    return next(specifier, context);
  },
  // Served here for `import` and `require` alike: `require` would look for a `data:` module on disk.
  load(url, context, next) {
    const source = url.startsWith('native:') ? NATIVE.get(url.slice('native:'.length)) : undefined;
    return source === undefined ? next(url, context) : { format: 'module', source, shortCircuit: true };
  },
});
