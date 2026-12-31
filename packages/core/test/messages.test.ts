/** What the compiler says about the likeliest mistakes, and where: a wrong message is worse than none. */
import { expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";

/** Each line is a mistake, `|` where the error has to be, and a part of its message. */
const MISTAKES: readonly (readonly [string, string])[] = [
  [`safeFetch("/x", { |json: {} });`, "GET and HEAD have no body: set another method"],
  [`safeFetch("/x", { method: "POST", json: {}, |timeout: 30 });`, "Type 'number' is not assignable"],
  [`safeFetch("/x", { |method: "patch", json: {} });`, `Did you mean '"PATCH"'?`],
  [`safeFetch("/x", { method: "POST", json: { |id: 1n } });`, "JSON.stringify throws on a bigint: send a string"],
  [`safeFetch("/x", { schema: User, |as: "text" });`, "a schema is for JSON: leave out schema or as"],
  [`safeFetch(|"http://a.test");`, "http:// can be read and changed on its way: use https://"],
  [`api.get(|"/users/:id");`, "this path has parameters: add params"],
  [`api.get("/users/:id", { params: { id: 1, |name: 2 } });`, "the path has no such parameter"],
  [`api.get(|"https://evil.test");`, "another server: add it to the client's origins"],
  [`api.post("/x", { json: {}, |retry: 3 });`, "sent twice, this could do its work twice: add an idempotencyKey"],
  [`api.post("/x", { json: {}, |idempotencyKey: "a" });`, "is not assignable to type"],
  [`api.get("/x", { headers: { |Cookie: "a=b" } });`, "browsers drop this header without a word"],
  [`api.get("/x", { headers: { |Authorization: "abc" } });`, "the value of this header looks like Bearer <token>"],
  [`safeFetch("/x", { |cacheFor: "5m" });`, "only a client can share answers: make one with createClient()"],
  [`api.post("/x", { json: {}, |dedupe: true });`, "only GET and QUERY can be shared: anything else may do its work each time"],
  [`api.get("/x", { |auth: "token" });`, "Type 'string' is not assignable"],
  [`createClient({ baseUrl: "/api", |auth: bearer({ token: "a" }), headers: { Authorization: "Bearer a" } });`, "auth sends Authorization: leave it out of headers"],
  [`api.invalidate(|"users");`, "a path starts with /"],
  [`api.sse("/x", { method: "POST", json: {}, |reconnect: true });`, "sent twice, this could do its work twice: add an idempotencyKey"],
  [`api.sse(|"/x", { schema: User, events: { a: User } });`, "events says what each message is: leave out schema"],
  [`api.sse("/x", { events: { a: User }, |as: "text" });`, "a schema is for JSON: leave out schema or as"],
  [`api.sse("/x", { |cacheFor: "5m" });`, "'cacheFor' does not exist"],
  [`api.sse(|"/x/:id");`, "this path has parameters: add params"],
  [`api.ndjson("/x", { |until: "[DONE]" });`, "'until' does not exist"],
  [`api.ndjson("/x", { |shema: User });`, "'shema' does not exist"],
  [`safeFetch("/x", { as: "none", |onDownload: () => {} });`, "the answer isn't read here, so nobody knows how far it is: read it as text or blob"],
  [`upload(|"/x", { onUpload: () => {} });`, "there is nothing to upload: add a body"],
  [`upload("/x", { body: file, onUpload: () => {}, |keepalive: true });`, "an upload doesn't have this option"],
  [`upload("/x", { body: file, onUpload: (p) => p.loaded, |shema: User });`, "there is no such option"],
  [`api.get("/x", { |shema: User });`, "'shema' does not exist"],
];

test("the compiler says what is wrong, where it is", async () => {
  const root = new URL("..", import.meta.url).pathname;
  const dir = `${root}../../node_modules/.cache/messages`;
  await mkdir(dir, { recursive: true });
  const head = [
    `import { bearer, createClient, safeFetch } from "${root}src/index.ts";`,
    `import { number, object } from "${root}src/check.ts";`,
    `import { upload } from "${root}src/upload.ts";`,
    `const User = object({ id: number }); const api = createClient({ baseUrl: "/api" }); declare const file: Blob; export { User, api, file, safeFetch, upload };`,
  ];
  await Bun.write(`${dir}/mistakes.ts`, [...head, ...MISTAKES.map(([line]) => line.replace("|", ""))].join("\n"));
  await Bun.write(`${dir}/tsconfig.json`, JSON.stringify({ extends: `${root}../../tsconfig.base.json`, compilerOptions: { noEmit: true, lib: ["ES2023", "ES2024.String", "DOM", "DOM.Iterable"] }, files: ["mistakes.ts"] }));
  const run = Bun.spawnSync(["bunx", "tsc", "-p", dir, "--pretty", "false"], { cwd: root });
  const errors = run.stdout.toString().split(/\n(?=\S)/).flatMap((text) => {
    const [, line, column] = /mistakes\.ts\((\d+),(\d+)\)/.exec(text) ?? [];
    return line === undefined ? [] : [{ line: Number(line) - head.length, column: Number(column), text }];
  });
  for (const [i, [line, message]] of MISTAKES.entries()) {
    const found = errors.filter((error) => error.line === i + 1);
    // One mistake, one error
    expect({ line, errors: found.map(({ column }) => column) }).toEqual({ line, errors: [line.indexOf("|") + 1] });
    expect(found[0]?.text).toContain(message);
  }
}, 20_000);
