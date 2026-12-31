/** Where `@/api` leads, from `paths` in the nearest `tsconfig.json`. */
import { dirname, resolve } from "node:path";
import { read, type Text } from "./files.ts";

/** How many configurations may extend each other. */
const DEPTH = 5;

/** The files an import that isn't relative may mean, without their extension. */
export function aliased(from: string, specifier: string): readonly string[] {
  for (let folder = dirname(from); ; folder = dirname(folder)) {
    const config = read(`${folder}/tsconfig.json`) ?? read(`${folder}/jsconfig.json`);
    if (config !== undefined) return targets(config, specifier, DEPTH);
    if (folder === dirname(folder)) return [];
  }
}

function targets(config: Text, specifier: string, depth: number): readonly string[] {
  const folder = dirname(config.path);
  const settings = parsed(config.text);
  const options = field(settings, "compilerOptions");
  const paths = field(options, "paths");
  const baseUrl = field(options, "baseUrl");
  const base = resolve(folder, typeof baseUrl === "string" ? baseUrl : ".");
  if (typeof paths === "object" && paths !== null) {
    // The longest match wins, as for TypeScript
    const matches = Object.entries(paths).flatMap(([pattern, to]: [string, unknown]) => {
      const [before = "", after] = pattern.split("*");
      if (after === undefined ? specifier !== pattern : !(specifier.length >= pattern.length - 1 && specifier.startsWith(before) && specifier.endsWith(after))) return [];
      const rest = after === undefined ? "" : specifier.slice(before.length, specifier.length - after.length);
      return [{ length: before.length, files: strings(to).map((target) => resolve(base, target.replace("*", () => rest))) }];
    });
    return matches.toSorted((a, b) => b.length - a.length)[0]?.files ?? [];
  }
  if (depth === 0) return [];
  // Vite's `tsconfig.json` only refers to the ones with the settings
  const references = field(settings, "references");
  const others = [...strings(field(settings, "extends")).toReversed(), ...(Array.isArray(references) ? references.map((one: unknown) => field(one, "path")) : [])];
  for (const other of others) {
    if (typeof other !== "string" || !other.startsWith(".")) continue;
    const path = resolve(folder, other);
    const file = read(path) ?? read(`${path}.json`) ?? read(`${path}/tsconfig.json`);
    const found = file === undefined ? [] : targets(file, specifier, depth - 1);
    if (found.length > 0) return found;
  }
  return [];
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text.replace(/,(\s*[}\]])/g, "$1"));
  } catch {
    return undefined; // TypeScript says what is wrong with it
  }
}

function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined;
}

function strings(value: unknown): readonly string[] {
  return (Array.isArray(value) ? value : [value]).filter((one: unknown) => typeof one === "string");
}
