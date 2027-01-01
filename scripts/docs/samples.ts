/**
 * Whether what the docs show is true: every `ts` sample compiles, the rules
 * find what is marked `// ✗` and nothing else, and every link leads somewhere.
 */
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";

const root = new URL("../..", import.meta.url).pathname;
const work = `${root}.cache/docs`;

interface Sample { readonly page: string; readonly line: number; readonly code: string }

/** What is wrong with these pages, by path. */
export async function problemsIn(pages: Readonly<Record<string, string>>): Promise<readonly string[]> {
  const samples = Object.entries(pages).flatMap(([page, text]) => samplesIn(page, text));
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const names = await namesToImport();
  const files = new Map<string, Sample>();
  for (const [i, sample] of samples.entries()) {
    const file = `${sample.page.replaceAll(/\W/g, "_")}_${i}.ts`;
    files.set(file, sample);
    await Bun.write(`${work}/${file}`, moduleOf(sample, names));
  }
  // What the generator would have written for them
  await Bun.write(`${work}/api.gen.ts`, `export { createUser, getUser } from "../../scripts/docs/setup.ts";`);
  await Bun.write(`${work}/tsconfig.json`, JSON.stringify({
    extends: "../../tsconfig.base.json",
    // A sample is a part of something: it may leave a name unused, or return only sometimes
    compilerOptions: {
      noEmit: true, lib: ["ES2023", "ES2024.String", "DOM", "DOM.Iterable"], types: ["node"], typeRoots: ["../../node_modules/@types", "../../node_modules/.bun/node_modules/@types"],
      noImplicitReturns: false, noUnusedLocals: false, noUnusedParameters: false,
      paths: { "@osofos/safefetch": ["../../packages/core/src/index.ts"], "@osofos/safefetch/*": ["../../packages/core/src/*.ts"], "@osofos/safefetch-openapi": ["../../packages/openapi/src/index.ts"] },
    },
    include: ["*.ts"],
  }));
  await Bun.write(`${work}/.oxlintrc.json`, JSON.stringify({
    categories: { correctness: "off" },
    jsPlugins: [{ name: "safefetch", specifier: "../../packages/oxlint-plugin/src/index.ts" }],
    rules: { "safefetch/must-handle": "error", "safefetch/no-raw-fetch": "error" },
  }));
  const [types, lint] = await Promise.all([typeProblems(files), lintProblems(files)]);
  return [...types, ...lint, ...linkProblems(pages)];
}

function samplesIn(page: string, text: string): readonly Sample[] {
  return [...text.matchAll(/^```ts\n(.*?)^```$/gms)].map((match) => ({ page, code: match[1] ?? "", line: text.slice(0, match.index).split("\n").length + 1 }));
}

/** Where a name comes from that a sample uses without an import. */
async function namesToImport(): Promise<ReadonlyMap<string, string>> {
  const names = new Map<string, string>();
  const add = (name: string, from: string, isType: boolean): unknown => names.set(name, `import ${isType ? "type " : ""}{ ${name} } from "${from}";`);
  for (const entry of ["index", "check", "endpoint", "upload", "testing"]) {
    const text = await Bun.file(`${root}packages/core/src/${entry}.ts`).text();
    const from = entry === "index" ? "@osofos/safefetch" : `@osofos/safefetch/${entry}`;
    for (const [, kind = "", name = ""] of text.matchAll(/^export (?:declare )?(const|function|interface|type|class) (\w+)/gm)) add(name, from, /^[it]/.test(kind));
    for (const [, isType, list = ""] of text.matchAll(/^export (type )?\{([^}]*)\}/gm)) for (const name of list.split(",")) add(name.trim().replace(/^type /, ""), from, isType !== undefined || name.includes("type "));
  }
  // `text`, `name`, `User`: those of the docs come before what a library calls so
  for (const [, several, list = ""] of (await Bun.file(`${root}scripts/docs/setup.ts`).text()).matchAll(/^export (declare const )?(?:(?:declare )?(?:const|function) )?(.*)$/gm)) {
    for (const [, name = ""] of list.matchAll(several === undefined ? /^(\w+)/g : /(?:^|, )(\w+)(?=:)/g)) if (name !== "type") add(name, "../../scripts/docs/setup.ts", false);
  }
  return names;
}

