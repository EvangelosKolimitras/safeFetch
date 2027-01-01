import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, relative, resolve } from "node:path";

const PRESET = "./node_modules/@osofos/oxlint-plugin-safefetch/recommended.json";
const PACKAGES = ["oxlint", "oxlint-tsgolint", "@osofos/oxlint-plugin-safefetch"];
const INSTALL = { "bun.lock": "bun add -d", "bun.lockb": "bun add -d", "pnpm-lock.yaml": "pnpm add -D", "yarn.lock": "yarn add -D", "package-lock.json": "npm install -D" };

/** What {@link init} did, and what is left to do. */
export interface Report {
  readonly lines: readonly string[];
  /** Whether nothing has to be changed by hand. */
  readonly ready: boolean;
}

interface Step {
  readonly text: string;
  readonly done: boolean;
}
const did = (text: string): Step => ({ text: `✓ ${text}`, done: true });
const todo = (text: string): Step => ({ text: `✗ ${text}`, done: false });

/** Sets up a project. It never overwrites what it can't read, and running it again changes nothing. */
export function init(folder: string): Report {
  if (!existsSync(resolve(folder, "package.json"))) return { lines: ["✗ There is no package.json here. Run this in your project's folder."], ready: false };
  const steps = [lint(folder), ...strictness(folder)];
  const missing = PACKAGES.filter((name) => !isListed(folder, name));
  return {
    lines: [
      ...steps.map(({ text }) => text),
      "",
      ...(missing.length > 0 ? ["Next, install what the rules need:", `  ${installer(folder)} ${missing.join(" ")}`, ""] : []),
      "Then check your code with:", "  npx oxlint",
    ],
    ready: steps.every(({ done }) => done),
  };
}

function lint(folder: string): Step {
  const path = resolve(folder, ".oxlintrc.json");
  const byHand = `add this to it:\n    "extends": ["${PRESET}"]`;
  if (existsSync(resolve(folder, ".oxlintrc.jsonc"))) return holds(folder, ".oxlintrc.jsonc", byHand);
  if (existsSync(resolve(folder, "oxlint.config.ts"))) {
    return holds(folder, "oxlint.config.ts", `add this to it:\n    import safefetch from "@osofos/oxlint-plugin-safefetch/recommended.json" with { type: "json" };\n    export default defineConfig({ extends: [safefetch] });`);
  }
  if (!existsSync(path)) {
    writeFileSync(path, `${JSON.stringify({ $schema: "./node_modules/oxlint/configuration_schema.json", extends: [PRESET] }, null, 2)}\n`);
    return did("Made .oxlintrc.json, with safeFetch's rules");
  }
  const text = readFileSync(path, "utf8");
  const config = object(text);
  // Writing it again would lose its comments
  if (config === undefined) return holds(folder, ".oxlintrc.json", byHand);
  const others: readonly unknown[] = Array.isArray(config["extends"]) ? config["extends"] : [];
  if (others.includes(PRESET)) return did(".oxlintrc.json has safeFetch's rules");
  const indent = /^[ \t]+/m.exec(text)?.[0] ?? 2;
  writeFileSync(path, `${JSON.stringify({ ...config, extends: [...others, PRESET] }, null, indent)}\n`);
  return did("Added safeFetch's rules to .oxlintrc.json");
}

/** A configuration only its owner can change. */
function holds(folder: string, name: string, how: string): Step {
  return readFileSync(resolve(folder, name), "utf8").includes("@osofos/oxlint-plugin-safefetch") ? did(`${name} has safeFetch's rules`) : todo(`${name} needs safeFetch's rules: ${how}`);
}

/** Without `strict`, TypeScript lets a failure through as if it were data. */
function strictness(folder: string): readonly Step[] {
  const config = resolve(folder, "tsconfig.json");
  if (!existsSync(config)) return [todo("There is no tsconfig.json here: safeFetch's types need TypeScript with \"strict\": true")];
  let typescript: string;
  try {
    typescript = createRequire(config).resolve("typescript/package.json");
  } catch {
    return [todo("TypeScript isn't installed here, so whether it is strict wasn't checked. Install it, and run this again")];
  }
  const version = object(readFileSync(typescript, "utf8"))?.["version"];
  const isDefault = typeof version === "string" && Number.parseInt(version) >= 6;
  return check(folder, config, resolve(dirname(typescript), "bin/tsc"), isDefault, new Set());
}

function check(folder: string, config: string, tsc: string, isDefault: boolean, seen: Set<string>): readonly Step[] {
  if (seen.has(config)) return [];
  seen.add(config);
  const name = relative(folder, config);
  const run = spawnSync(process.execPath, [tsc, "--showConfig", "-p", config], { encoding: "utf8" });
  const shown = object(run.stdout);
  if (run.status !== 0 || shown === undefined) return [todo(`TypeScript can't read ${name}: ${(run.stdout + run.stderr).trim()}`)];
  const references: readonly unknown[] = Array.isArray(shown["references"]) ? shown["references"] : [];
  const others = references.flatMap((one) => {
    const path = typeof one === "object" && one !== null && "path" in one && typeof one.path === "string" ? resolve(dirname(config), one.path) : undefined;
    return path === undefined ? [] : check(folder, path.endsWith(".json") ? path : `${path}/tsconfig.json`, tsc, isDefault, seen);
  });
  // It only refers to the others, as Vite writes it
  if (others.length > 0 && !Array.isArray(shown["files"])) return others;
  const options = typeof shown["compilerOptions"] === "object" && shown["compilerOptions"] !== null ? shown["compilerOptions"] : {};
  const strict = "strict" in options ? options.strict === true : isDefault;
  const isStrict = "strictNullChecks" in options ? options.strictNullChecks === true && strict : strict;
  return [isStrict ? did(`${name} is strict`) : todo(`${name} isn't strict: set "strict": true, or a failure can pass as data`), ...others];
}

function isListed(folder: string, name: string): boolean {
  const manifest = object(readFileSync(resolve(folder, "package.json"), "utf8"));
  return ["dependencies", "devDependencies"].some((kind) => {
    const list = manifest?.[kind];
    return typeof list === "object" && list !== null && name in list;
  });
}

/** By the lock file, here or in a folder above: this may be one package of several. */
function installer(folder: string): string {
  for (let at = folder; ; at = dirname(at)) {
    for (const [file, command] of Object.entries(INSTALL)) if (existsSync(resolve(at, file))) return command;
    if (at === dirname(at)) return INSTALL["package-lock.json"];
  }
}

function object(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? { ...value } : undefined;
  } catch {
    return undefined;
  }
}
