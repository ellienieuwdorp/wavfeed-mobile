/// <reference types="node" />
/** Compile each module once per test file. Each load runs the script in a fresh context, over hooks and imports stood in here. */
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import ts from 'typescript';

const scripts = new Map<string, Script>();
const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };

export function compile(file: URL): Script {
  let script = scripts.get(file.href);
  if (!script) {
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions, fileName: file.pathname });
    script = new Script(outputText, { filename: file.pathname });
    scripts.set(file.href, script);
  }
  return script;
}

const jsx = (type: unknown, props: object) => ({ type, props });

/** A module's exports over stand-ins. JSX makes plain elements unless `find` says otherwise, and any other import it does not know is empty. */
export function load<T>(file: URL, find: (id: string) => unknown, globals: object = {}): T {
  const exports = {} as T;
  compile(file).runInNewContext({ exports, require: (id: string) => find(id) ?? (id === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : {}), ...globals });
  return exports;
}

/** Stands for whatever a module asks of a native one: any member, any call, and nothing once printed or added. */
export const native: unknown = new Proxy(() => undefined, { get: (_, key) => key === Symbol.toPrimitive ? () => '' : native, apply: () => native });

/** State held by call order, as React holds it. Each render begins with `restart`. */
export function hooks() {
  const slots: unknown[] = [];
  let slot = 0;
  const useState = (first: unknown) => {
    const n = slot++;
    if (!(n in slots)) slots[n] = typeof first === 'function' ? first() : first;
    return [slots[n], (next: unknown) => { slots[n] = typeof next === 'function' ? next(slots[n]) : next; }];
  };
  const effects: { deps: unknown[]; stop?: (() => void) | void }[] = [];
  /** Runs at once, again only when `deps` change, for a test that needs React's timing. */
  const useEffect = (run: () => (() => void) | void, deps: unknown[]) => {
    const n = slot++;
    if (effects[n]?.deps.every((dep, i) => Object.is(dep, deps[i]))) return;
    effects[n]?.stop?.();
    effects[n] = { deps, stop: run() };
  };
  const useRef = (current: unknown) => useState({ current })[0] as { current: unknown };
  const useEffectEvent = (run: (...args: unknown[]) => unknown) => {
    const n = slot++;
    slots[n] = run;
    return (...args: unknown[]) => (slots[n] as typeof run)(...args);
  };
  return { useState, useEffect, useRef, useEffectEvent, restart: () => { slot = 0; }, unmount: () => effects.forEach(({ stop }) => stop?.()) };
}

/** Every native element under `node`, its components drawn on the way. `enter` hears each before its children. */
export function drawn<T extends { type: unknown; props: object }>(node: T | null, enter: (node: T) => void = () => undefined): T[] {
  if (!node?.props) return [];
  enter(node);
  if (typeof node.type === 'function') return drawn<T>(node.type(node.props), enter);
  const { children } = node.props as { children?: unknown };
  return [node, ...([children].flat() as T[]).flatMap((child) => drawn(child, enter))];
}