/** A module with the sample at the lines it has on its page, so that a message is about that page. */
function moduleOf({ code, line }: Sample, names: ReadonlyMap<string, string>): string {
  const plain = code.replaceAll(/"(?:[^"\\\n]|\\.)*"/g, '""').replaceAll(/\/\/.*$/gm, "");
  const own = new Set([...plain.matchAll(/\b(?:const|let|function|class|interface|type) (\w+)/g)].map(([, name]) => name));
  for (const [, list = ""] of plain.matchAll(/^import (?:type )?\{([^}]*)\}/gm)) for (const name of list.split(",")) own.add(name.trim().replace(/^type /, ""));
  // Not a key, a property or a parameter's name
  const used = new Set([...plain.matchAll(/(?<![.\w])(\w+)\b(?!\??:(?! *\{? *\w+ *\())/g)].map(([, name = ""]) => name));
  const imports = [...names].filter(([name]) => used.has(name) && !own.has(name)).map(([, statement]) => statement).join(" ");

  const lines = code.split("\n");
  const start = lines.findLastIndex((one) => one.startsWith("import ")) + 1;
  // What exports something is a file of its own; anything else is in the middle of a function
  const isFile = /^export /m.test(code);
  const body = lines.slice(start);
  if (!isFile) body[0] = `export async function sample() { ${body[0] ?? ""}`;
  return `${imports}${"\n".repeat(line - 1)}${[...lines.slice(0, start), ...body].join("\n")}${isFile ? "" : "}\n"}`;
}

const placeOf = (files: ReadonlyMap<string, Sample>, file: string, line: string): string => {
  const sample = files.get(file);
  return sample === undefined ? `${file}:${line}` : `${sample.page}:${line}`;
};

async function typeProblems(files: ReadonlyMap<string, Sample>): Promise<readonly string[]> {
  const run = Bun.spawn(["bunx", "tsc", "-p", work, "--pretty", "false"], { cwd: work, stdout: "pipe", stderr: "ignore" });
  const out = await new Response(run.stdout).text();
  const problems = out.split("\n").filter((line) => line !== "").map((line) => line.replace(/^([^()\s]+)\((\d+),\d+\)/, (_, file: string, at: string) => placeOf(files, file, at)));
  return await run.exited === 0 || problems.length > 0 ? problems : ["tsc failed and doesn't say why"];
}

async function lintProblems(files: ReadonlyMap<string, Sample>): Promise<readonly string[]> {
  const run = Bun.spawn([`${root}node_modules/.bin/oxlint`, "--no-ignore=vcs", "--format=unix", "."], { cwd: work, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()]);
  const found = new Map([...out.matchAll(/^(?:\.\/)?(\S+?):(\d+):\d+: (.*)$/gm)].map(([, file = "", line = "", message = ""]) => [`${file}:${line}`, message]));
  if (err !== "" || (await run.exited !== 0 && found.size === 0)) return [`oxlint failed: ${err}${out}`];
  const problems: string[] = [];
  for (const [file, { code, line }] of files) {
    // One that only shows how to send something may leave out the rest. One that looks at the result has to do it right.
    const isShort = !/\.ok\b|✗/.test(code);
    for (const [i, text] of code.split("\n").entries()) {
      const at = `${file}:${line + i}`, message = found.get(at), isMarked = text.includes("// ✗");
      if (message !== undefined && !isMarked && !isShort) problems.push(`${placeOf(files, file, String(line + i))}: ${message}`);
      if (message === undefined && isMarked) problems.push(`${placeOf(files, file, String(line + i))}: this is marked ✗, and no rule finds it`);
    }
  }
  return problems;
}

/** The anchors of a page's headings, as GitHub makes them. */
function anchorsOf(text: string): ReadonlySet<string> {
  const anchors = new Set<string>(), used = new Map<string, number>();
  for (const [, heading = ""] of text.replaceAll(/^```.*?^```$/gms, "").matchAll(/^#+ (.*)$/gm)) {
    const base = heading.replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase().replaceAll(/[^\p{L}\p{N}\-_ ]/gu, "").replaceAll(" ", "-");
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

function linkProblems(pages: Readonly<Record<string, string>>): readonly string[] {
  const problems: string[] = [];
  for (const [page, text] of Object.entries(pages)) {
    const plain = text.replaceAll(/^```.*?^```$/gms, (block) => block.replaceAll(/[^\n]/g, ""));
    for (const match of plain.matchAll(/\]\(([^)\s]+)\)/g)) {
      const [target = "", anchor] = (match[1] ?? "").split("#");
      if (/^[a-z]+:/.test(target)) continue;
      const to = target === "" ? page : join(dirname(page), target);
      const place = `${page}:${plain.slice(0, match.index).split("\n").length}`;
      if (pages[to] === undefined && !existsSync(`${root}${to}`)) problems.push(`${place}: there is no ${to}`);
      else if (anchor !== undefined && !anchorsOf(pages[to] ?? "").has(anchor)) problems.push(`${place}: ${to} has no heading #${anchor}`);
    }
  }
  return problems;
}
