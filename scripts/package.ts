/**
 * What gets published, used the way an app does: pack it, install it into an
 * empty project, type-check that with and without the strictest flags, and run
 * it under Node and Bun, with endpoints that the packed generator wrote.
 * Set up the lint rules with `safefetch init`, and see that oxlint finds
 * exactly the mistakes marked in `packages/oxlint-plugin/test/project`. And
 * type-check, test and bundle the example app. JSR writes the library's types
 * again in its own way, so the app uses that package too. What doesn't depend
 * on each other runs at the same time.
 */
import { cp, mkdir, realpath, rename, rm, symlink } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
const app = `${root}.cache/package-test`;
const OXLINT_CONFIG = `import { defineConfig } from "oxlint";
import safefetch from "@osofos/oxlint-plugin-safefetch/recommended.json" with { type: "json" };
export default defineConfig({ extends: [safefetch] });
`;

async function run(what: string, command: readonly string[], cwd: string): Promise<string> {
  const began = performance.now();
  const done = Bun.spawn([...command], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(done.stdout).text(), new Response(done.stderr).text(), done.exited]);
  if (code !== 0) {
    console.error(`✗ ${what}\n${out}${err}`);
    process.exit(1);
  }
  console.log(`✓ ${what} (${((performance.now() - began) / 1000).toFixed(1)} s)`);
  return out + err;
}

await run("builds", ["bun", "scripts/build.ts"], root);
await rm(app, { recursive: true, force: true });
await mkdir(`${app}/node_modules`, { recursive: true });
const NAMES = { core: "@osofos/safefetch", "oxlint-plugin": "@osofos/oxlint-plugin-safefetch", openapi: "@osofos/safefetch-openapi" };
await Promise.all(Object.entries(NAMES).map(async ([folder, name]) => {
  const to = `${app}/packed/${name}`;
  await mkdir(to, { recursive: true });
  await run(`packs ${name}`, ["bun", "pm", "pack", "--destination", to], `${root}packages/${folder}`);
  const tarball = [...new Bun.Glob("*.tgz").scanSync(to)][0];
  if (tarball === undefined) throw new Error("No tarball");
  await run(`unpacks ${name}`, ["tar", "-xzf", tarball], to);
  for (const file of ["README.md", "LICENSE"]) if (!await Bun.file(`${to}/package/${file}`).exists()) throw new Error(`${name} is packed without its ${file}`);
  await cp(`${to}/package`, `${app}/node_modules/${name}`, { recursive: true });
}));

await Promise.all([usesPackages(), lints(".oxlintrc.json", undefined), lints("oxlint.config.ts", OXLINT_CONFIG), runsExample()]);

