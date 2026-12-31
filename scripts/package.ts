/**
 * What gets published, used the way an app does: pack it, install it into an
 * empty project, type-check that with and without the strictest flags, and run
 * it under Node and Bun.
 */
import { cp, mkdir, rm } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
const app = `${root}node_modules/.cache/package-test`;

function run(what: string, command: readonly string[], cwd: string): string {
  const done = Bun.spawnSync([...command], { cwd });
  const out = done.stdout.toString() + done.stderr.toString();
  if (done.exitCode !== 0) {
    console.error(`✗ ${what}\n${out}`);
    process.exit(1);
  }
  console.log(`✓ ${what}`);
  return out;
}

run("builds", ["bun", "scripts/build.ts"], root);
await rm(app, { recursive: true, force: true });
await mkdir(`${app}/node_modules`, { recursive: true });
run("packs", ["bun", "pm", "pack", "--destination", app], `${root}packages/core`);
const tarball = [...new Bun.Glob("*.tgz").scanSync(app)][0];
if (tarball === undefined) throw new Error("No tarball");
run("unpacks", ["tar", "-xzf", tarball], app);
await cp(`${app}/package`, `${app}/node_modules/safefetch`, { recursive: true });

await Bun.write(`${app}/package.json`, JSON.stringify({ name: "app", type: "module" }));
await Bun.write(`${app}/app.ts`, `
import { createClient, safeFetch, type Result } from "safefetch";
import { mockFetch } from "safefetch/testing";
import { number, object, string, type Infer } from "safefetch/check";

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
import { kinds, main, mocked } from "./app.js";
const server = createServer((request, response) => {
  if (request.url === "/slow") return;
  if (request.url === "/half") return void response.write("[1,");
  if (request.url === "/text") return void response.end("text");
  if (request.url !== "/") response.statusCode = 404;
  response.end(JSON.stringify({ id: 1, name: "Ada" }));
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const url = \`http://127.0.0.1:\${server.address().port}/\`;
const said = \`\${await main(url)}: \${await kinds(url)}, \${await mocked()}\`;
server.close();
server.closeAllConnections();
if (said !== "Ada, Not Found: timeout timeout aborted timeout parse network invalid-request ok, Grace 2") throw new Error(said);
`);

const shared = { target: "ES2023", module: "NodeNext", types: [], lib: ["ES2023", "DOM", "DOM.Iterable"], skipLibCheck: false };
const configs = {
  "with strict alone": { ...shared, strict: true, noEmit: true },
  "with the strictest flags": { ...shared, strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, noPropertyAccessFromIndexSignature: true, verbatimModuleSyntax: true, isolatedDeclarations: false },
};
for (const [name, compilerOptions] of Object.entries(configs)) {
  await Bun.write(`${app}/tsconfig.json`, JSON.stringify({ compilerOptions, files: ["app.ts"] }));
  run(`type-checks ${name}`, ["bunx", "tsc", "-p", app], root);
}
run("runs in Node", ["node", "run.mjs"], app);
run("runs in Bun", ["bun", "run.mjs"], app);
