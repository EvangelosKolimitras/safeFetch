/** Files next to the one being linted, read once for as long as they don't change. */
import { readFileSync, statSync } from "node:fs";

/** A file's text without comments. */
export interface Text {
  readonly path: string;
  readonly text: string;
}

const texts = new Map<string, Text & { readonly stamp: string }>();

/** Reads a file, or gives `undefined` when there is none. */
export function read(path: string): Text | undefined {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (stats === undefined || !stats.isFile()) return undefined;
  const stamp = `${stats.mtimeMs} ${stats.size}`;
  const known = texts.get(path);
  if (known?.stamp === stamp) return known;
  const fresh = { path, stamp, text: withoutComments(readFileSync(path, "utf8")) };
  texts.set(path, fresh);
  return fresh;
}

function withoutComments(text: string): string {
  return text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string: string | undefined) => string ?? " ");
}
