/// <reference types="node" />
/** Compile each module once per test file. Each mount runs the script in a fresh context with its own hooks and exports. */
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
