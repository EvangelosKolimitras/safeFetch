import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { init } from "../cli/init.ts";

const PRESET = "./node_modules/@osofos/oxlint-plugin-safefetch/recommended.json";
const typescript = resolve(import.meta.dir, "../../../node_modules/typescript");
const made: string[] = [];
afterAll(() => { for (const folder of made) rmSync(folder, { recursive: true }); });

function project(files: Readonly<Record<string, string>>): { readonly run: () => ReturnType<typeof init>; readonly read: (name: string) => string } {
  const folder = mkdtempSync(join(tmpdir(), "safefetch-init-"));
  made.push(folder);
  mkdirSync(join(folder, "node_modules"));
  symlinkSync(typescript, join(folder, "node_modules/typescript"));
  for (const [name, text] of Object.entries({ "package.json": "{}", "tsconfig.json": "{}", "a.ts": "", ...files })) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return { run: () => init(folder), read: (name) => readFileSync(join(folder, name), "utf8") };
}

describe("the lint rules", () => {
  test("a new configuration, made once", () => {
    const app = project({});
    const first = app.run();
    expect(first.ready).toBe(true);
    expect(first.lines).toContain("✓ Made .oxlintrc.json, with safeFetch's rules");
    const config = app.read(".oxlintrc.json");
    expect(JSON.parse(config)).toEqual({ $schema: "./node_modules/oxlint/configuration_schema.json", extends: [PRESET] });
    expect(app.run().lines).toContain("✓ .oxlintrc.json has safeFetch's rules");
    expect(app.read(".oxlintrc.json")).toBe(config);
  });
  test("added to one that is there, which keeps its rest and its indentation", () => {
    const app = project({ ".oxlintrc.json": `{\n\t"extends": ["./shared.json"],\n\t"rules": { "no-debugger": "error" }\n}\n` });
    expect(app.run().ready).toBe(true);
    expect(JSON.parse(app.read(".oxlintrc.json"))).toEqual({ extends: ["./shared.json", PRESET], rules: { "no-debugger": "error" } });
    expect(app.read(".oxlintrc.json")).toStartWith(`{\n\t"extends"`);
  });
  test("one with comments, or in TypeScript, is left alone, and what to add is said", () => {
    for (const [name, text] of [[".oxlintrc.json", "{\n  // ours\n  \"rules\": {}\n}"], [".oxlintrc.jsonc", "{}"], ["oxlint.config.ts", "export default {};"]] as const) {
      const app = project({ [name]: text });
      const { ready, lines } = app.run();
      expect(ready).toBe(false);
      expect(lines.join("\n")).toContain(`✗ ${name} needs safeFetch's rules`);
      expect(lines.join("\n")).toContain("@osofos/oxlint-plugin-safefetch/recommended.json");
      expect(app.read(name)).toBe(text);
    }
    expect(project({ ".oxlintrc.jsonc": `{ "extends": ["${PRESET}"] } // ours` }).run().ready).toBe(true);
  });
});

describe("whether TypeScript is strict", () => {
  const said = (files: Readonly<Record<string, string>>): readonly string[] => project(files).run().lines.filter((line) => /tsconfig|TypeScript/.test(line));
  test("by default, by name, and through extends", () => {
    expect(said({})).toEqual(["✓ tsconfig.json is strict"]);
    expect(said({ "tsconfig.json": `{ "compilerOptions": { "strict": true } }` })).toEqual(["✓ tsconfig.json is strict"]);
    for (const options of [`"strict": false`, `"strict": true, "strictNullChecks": false`]) {
      expect(said({ "tsconfig.json": `{ "extends": "./base.json" }`, "base.json": `{ "compilerOptions": { ${options} } }` })[0]).toStartWith("✗ tsconfig.json isn't strict");
    }
  });
  test("in the configurations it refers to", () => {
    const lines = said({
      "tsconfig.json": `{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }] }`,
      "tsconfig.app.json": `{ "compilerOptions": { "strict": false, "composite": true } }`,
      "tsconfig.node.json": `{ "compilerOptions": { "strict": true, "composite": true } }`,
    });
    expect(lines).toEqual([expect.stringContaining("tsconfig.app.json isn't strict"), "✓ tsconfig.node.json is strict"]);
  });
  test("a broken one, or none, is said", () => {
    const empty = mkdtempSync(join(tmpdir(), "safefetch-init-"));
    made.push(empty);
    expect(init(empty)).toEqual({ ready: false, lines: ["✗ There is no package.json here. Run this in your project's folder."] });
    writeFileSync(join(empty, "package.json"), "{}");
    expect(init(empty).lines[1]).toStartWith("✗ There is no tsconfig.json here");
    writeFileSync(join(empty, "tsconfig.json"), "{}");
    expect(init(empty).lines[1]).toStartWith("✗ TypeScript isn't installed here");
    expect(said({ "tsconfig.json": `{ "extends": "./none.json" }` })[0]).toStartWith("✗ TypeScript can't read");
  });
});

test("only packages that aren't there have to be installed, with the project's own package manager", () => {
  const all = JSON.stringify({ devDependencies: { oxlint: "1", "oxlint-tsgolint": "7", "@osofos/oxlint-plugin-safefetch": "0" } });
  expect(project({ "package.json": all }).run().lines.join("\n")).not.toContain("install");
  const one = JSON.stringify({ devDependencies: { oxlint: "1" } });
  for (const [lock, command] of Object.entries({ "bun.lock": "bun add -d", "pnpm-lock.yaml": "pnpm add -D", "yarn.lock": "yarn add -D", "package-lock.json": "npm install -D" })) {
    expect(project({ "package.json": one, [lock]: "" }).run().lines).toContain(`  ${command} oxlint-tsgolint @osofos/oxlint-plugin-safefetch`);
  }
});
