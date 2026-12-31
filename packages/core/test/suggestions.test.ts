/** What an editor suggests, asked of TypeScript's own language server. The types can be right and suggest nothing. */
import { expect, test } from "bun:test";

const HERE = new URL("./suggestions-sample.ts", import.meta.url).href;

/** Each `/*name*\/` is where the cursor is. */
const SAMPLE = `
import { object, string } from "../src/check.ts";
import { createClient, safeFetch } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";
const api = createClient({ baseUrl: "/api", /*client*/ });
const known = createClient({ baseUrl: "/api", errors: { 422: object({ text: string }) } });
mockFetch().on("GET /x")./*mock*/;
const Body = object({ text: string });
export async function sample() {
  const result = await safeFetch("/x", { schema: Body, errors: { 422: Body } });
  if (!result.ok) result.match({ network: () => 1, /*match*/ });
  if (!result.ok) result.match({ 422: (e) => e./*error*/, _: () => 1 });
  if (result.ok) result.data./*data*/;
  safeFetch("/x", { /*options*/ });
  safeFetch("/x", { method: "/*method*/" });
  safeFetch("/x", { as: "/*as*/" });
  safeFetch("/x", { headers: { /*headers*/ } });
  safeFetch("/x", { errors: { /*errors*/ } });
  api./*methods*/;
  api.get("/users/:id/:post", { /*clientOptions*/ });
  api.get("/users/:id/:post", { params: { /*params*/ } });
  api.get("/x", { as: "/*clientAs*/" });
  api.get("/x", { headers: { /*clientHeaders*/ } });
  api.request("/x", { method: "/*requestMethod*/" });
  api.sse("/x/:id", { /*sse*/ });
  for await (const one of api.sse("/x", { events: { price: Body, halt: Body } })) if (one.ok) { one./*message*/; one.event === "/*event*/"; }
  const made = await known.post("/x", { json: 1 });
  if (!made.ok) made.match({ 422: (e) => e.data./*clientData*/, _: () => 1 });
}
`;

interface Message { readonly id?: number; readonly method?: string; readonly result?: unknown; readonly params?: { readonly items?: readonly unknown[] } }

const labelsOf = (result: unknown): readonly string[] => {
  const items: unknown = Array.isArray(result) ? result : typeof result === "object" && result !== null && "items" in result ? result.items : [];
  return Array.isArray(items) ? items.map((item: { readonly label: string }) => item.label.replaceAll(/["?]/g, "")) : [];
};

async function suggestions(): Promise<ReadonlyMap<string, readonly string[]>> {
  let text = SAMPLE;
  const cursors: { readonly name: string; readonly line: number; readonly character: number }[] = [];
  for (let mark = /\/\*(\w+)\*\//.exec(text); mark !== null; mark = /\/\*(\w+)\*\//.exec(text)) {
    const before = text.slice(0, mark.index).split("\n");
    cursors.push({ name: mark[1] ?? "", line: before.length - 1, character: before.at(-1)?.length ?? 0 });
    text = text.slice(0, mark.index) + text.slice(mark.index + mark[0].length);
  }

  const server = Bun.spawn(["bunx", "tsc", "--lsp", "--stdio"], { stdin: "pipe", stdout: "pipe", stderr: "ignore", cwd: import.meta.dir });
  const send = (message: object): void => {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    void server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    void server.stdin.flush();
  };
  send({ id: 0, method: "initialize", params: { processId: process.pid, rootUri: new URL(".", import.meta.url).href, capabilities: { textDocument: { completion: {} } } } });

  const found = new Map<string, readonly string[]>();
  let buffer = Buffer.alloc(0);
  try {
    for await (const chunk of server.stdout) {
      buffer = Buffer.concat([buffer, chunk]);
      for (let head = /Content-Length: (\d+)\r\n\r\n/.exec(buffer.toString("latin1")); head !== null; head = /Content-Length: (\d+)\r\n\r\n/.exec(buffer.toString("latin1"))) {
        const start = head.index + head[0].length;
        const end = start + Number(head[1]);
        if (buffer.length < end) break;
        const message = JSON.parse(buffer.subarray(start, end).toString()) as Message;
        buffer = buffer.subarray(end);
        if (message.method !== undefined) {
          // The server asks for settings: there are none
          if (message.id !== undefined) send({ id: message.id, result: message.params?.items?.map(() => null) ?? null });
        } else if (message.id === 0) {
          send({ method: "initialized", params: {} });
          send({ method: "textDocument/didOpen", params: { textDocument: { uri: HERE, languageId: "typescript", version: 1, text } } });
          for (const [i, { line, character }] of cursors.entries()) send({ id: i + 1, method: "textDocument/completion", params: { textDocument: { uri: HERE }, position: { line, character } } });
        } else {
          found.set(cursors[(message.id ?? 0) - 1]?.name ?? "", labelsOf(message.result));
          if (found.size === cursors.length) return found;
        }
      }
    }
    throw new Error("The language server stopped");
  } finally {
    server.kill();
  }
}

test("an editor suggests what can be written", async () => {
  const at = await suggestions();
  expect(at.get("match")).toEqual(expect.arrayContaining(["404", "422", "5xx", "http", "timeout", "parse", "invalid-data", "_"]));
  expect(at.get("match")).not.toContain("aborted");
  expect(at.get("error")).toEqual(expect.arrayContaining(["data", "status", "body", "message"]));
  expect(at.get("error")).not.toContain("retryAfter");
  expect(at.get("data")).toEqual(["text"]);
  expect(at.get("options")).toEqual(expect.arrayContaining(["method", "json", "schema", "errors", "timeout"]));
  expect(at.get("method")).toEqual(expect.arrayContaining(["GET", "POST", "QUERY"]));
  expect(at.get("as")).toEqual(["blob", "none", "response", "text"]);
  expect(at.get("headers")).toEqual(expect.arrayContaining(["Authorization", "Content-Type", "Idempotency-Key"]));
  expect(at.get("headers")).not.toContain("Cookie");
  expect(at.get("errors")).toEqual(expect.arrayContaining(["404", "422", "500"]));
  expect(at.get("client")).toEqual(expect.arrayContaining(["origins", "errors", "headers", "onError", "retry", "customHeaders"]));
  expect(at.get("mock")).toEqual(["reply", "events", "lines", "fail"]);
  expect(at.get("methods")).toEqual(expect.arrayContaining(["get", "post", "query", "request"]));
  expect(at.get("clientOptions")).toEqual(expect.arrayContaining(["params", "search", "schema", "retry"]));
  expect(at.get("params")).toEqual(["id", "post"]);
  expect(at.get("clientAs")).toEqual(["blob", "none", "response", "text"]);
  expect(at.get("clientHeaders")).toEqual(expect.arrayContaining(["Authorization"]));
  expect(at.get("requestMethod")).toEqual(expect.arrayContaining(["PROPFIND"]));
  expect(at.get("sse")).toEqual(expect.arrayContaining(["params", "events", "until", "reconnect", "idleTimeout", "schema"]));
  expect(at.get("message")).toEqual(expect.arrayContaining(["data", "event", "id"]));
  expect(at.get("event")).toEqual(expect.arrayContaining(["halt", "price"]));
  expect(at.get("clientData")).toEqual(["text"]);
}, 20_000);
