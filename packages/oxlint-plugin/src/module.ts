/**
 * What another file exports, as far as its text tells: a client made with
 * `createClient()`, or a function that only passes a request on. oxlint shows
 * a plugin one file at a time, so this reads the other one itself. It knows
 * the ways these are usually written, and says nothing about the rest.
 */
import { dirname, resolve } from "node:path";
import { read, type Text } from "./files.ts";
import { METHODS, isPackage, STREAMS, type Origin } from "./names.ts";
import { aliased } from "./paths.ts";

const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
/** How many files a name may be passed on through. */
const DEPTH = 5;

/** What `name` is in the file that `from` imports as `specifier`. */
export function exportOf(from: string, specifier: string, name: string, depth: number = DEPTH): Origin | null {
  if (name === "*" || depth === 0) return null;
  const file = (specifier.startsWith(".") ? [resolve(dirname(from), specifier)] : aliased(from, specifier)).map(found).find((one) => one !== undefined);
  if (file === undefined) return null;
  const { path, text } = file;

  if (name === "default") {
    const local = /\bexport\s+default\s+([\w$]+)\s*(;|\n|$)/.exec(text)?.[1];
    if (local !== undefined) return localOf(file, local, depth);
    const made = /\bexport\s+default\s+([\w$.]+)\s*[(<]/.exec(text)?.[1];
    return made === undefined ? null : madeBy(file, made);
  }
  if (new RegExp(`\\bexport\\s+(?:const|let|var|function|async\\s+function)\\s+${escaped(name)}(?![\\w$])`).test(text)) return localOf(file, name, depth);
  for (const [, names = "", , source] of text.matchAll(/\bexport\s*\{([^}]*)\}(\s*from\s*["']([^"']+)["'])?/g)) {
    const local = localNames(names).find((one) => one.as === name)?.name;
    if (local === undefined) continue;
    if (source === undefined) return localOf(file, local, depth);
    return isPackage(source) ? packageExport(local) : exportOf(path, source, local, depth - 1);
  }
  for (const [, source = ""] of text.matchAll(/\bexport\s*\*\s*from\s*["']([^"']+)["']/g)) {
    const origin = isPackage(source) ? packageExport(name) : exportOf(path, source, name, depth - 1);
    if (origin !== null) return origin;
  }
  return null;
}

/** What safeFetch's own export is. */
export function packageExport(name: string): Origin | null {
  return name === "safeFetch" || name === "upload" ? "request" : name === "createClient" || name === "endpoint" ? name : null;
}

/** What a name is inside that file. */
function localOf(file: Text, name: string, depth: number): Origin | null {
  const { path, text } = file;
  for (const { names, source } of importsOf(file)) {
    const imported = names.find((one) => one.as === name)?.name;
    if (imported !== undefined) return isPackage(source) ? packageExport(imported) : exportOf(path, source, imported, depth - 1);
  }
  const variable = new RegExp(`\\b(?:const|let|var)\\s+${escaped(name)}\\s*(:[^=]*)?=\\s*`).exec(text);
  if (variable !== null) {
    const value = text.slice(variable.index + variable[0].length);
    const made = /^([\w$.]+)\s*[(<]/.exec(value)?.[1];
    const origin = made === undefined ? null : madeBy(file, made);
    if (origin !== null) return origin;
    const type = /^:\s*([\w$]+)/.exec(variable[1] ?? "")?.[1];
    if (type !== undefined && importsOf(file).some(({ names, source }) => isPackage(source) && names.some((one) => one.as === type && one.name === "Client"))) return "client";
    const arrow = /^(?:async\s*)?(?:<[^>]*>\s*)?(?:[\w$]+|\([^)]*\))\s*(?::[^={]*)?=>\s*(?:\{\s*return\b)?/.exec(value);
    return arrow === null ? null : requestAt(file, value.slice(arrow[0].length), depth);
  }
  const fn = new RegExp(`\\bfunction\\s+${escaped(name)}\\s*(?:<[^>]*>\\s*)?\\([^)]*\\)[^{]*\\{\\s*return\\b`).exec(text);
  return fn === null ? null : requestAt(file, text.slice(fn.index + fn[0].length), depth);
}

/** Whether the code starts with a request, and does nothing with its result. */
function requestAt(file: Text, code: string, depth: number): Origin | null {
  const call = /^\s*(?:await\s+)?([\w$]+)(?:\s*\.\s*([\w$]+))?\s*\(/.exec(code);
  if (call === null || depth === 0) return null;
  const [start, object = "", method] = call;
  if (method !== undefined && !METHODS.has(method)) return null;
  const rest = afterCall(code, start.length);
  if (rest === undefined || /^\s*(?:[.[?!]|as\b)/.test(rest)) return null;
  const origin = localOf(file, object, depth - 1);
  if (method === undefined) return origin === "request" ? "request" : null;
  return origin === "client" ? STREAMS.has(method) ? "stream" : "request" : null;
}

/** What comes after the `)` that closes the call whose arguments start here. */
function afterCall(code: string, start: number): string | undefined {
  let open = 1, quote = "";
  for (let i = start; i < code.length; i++) {
    const char = code.charAt(i);
    if (quote !== "") {
      if (char === "\\") i++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "(") open++;
    else if (char === ")" && --open === 0) return code.slice(i + 1);
  }
  return undefined;
}

/** What a call of `createClient()` or `endpoint()` gives. */
function madeBy(file: Text, callee: string): Origin | null {
  const [object = "", member] = callee.split(".");
  const isCallOf = (wanted: string): boolean => importsOf(file).some(({ names, source }) => isPackage(source) && names.some((one) =>
    one.as === object && (member === undefined ? one.name === wanted : one.name === "*" && member === wanted)));
  return isCallOf("createClient") ? "client" : isCallOf("endpoint") ? "request" : null;
}

interface Named {
  readonly name: string;
  readonly as: string;
}

interface Import {
  readonly names: readonly Named[];
  readonly source: string;
}

const imports = new WeakMap<Text, readonly Import[]>();

function importsOf(file: Text): readonly Import[] {
  const known = imports.get(file);
  if (known !== undefined) return known;
  const all = [...file.text.matchAll(/\bimport\s+(?:type\s+)?([\w$*{}\s,]+?)\s*from\s*["']([^"']+)["']/g)].map(([, clause = "", source = ""]) => {
    const braces = /\{([^}]*)\}/.exec(clause);
    const namespace = /\*\s*as\s+([\w$]+)/.exec(clause)?.[1];
    const first = /^([\w$]+)/.exec(clause)?.[1];
    return {
      source,
      names: [...localNames(braces?.[1] ?? ""), ...(namespace === undefined ? [] : [{ name: "*", as: namespace }]), ...(first === undefined ? [] : [{ name: "default", as: first }])],
    };
  });
  imports.set(file, all);
  return all;
}

/** `a, b as c, type d` as names. */
function localNames(list: string): readonly Named[] {
  return list.split(",").flatMap((part) => {
    const [, name, as = name] = /^\s*(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part) ?? [];
    return name === undefined || as === undefined ? [] : [{ name, as }];
  });
}

function escaped(name: string): string {
  return name.replaceAll("$", "\\$");
}

/** The file an import means, which may leave out its extension. */
function found(path: string): Text | undefined {
  // `./api.js` is how `./api.ts` is imported where Node's rules hold
  for (const base of new Set([path, path.replace(/\.([cm]?)jsx?$/, ".$1ts"), path.replace(/\.jsx?$/, ".tsx")])) {
    for (const extension of EXTENSIONS) {
      const file = read(base + extension);
      if (file !== undefined) return file;
    }
  }
  return undefined;
}