/** An app with every entry. */
async function usesPackages(): Promise<void> {

  await Bun.write(`${app}/package.json`, JSON.stringify({ name: "app", type: "module" }));
  await symlink(await realpath(`${root}packages/openapi/node_modules/yaml`), `${app}/node_modules/yaml`);
  await cp(`${root}packages/openapi/test/files`, app, { recursive: true });
  await rm(`${app}/shop.gen.ts`);
  await run("writes endpoints in Node", ["node", "node_modules/@osofos/safefetch-openapi/dist/cli.js", "shop.yaml", "-o", "shop.ts", "--brand", "UserId"], app);
  if (await Bun.file(`${app}/shop.ts`).text() !== await Bun.file(`${root}packages/openapi/test/files/shop.gen.ts`).text()) throw new Error("The packed generator writes something else than its tests expect");

  await Bun.write(`${app}/app.ts`, `
import { bearer, createClient, safeFetch, type Result } from "@osofos/safefetch";
import { mockFetch } from "@osofos/safefetch/testing";
import { upload } from "@osofos/safefetch/upload";
import { number, object, string, type Infer } from "@osofos/safefetch/check";
import { listUsers } from "./shop.js";

const User = object({ id: number, name: string });
type User = Infer<typeof User>;
const load = (url: string): Promise<Result<User>> => safeFetch(url, { schema: User });

export async function main(url: string): Promise<string> {
  const [user, missing] = await Promise.all([load(url), load(url + "missing")]);
  if (!user.ok) return user.error.message;
  if (missing.ok) return "it should be missing";
  return missing.match({ 404: (e) => \`\${user.data.name}, \${e.name}\`, _: (e) => e.message });
}
/** A client, a mock and a retry, from the package. */
export async function mocked(): Promise<string> {
  const mock = mockFetch();
  const api = createClient({ baseUrl: "/api", fetch: mock });
  mock.on("GET /users/:id").fail("timeout").reply(200, { id: 1, name: "Grace" });
  const user = await api.get("/users/:id", { params: { id: 1 }, schema: User });
  return user.ok ? \`\${user.data.name} \${mock.calls.length}\` : user.error.message;
}

/** One request for three callers, one refresh for two paths, and one answer from memory: how often each was asked for. */
export async function shared(url: string): Promise<string> {
  const api = createClient({ baseUrl: url.slice(0, -1), dedupe: true, auth: bearer({ token: "old", refresh: async () => {
    const fresh = await safeFetch(url + "refresh", { method: "POST", schema: string });
    return fresh.ok ? fresh.data : fresh;
  } }) });
  const all = await Promise.all([api.get("/a"), api.get("/a"), api.get("/a"), api.get("/b", { cacheFor: "1m" })]);
  const kept = await api.get("/b", { cacheFor: "1m" });
  const counts = await api.get("/counts", { schema: string });
  return [...all, kept].every((one) => one.ok) && counts.ok ? counts.data : "failed";
}

/** Streams: a connection that ends and goes on, one that breaks off, lines, and how far a download is. */
export async function streams(url: string): Promise<string> {
  const api = createClient({ baseUrl: url.slice(0, -1) });
  const got: string[] = [];
  for await (const message of api.sse("/events", { events: { tick: number } })) got.push(message.ok ? \`\${message.event}\${message.data}#\${message.id}\` : message.error.kind);
  for await (const message of api.sse("/broken", { method: "POST", json: {}, until: "done" })) got.push(message.ok ? String(message.data) : message.error.kind);
  for await (const line of api.ndjson("/lines", { schema: User })) got.push(line.ok ? line.data.name : line.error.kind);
  let last = "";
  const file = await api.get("/lines", { as: "text", onDownload: ({ loaded, total }) => { last = \`\${loaded}/\${total}\`; } });
  return [...got, file.ok ? last : file.error.kind].join(" ");
}
/** An endpoint the generator wrote: what it sends, checks and says. */
export async function described(): Promise<string> {
  const mock = mockFetch();
  const api = createClient({ baseUrl: "/v2", fetch: mock, retry: false });
  mock.on(listUsers.route).reply(200, [{ id: "u1", name: "Ada", role: "admin" }]).reply(400, { title: "No" }).reply(200, [{ id: 1 }]);
  const said: string[] = [];
  for (let i = 0; i < 3; i++) {
    const users = await listUsers(api, { search: { ids: [1, 2] } });
    said.push(users.ok ? users.data.map((user) => user.name).join() : users.match({ "4xx": (e) => e.data?.title ?? "?", "invalid-data": (e) => String(e.issues.length), _: (e) => e.kind }));
  }
  return [...said, new URL(mock.calls[0]?.url ?? "").search].join(" ");
}
/** There is no XMLHttpRequest here, and that is said. */
export async function uploads(url: string): Promise<string> {
  const sent = await upload(url, { body: "x", onUpload: () => {} });
  return sent.ok ? "sent" : sent.error.kind;
}

/** Every way a request can end, by kind: Node's \`fetch()\` and Bun's don't fail alike. */
export async function kinds(url: string): Promise<string> {
  const ends = await Promise.all([
    safeFetch(url + "slow", { timeout: "50ms", retry: 1 }),
    safeFetch(url + "slow", { signal: AbortSignal.timeout(50) }),
    safeFetch(url + "slow", { signal: AbortSignal.abort("no") }),
    safeFetch(url + "half", { totalTimeout: "50ms" }),
    safeFetch(url + "text"),
    safeFetch("http://127.0.0.1:1/", { retry: false }),
    safeFetch("/relative"),
    safeFetch(url, { method: "QUERY", json: { a: 1 }, schema: User }),
  ]);
  return ends.map((end) => (end.ok ? "ok" : end.error.kind)).join(" ");
}
// @ts-expect-error a GET has no body
export const wrong = () => safeFetch("/x", { json: {} });
`);
  await Bun.write(`${app}/run.mjs`, `
import { createServer } from "node:http";
import { described, kinds, main, mocked, shared, streams, uploads } from "./app.js";
const counts = {};
let connected = 0;
const server = createServer((request, response) => {
  if (request.url === "/slow") return;
  if (request.url === "/half") return void response.write("[1,");
  if (request.url === "/events") {
    if (++connected === 3) { response.statusCode = 204; return void response.end(); }
    response.setHeader("Content-Type", "text/event-stream");
    response.write(\`retry: 1\\nid: \${connected}\\nevent: tick\\nda\`);
    return void setTimeout(() => { response.write(\`ta: \${(request.headers["last-event-id"] ?? 0) * 10 + 1}\\n\\n\`); setTimeout(() => connected === 1 ? response.destroy() : response.end(), 20); }, 5);
  }
  if (request.url === "/broken") {
    response.setHeader("Content-Type", "text/event-stream");
    response.write("data: 5\\n\\n");
    return void setTimeout(() => response.destroy(), 20);
  }
  if (request.url === "/lines") {
    const text = JSON.stringify({ id: 1, name: "Ada" }) + "\\n" + JSON.stringify({ id: 2, name: "Grace" });
    response.setHeader("Content-Length", text.length);
    return void response.end(text);
  }
  if (request.url === "/text") return void response.end("text");
  if (request.url === "/refresh") return void setTimeout(() => response.end(JSON.stringify("new")), 20);
  if (["/a", "/b", "/counts"].includes(request.url)) {
    const known = request.headers.authorization === "Bearer new";
    const key = \`\${request.url}\${known ? "" : "!"}\`;
    counts[key] = (counts[key] ?? 0) + 1;
    return void setTimeout(() => { response.statusCode = known ? 200 : 401; response.end(JSON.stringify(Object.entries(counts).sort().join(" "))); }, 20);
  }
  if (request.url !== "/") response.statusCode = 404;
  response.end(JSON.stringify({ id: 1, name: "Ada" }));
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const url = \`http://127.0.0.1:\${server.address().port}/\`;
const said = \`\${await main(url)}: \${await kinds(url)}, \${await mocked()}, \${await shared(url)}, \${await streams(url)}, \${await uploads(url)}, \${await described()}\`;
server.close();
server.closeAllConnections();
if (said !== "Ada, Not Found: timeout timeout aborted timeout parse network invalid-request ok, Grace 2, /a!,1 /a,1 /b!,1 /b,1 /counts,1, tick1#1 tick11#2 5 network Ada Grace 45/45, invalid-request, Ada No 3 ?ids=1%2C2") throw new Error(said);
`);

  const shared = { target: "ES2023", module: "NodeNext", types: [], lib: ["ES2023", "DOM", "DOM.Iterable"], skipLibCheck: false };
  const configs = {
    "with strict alone": { ...shared, strict: true, noEmit: true },
    "with the strictest flags": { ...shared, strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, noPropertyAccessFromIndexSignature: true, verbatimModuleSyntax: true, isolatedDeclarations: false },
  };
  await Promise.all(Object.entries(configs).map(async ([name, compilerOptions], i) => {
    await Bun.write(`${app}/tsconfig.${i}.json`, JSON.stringify({ compilerOptions, files: ["app.ts"] }));
    await run(`type-checks ${name}`, ["bunx", "tsc", "-p", `${app}/tsconfig.${i}.json`], root);
  }));
  await Promise.all([run("runs in Node", ["node", "run.mjs"], app), run("runs in Bun", ["bun", "run.mjs"], app), fromJsr(configs)]);
}

