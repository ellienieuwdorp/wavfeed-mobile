/// <reference types="node" />
/** The app's real route files as expo-router reads them, and its own navigation state over them with nothing drawn. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

type Route = { key: string; name: string; params?: Record<string, string>; state?: State };
type State = { key: string; index: number; routeNames: string[]; routes: Route[] };
type Screen = Route & { path: string; file: string; focused: boolean };

const load = createRequire(import.meta.url);
const APP = join(import.meta.dirname, '../src/app');
const files = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx')).toSorted();
const anchor = (file: string) => /unstable_settings = \{ anchor: '([^']+)'/.exec(readFileSync(join(APP, file), 'utf8'))?.[1];
const context = Object.assign((file: string) => ({ default: () => null, unstable_settings: { anchor: anchor(file) } }), {
  keys: () => files.map((file) => `./${file}`), resolve: (id: string) => id, id: 'app',
});
export const root = load('expo-router/build/getRoutes').getRoutes(context, { skipGenerated: true });

const { getReactNavigationConfig } = load('expo-router/build/getReactNavigationConfig');
const { getStateFromPath } = load('expo-router/build/fork/getStateFromPath');
const linking = { getStateFromPath, config: { screens: { __root: { path: '', ...getReactNavigationConfig(root, true) } } } };
const { completeNavigationState, createSeededRootState } = load('expo-router/build/global-state/createSeededNavigationState');
const { getNavigateAction } = load('expo-router/build/global-state/getNavigationAction');
const { indexNavigationTree, reduceNavigationTree, resolveOrigin } = load('expo-router/build/global-state/reduceNavigationTree');
const { getFocusedReplacement, redirectBlockedNavigation } = load('expo-router/build/layouts/blockedRoutes');
const { StackRouter, TabRouter } = load('expo-router/build/react-navigation/routers/index');

function reducers(state: State, blocked: Map<string, object>, held = new Map<string, unknown>()) {
  const router = (state.routeNames.includes('(feed)') ? TabRouter : StackRouter)({});
  held.set(state.key, { ...router, reduce: (now: State, action: unknown) =>
    router.getStateForAction(now, redirectBlockedNavigation(action, now.routeNames, blocked), { routeNames: now.routeNames, routeParamList: {}, routeGetIdList: {} }) });
  for (const route of state.routes) if (route.state) reducers(route.state, blocked, held);
  return held;
}

/** The state a launch from `link` starts in, before any navigation, then each of `pushed` over it. */
export function navigation(link: string, ...pushed: string[]) {
  let state: State = createSeededRootState(getStateFromPath(link, linking.config), root);
  let blocked = new Map<string, object>();
  const run = (action: { type: string; payload?: object; target?: string }, registry = reducers(state, blocked)) => {
    const tree = indexNavigationTree(state);
    const { handled, nextState } = reduceNavigationTree(action, registry, { tree, origin: resolveOrigin(tree.rootNode, tree.nodes, registry) });
    assert.ok(handled, `The action '${action.type}' was not handled by any navigator.`);
    state = completeNavigationState(nextState, root);
  };
  const go = (type: string, href: string, withAnchor = false) => {
    const registry = reducers(state, blocked);
    run(getNavigateAction(href, {}, { linking, registry, routeNode: root }, type, withAnchor, undefined, undefined, state).action, registry);
  };
  pushed.forEach((href) => go('PUSH', href));
  const rootStack = () => {
    const stack = state.routes[0]?.state;
    assert.ok(stack, 'the seeded state has no root stack');
    return stack;
  };
  // The router's own queue: a move waits for the next draw, after any guard that changed in the same turn.
  const queue: (() => void)[] = [];
  const later = (type: string) => (href: string, { withAnchor = false } = {}) => { queue.push(() => go(type, href, withAnchor)); };
  const router = {
    push: later('PUSH'), navigate: later('NAVIGATE'), dismissTo: later('POP_TO'), replace: later('REPLACE'),
    back: () => { queue.push(() => run({ type: 'GO_BACK' })); }, canGoBack: () => rootStack().index > 0,
  };
  /** The guards a Fan moves (firstScreen.test.ts reads the layout's own): the first screen goes, and a pending setup shuts all but itself and Connect. */
  const holdFan = (settingUp = false) => {
    const stack = rootStack();
    const names: string[] = root.children.map(({ route }: { route: string }) => route).filter((name: string) => name !== 'welcome');
    const routeNames = settingUp ? ['notifications', 'connect'] : names;
    blocked = new Map(names.filter((name) => !routeNames.includes(name)).map((name) => [name, { name: 'notifications', redirect: true }]));
    run({ type: 'ROUTE_NAMES_CHANGED', payload: { routeNames, replacement: getFocusedReplacement(stack, routeNames, blocked) }, target: stack.key });
  };
  /** The focused stack's screens, all mounted, from the one Back ends at to the one in front. */
  const screens = (): Screen[] => {
    for (const move of queue.splice(0)) move();
    const parents: string[] = [];
    let stack = state;
    for (let front; (front = stack.routes[stack.index])?.state; stack = front.state) parents.push(front.name);
    return stack.routes.map((route, n) => {
      const file = [...parents.slice(1), route.name].join('/');
      const path = `/${file.split('/').filter((part) => part !== 'index' && !part.startsWith('(')).join('/')}`;
      return { ...route, path, file: `${file}.tsx`, focused: n === stack.index };
    });
  };
  return { router, holdFan, screens, stack: () => screens().map(({ path }) => path) };
}
