/** How far an answer or an upload is. The browser's own XMLHttpRequest was tried by hand: here one like it sends with `fetch()`. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { number, object, string } from "../src/check.ts";
import { bearer, createClient, idempotencyKey, safeFetch, type Progress } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";
import { upload, withProgress } from "../src/upload.ts";

let logins = 0, busy = 0, counted = 0;
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname: path } = new URL(request.url);
    switch (path) {
      case "/file": return new Response(new Uint8Array(300_000), { headers: { "Content-Type": "image/png" } });
      case "/packed": return new Response(Bun.gzipSync(JSON.stringify("a".repeat(5000))), { headers: { "Content-Encoding": "gzip", "Content-Type": "application/json" } });
      case "/pieces": return new Response(new ReadableStream({ async start(controller) {
        for (const part of ["[1", ",2", "]"]) { controller.enqueue(new TextEncoder().encode(part)); await Bun.sleep(5); }
        controller.close();
      } }));
      case "/gone": return new Response("gone", { status: 410 });
      case "/private": if (request.headers.get("Authorization") !== "Bearer new") { logins++; return new Response(null, { status: 401 }); } break;
      case "/busy": if (busy++ === 0) return new Response(null, { status: 503 }); break;
      case "/count": return Response.json(request.method === "GET" ? ++counted : null);
      case "/big": return Response.json({ why: "size" }, { status: 413 });
      case "/slow": await Bun.sleep(500); break;
    }
    const bytes = await request.arrayBuffer();
    return Response.json({ size: bytes.byteLength, type: request.headers.get("Content-Type")?.split(";")[0], method: request.method, own: request.headers.get("X-Own") });
  },
});
const at = (path: string): string => `${server.url.origin}${path}`;

/** As much of the browser's as `@osofos/safefetch/upload` uses. */
class FakeXhr extends EventTarget {
  /** Between one piece and the next, in ms; never the next when it is `Infinity`. */
  static pause = 0;
  readonly upload = new EventTarget();
  responseType = "";
  withCredentials = false;
  status = 0;
  response: unknown;
  readonly #headers: [string, string][] = [];
  readonly #controller = new AbortController();
  #received = "";
  #to: readonly [string, URL] = ["", new URL("http://none")];
  open(method: string, url: URL): void { this.#to = [method, url]; }
  setRequestHeader(name: string, value: string): void { this.#headers.push([name, value]); }
  getAllResponseHeaders(): string { return this.#received; }
  abort(): void { this.#controller.abort(); this.dispatchEvent(new Event("abort")); }
  send(body: BodyInit): void {
    const [method, url] = this.#to;
    const request = new Request(url, { method, headers: this.#headers, body, signal: this.#controller.signal });
    const go = async (): Promise<void> => {
      const bytes = await request.clone().arrayBuffer();
      for (const part of [0, 0.5, 1]) {
        if (this.#controller.signal.aborted) return;
        const progress = Object.assign(new Event(part === 0 ? "loadstart" : "progress"), { loaded: bytes.byteLength * part, total: bytes.byteLength, lengthComputable: true });
        this.upload.dispatchEvent(progress);
        await (FakeXhr.pause === Infinity ? new Promise(() => {}) : Bun.sleep(FakeXhr.pause));
      }
      // oxlint-disable-next-line safefetch/no-raw-fetch -- this stands in for the browser
      const answer = await fetch(request);
      this.status = answer.status;
      this.response = await answer.arrayBuffer();
      this.#received = [...answer.headers].map(([name, value]) => `${name}: ${value}\r\n`).join("");
      this.dispatchEvent(new Event("load"));
    };
    go().catch(() => this.#controller.signal.aborted || this.dispatchEvent(new Event("error")));
  }
}
beforeAll(() => { Object.assign(globalThis, { XMLHttpRequest: FakeXhr }); });
afterAll(() => {
  Reflect.deleteProperty(globalThis, "XMLHttpRequest");
  void server.stop(true);
});

describe("a download", () => {
  const follow = (): { readonly steps: Progress[]; readonly onDownload: (progress: Progress) => void } => {
    const steps: Progress[] = [];
    return { steps, onDownload: (progress) => steps.push(progress) };
  };
  test("says how far it is, and is the same answer", async () => {
    const { steps, onDownload } = follow();
    const file = await safeFetch(at("/file"), { as: "blob", onDownload });
    if (!file.ok) throw new Error(file.error.message);
    expect([file.data.size, file.data.type]).toEqual([300_000, "image/png"]);
    expect(steps[0]).toEqual({ loaded: 0, total: 300_000 });
    expect(steps.at(-1)).toEqual({ loaded: 300_000, total: 300_000 });
    expect(steps.map(({ loaded }) => loaded)).toEqual(steps.map(({ loaded }) => loaded).toSorted((a, b) => a - b));
  });
  test("doesn't claim a total nobody knows", async () => {
    for (const path of ["/pieces", "/packed"]) {
      const { steps, onDownload } = follow();
      const got = await safeFetch(at(path), { onDownload });
      expect(got.ok).toBe(true);
      expect(steps.at(-1)?.loaded).toBeGreaterThan(4);
      expect(steps.every(({ loaded, total }) => total === undefined || loaded <= total)).toBe(true);
    }
  });
  test("says nothing about an answer that is a failure", async () => {
    const { steps, onDownload } = follow();
    expect((await safeFetch(at("/gone"), { onDownload })).ok).toBe(false);
    expect(steps).toEqual([]);
  });
  test("that is watched isn't shared", async () => {
    const mock = mockFetch(), api = createClient({ baseUrl: "/api", fetch: mock, cacheFor: "5m" });
    mock.on("GET /a").reply(200, 1);
    const { steps, onDownload } = follow();
    await Promise.all([api.get("/a"), api.get("/a", { onDownload }), api.get("/a")]);
    expect(mock.calls.length).toBe(2);
    expect(steps.at(-1)?.loaded).toBe(1);
  });
  test("with a function that throws is a bug, not a failure", async () => {
    await expect(safeFetch(at("/file"), { as: "blob", onDownload: () => { throw new RangeError("mine"); } })).rejects.toThrow("mine");
  });
});

describe("an upload", () => {
  const Sent = object({ size: number });
  test("says how far it is, and gives a result like any other", async () => {
    const steps: Progress[] = [];
    const sent = await upload(at("/files"), { body: new Blob(["x".repeat(1000)], { type: "text/plain" }), headers: { "X-Own": "1" }, schema: Sent, onUpload: (progress) => steps.push(progress) });
    expect(sent).toMatchObject({ ok: true, status: 200, data: { size: 1000, type: "text/plain", method: "POST", own: "1" } });
    expect(steps).toEqual([{ loaded: 0, total: 1000 }, { loaded: 500, total: 1000 }, { loaded: 1000, total: 1000 }]);
  });
  test("of a form keeps the form's own type", async () => {
    const form = new FormData();
    form.set("file", new Blob(["abc"]), "a.txt");
    expect(await upload(at("/files"), { method: "PUT", body: form, onUpload: () => {} })).toMatchObject({ data: { type: "multipart/form-data", method: "PUT" } });
    expect(await upload(at("/files"), { json: { a: 1 }, onUpload: () => {} })).toMatchObject({ data: { type: "application/json", size: 7 } });
  });
  test("fails in the same ways", async () => {
    const tooBig = await upload(at("/big"), { body: "x", errors: { 413: object({ why: string }) }, onUpload: () => {} });
    expect(tooBig.ok || tooBig.match({ 413: (e) => e.data.why, _: (e) => e.message })).toBe("size");
    expect(await upload("http://127.0.0.1:1/", { body: "x", onUpload: () => {} })).toMatchObject({ error: { kind: "network", attempts: 1 } });
    const controller = new AbortController();
    setTimeout(() => controller.abort("no"), 20);
    expect(await upload(at("/slow"), { body: "x", signal: controller.signal, onUpload: () => {} })).toMatchObject({ error: { kind: "aborted", reason: "no" } });
    expect(await upload(at("/slow"), { body: "x", timeout: "20ms", onUpload: () => {} })).toMatchObject({ error: { kind: "timeout", limit: "attempt" } });
    await expect(upload(at("/files"), { body: "x", onUpload: () => { throw new RangeError("mine"); } })).rejects.toThrow("mine");
  });
  test("may take its time while it moves, and not when it stands still", async () => {
    // 30 seconds, in a test
    const { setTimeout: real } = globalThis;
    const short = (run: () => void, ms?: number): unknown => real(run, ms === 30_000 ? 80 : ms);
    Object.assign(globalThis, { setTimeout: short });
    try {
      FakeXhr.pause = 50;
      expect(await upload(at("/files"), { body: "x", onUpload: () => {} })).toMatchObject({ ok: true });
      expect(await upload(at("/files"), { body: "x", timeout: "80ms", onUpload: () => {} })).toMatchObject({ error: { limit: "attempt" } });
      FakeXhr.pause = Infinity;
      expect(await upload(at("/files"), { body: "x", onUpload: () => {} })).toMatchObject({ error: { kind: "timeout", limit: "idle" } });
    } finally {
      FakeXhr.pause = 0;
      Object.assign(globalThis, { setTimeout: real });
    }
  });
  test("through a client has its address, its credentials and its retries", async () => {
    const auth = bearer({ token: "old", refresh: () => Promise.resolve("new") });
    const api = createClient({ baseUrl: server.url.origin, auth });
    const steps: number[] = [];
    const fetch = withProgress(({ loaded }) => steps.push(loaded));
    expect(await api.post("/private", { body: "1234", fetch, schema: Sent })).toMatchObject({ ok: true, data: { size: 4 } });
    expect([logins, steps]).toEqual([1, [0, 2, 4, 0, 2, 4]]);
    expect(await api.post("/busy", { body: "1234", fetch, retry: 1, idempotencyKey: idempotencyKey() })).toMatchObject({ ok: true });
  });
  test("makes a client's cached answers old", async () => {
    const api = createClient({ baseUrl: server.url.origin, cacheFor: "5m" });
    const times = async (): Promise<unknown> => {
      const got = await api.get("/count", { schema: number });
      return got.ok ? got.data : got.error.message;
    };
    expect([await times(), await times()]).toEqual([1, 1]);
    const sent = await api.post("/count", { body: "x", fetch: withProgress(() => {}) });
    expect(sent.ok).toBe(true);
    expect(await times()).toBe(2);
  });
  test("in a test is answered by the client's mock", async () => {
    const mock = mockFetch(), api = createClient({ baseUrl: "/api", fetch: mock });
    mock.on("POST /files").fail("network");
    expect(await api.post("/files", { body: "x", fetch: withProgress(() => {}) })).toMatchObject({ error: { kind: "network" } });
  });
  test("refuses what can't work, and says why", async () => {
    const why = async (options: object, method: "POST" | "GET" = "POST"): Promise<string> => {
      const sent = await safeFetch(at("/files"), { fetch: withProgress(() => {}), method, ...options } as { readonly method: "POST" });
      return sent.ok ? "sent" : sent.error.kind === "invalid-request" ? sent.error.message.split(": ").slice(1).join(": ") : sent.error.kind;
    };
    expect(await why({}, "GET")).toBe("there is no body to say the progress of");
    expect(await why({ body: new ReadableStream() })).toContain("a stream");
    expect(await why({ body: "x", keepalive: true })).toBe("XMLHttpRequest, which sends this, can't do keepalive: true");
    expect(await why({ body: "x", credentials: "omit" })).toContain("credentials");
    expect(await why({ body: "x", credentials: "include", redirect: "follow", priority: "low" })).toBe("sent");
    Reflect.deleteProperty(globalThis, "XMLHttpRequest");
    expect(await why({ body: "x" })).toContain("only a browser's page or worker");
    Object.assign(globalThis, { XMLHttpRequest: FakeXhr });
  });
});