/** The same app with the package as JSR makes it: `deno pack` has the same code for that. */
async function fromJsr(configs: Readonly<Record<string, object>>): Promise<void> {
  const other = `${app}/jsr`, scope = `${other}/node_modules/@osofos`;
  await mkdir(scope, { recursive: true });
  await run("packs the library as JSR does", ["env", `DENO_DIR=${root}.cache/deno`, `${root}node_modules/.bin/deno`, "pack", "--allow-dirty", "--output", `${other}/jsr.tgz`], `${root}packages/core`);
  await run("unpacks it", ["tar", "-xzf", "jsr.tgz"], other);
  await rename(`${other}/package`, `${scope}/safefetch`);
  await Bun.write(`${other}/package.json`, JSON.stringify({ name: "app", type: "module" }));
  await Promise.all(["app.ts", "shop.ts", "app.js", "shop.js", "run.mjs"].map((file) => cp(`${app}/${file}`, `${other}/${file}`)));
  await Promise.all([
    ...Object.entries(configs).map(async ([name, compilerOptions], i) => {
      await Bun.write(`${other}/tsconfig.${i}.json`, JSON.stringify({ compilerOptions: { ...compilerOptions, noEmit: true }, files: ["app.ts"] }));
      await run(`type-checks JSR's package ${name}`, ["bunx", "tsc", "-p", `${other}/tsconfig.${i}.json`], root);
    }),
    run("runs JSR's package in Node", ["node", "run.mjs"], other),
  ]);
}

