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

/** A module's exports over stand-ins. An import that `find` does not know is empty. */
export function load<T>(file: URL, find: (id: string) => unknown, globals: object = {}): T {
  const exports = {} as T;
  compile(file).runInNewContext({ exports, require: (id: string) => find(id) ?? {}, ...globals });
  return exports;
}

/** State held by call order, as React holds it. Each render begins with `restart`. */
export function hooks() {
  const slots: unknown[] = [];
  let slot = 0;
  const useState = (first: unknown) => {
    const n = slot++;
    if (!(n in slots)) slots[n] = first;
    return [slots[n], (next: unknown) => { slots[n] = typeof next === 'function' ? next(slots[n]) : next; }];
  };
  return { useState, useRef: (current: unknown) => useState({ current })[0], restart: () => { slot = 0; } };
}

/** Every native element under `node`, its components drawn on the way. `enter` hears each before its children. */
export function drawn<T extends { type: unknown; props: object }>(node: T | null, enter: (node: T) => void = () => undefined): T[] {
  if (!node?.props) return [];
  enter(node);
  if (typeof node.type === 'function') return drawn<T>(node.type(node.props), enter);
  const { children } = node.props as { children?: unknown };
  return [node, ...([children].flat() as T[]).flatMap((child) => drawn(child, enter))];
}