/** The lint rules, in a project of their own for each way to set them up. */
async function lints(config: string, text: string | undefined): Promise<void> {
  const project = `${app}/lint-${text === undefined ? "json" : "ts"}`;
  await cp(`${root}packages/oxlint-plugin/test/project`, project, { recursive: true });
  await Bun.write(`${project}/package.json`, JSON.stringify({ name: "app", type: "module" }));
  await mkdir(`${project}/node_modules/.bin`, { recursive: true });
  for (const name of ["@osofos/safefetch", "@osofos/oxlint-plugin-safefetch"]) await cp(`${app}/node_modules/${name}`, `${project}/node_modules/${name}`, { recursive: true });
  for (const name of ["@oxlint", "oxlint", "oxlint-tsgolint", "typescript", ".bin/oxlint", ".bin/tsgolint"]) await symlink(await realpath(`${root}node_modules/${name}`), `${project}/node_modules/${name}`);
  if (text === undefined) await Promise.all([run("type-checks what is linted", ["bunx", "tsc", "-p", project], root), run("sets up the rules in Node", ["node", "node_modules/@osofos/safefetch/dist/cli/index.js", "init"], project)]);
  else await Bun.write(`${project}/${config}`, text);

  const expected: string[] = [];
  for (const file of [...new Bun.Glob("src/*").scanSync(project)].toSorted()) {
    for (const [i, line] of (await Bun.file(`${project}/${file}`).text()).split("\n").entries()) {
      for (const rule of line.split("// ✗ ")[1]?.split(" ") ?? []) expected.push(`${file}:${i + 1} ${rule}`);
    }
  }
  const lint = Bun.spawn(["node", "node_modules/oxlint/bin/oxlint", "--no-ignore=vcs", "--format=unix", "src"], { cwd: project, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(lint.stdout).text(), new Response(lint.stderr).text()]);
  const found = [...out.matchAll(/^(.+?):(\d+):\d+: .*\[Error\/(\w+)\(([\w-]+)\)\]$/gm)].map(([, file, line, plugin, rule]) => `${file}:${line} ${plugin}/${rule}`);
  const missing = expected.filter((one) => !found.includes(one)), extra = found.filter((one) => !expected.includes(one));
  if (missing.length > 0 || extra.length > 0 || found.length !== expected.length) {
    console.error(`✗ oxlint, set up in ${config}\nNot found:\n  ${missing.join("\n  ")}\nFound, and not marked:\n  ${extra.join("\n  ")}${found.length === 0 ? `\n${out}${err}` : ""}`);
    process.exit(1);
  }
  console.log(`✓ oxlint finds the ${expected.length} mistakes, set up in ${config}`);
}

/** The example, as someone would copy it: without this repo around it. */
async function runsExample(): Promise<void> {
  const example = `${app}/example`;
  await cp(`${root}examples/tasks`, example, { recursive: true, filter: (path) => !path.includes("node_modules") });
  await mkdir(`${example}/node_modules/@types`, { recursive: true });
  await mkdir(`${example}/node_modules/@osofos`, { recursive: true });
  await symlink(`${app}/node_modules/@osofos/safefetch`, `${example}/node_modules/@osofos/safefetch`);
  await symlink(await realpath(`${root}node_modules/@types/bun`), `${example}/node_modules/@types/bun`);
  const base = await Bun.file(`${root}tsconfig.base.json`).json() as { readonly compilerOptions: object };
  await Bun.write(`${example}/tsconfig.json`, JSON.stringify({ compilerOptions: { ...base.compilerOptions, noEmit: true, lib: ["ES2023", "DOM", "DOM.Iterable"], types: ["bun"] }, include: ["src", "test", "server.ts"] }));
  await Promise.all([
    run("type-checks the example", ["bunx", "tsc", "-p", example], root),
    run("tests the example", ["bun", "test", "./test/app.test.ts"], example),
    run("bundles the example", ["bun", "build", "./index.html", "--outdir", "dist", "--minify"], example),
  ]);
}
