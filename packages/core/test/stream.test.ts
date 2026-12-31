/** Streams against a real server that ends, breaks and stands still. */
import { afterAll, describe, expect, test } from "bun:test";
import { number, object } from "../src/check.ts";
import { bearer, createClient, idempotencyKey, type RequestError } from "../src/index.ts";
import { Lines, sseParser, type Part, type SseMemory } from "../src/stream.ts";
import { mockFetch } from "../src/testing.ts";

const Price = object({ amount: number });
const encoder = new TextEncoder();
const EVENTS = { "Content-Type": "text/event-stream; charset=utf-8" };

interface Seen { readonly path: string; readonly lastId: string | null; readonly accept: string | null; readonly auth: string | null; readonly signal: AbortSignal }
const seen: Seen[] = [];
const visits = (path: string): readonly Seen[] => seen.filter((one) => one.path === path);

/** Sends each part in turn: text, or a pause in ms. `"HANG"` never ends. */
function parts(...given: readonly (string | number)[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async start(controller) {
      try {
        for (const part of given) {
          if (part === "HANG") return;
          if (typeof part === "number") await Bun.sleep(part);
          else controller.enqueue(encoder.encode(part));
        }
        controller.close();
      } catch { /* the client left */ }
    },
  });
}

const server = Bun.serve({
  port: 0,
  idleTimeout: 0,
  error: () => new Response(null, { status: 500 }),
  async fetch(request) {
    const { pathname: path } = new URL(request.url);
    seen.push({ path, lastId: request.headers.get("Last-Event-ID"), accept: request.headers.get("Accept"), auth: request.headers.get("Authorization"), signal: request.signal });
    const time = visits(path).length;
    switch (path.split("/")[1]) {
      case "lines": return new Response(parts('{"amount":1}\n{"amo', 5, 'unt":2}\r\n\n{"amount":3}'), { headers: { "Content-Type": "application/x-ndjson" } });
      case "bad-line": return new Response('{"amount":1}\n{"amount":"2"}\n{"amount":3}\n');
      case "cut-line": return new Response('{"amount":1}\n{"amou');
      case "resumes": return time === 1
        ? new Response(parts("retry: 5\nid: a1\ndata: 1\n\n", "id: ü2\ndata: 2\n\nid: lost\ndata: never whole\n"), { headers: EVENTS })
        : time === 2 ? new Response(parts("data: 3\n\n"), { headers: EVENTS }) : new Response(null, { status: 204 });
      case "flaky": return time === 1 ? new Response(parts("data: 1\n\n"), { headers: EVENTS }) : time < 4 ? new Response("busy", { status: 503 }) : time === 4 ? new Response(parts("data: 2\n\n"), { headers: EVENTS }) : new Response(null, { status: 204 });
      case "empty": return new Response(parts(": hello\n\n"), { headers: EVENTS });
      case "chat": return new Response(parts('data: {"amount":1}\n\n', 'data: {"amount":2}\n\n', ...(path.endsWith("cut") ? [] : ["data: [DONE]\n\n", "HANG"])), { headers: EVENTS });
      case "half": return new Response(parts("data: 1\n\ndata: 2\n"), { headers: EVENTS });
      case "quiet": return new Response(parts("data: 1\n\n", "HANG"), { headers: EVENTS });
      case "beats": return new Response(parts("data: 1\n\n", 30, ":\n", 30, ":\n", 30, ":\n", 30, "data: 2\n\n"), { headers: EVENTS });
      case "events": return new Response(parts('event: price\ndata: {"amount":1}\n\nevent: new\ndata: ?\n\nevent: toString\ndata: ?\n\nevent: halt\ndata: 7\n\nevent: price\ndata: {}\n\n', "HANG"), { headers: EVENTS });
      case "login": return new Response("<h1>Log in</h1>", { headers: { "Content-Type": "text/html" } });
      case "late": await Bun.sleep(1000); return new Response(null, { status: 204 });
      case "private": return request.headers.get("Authorization") === "Bearer new" ? new Response(parts("data: 1\n\n", "HANG"), { headers: EVENTS }) : new Response(null, { status: 401 });
      default: return new Response("no such route", { status: 404 });
    }
  },
});
afterAll(() => void server.stop(true));

const errors: RequestError[] = [];
const retries: string[] = [];
const api = createClient({ baseUrl: server.url.origin, onError: (error) => errors.push(error), onRetry: ({ why }) => retries.push(why) });

/** Everything a stream gives: the data of each item, or how it failed. */
async function all(stream: AsyncIterable<{ readonly ok: true; readonly data: unknown } | { readonly ok: false; readonly error: RequestError }>, most: number = 50): Promise<readonly unknown[]> {
  const got: unknown[] = [];
  for await (const item of stream) {
    got.push(item.ok ? item.data : item.error.kind);
    if (got.length === most) break;
  }
  return got;
}

describe("lines of JSON", () => {
  test("come one by one, wherever the pieces are cut", async () => {
    expect(await all(api.ndjson("/lines", { schema: Price }))).toEqual([{ amount: 1 }, { amount: 2 }, { amount: 3 }]);
    expect(visits("/lines")[0]?.accept).toContain("application/x-ndjson");
  });
  test("one that isn't what the schema says ends it", async () => {
    const got = await all(api.ndjson("/bad-line", { schema: Price }));
    expect(got).toEqual([{ amount: 1 }, "invalid-data"]);
    expect(errors.at(-1)?.message).toBe(`GET ${server.url.origin}/bad-line: a line isn't what the schema says at amount: expected a number, got "2"`);
  });
  test("one that breaks off is no line", async () => {
    expect(await all(api.ndjson("/cut-line"))).toEqual([{ amount: 1 }, "parse"]);
  });
  test("a status that isn't a success is the only item", async () => {
    expect(await all(api.ndjson("/nowhere"))).toEqual(["http"]);
  });
  test("nothing is sent before it is read, and each loop sends its own", async () => {
    const before = visits("/lines").length;
    const lines = api.ndjson("/lines");
    await Bun.sleep(10);
    expect(visits("/lines").length).toBe(before);
    await all(lines);
    await all(lines);
    expect(visits("/lines").length).toBe(before + 2);
  });
});

describe("server-sent events", () => {
  test("go on where they broke off", async () => {
    const ids: string[] = [];
    for await (const message of api.sse("/resumes")) {
      if (!message.ok) throw new Error(message.error.message);
      ids.push(`${message.id}=${String(message.data)}`);
    }
    expect(ids).toEqual(["a1=1", "ü2=2", "ü2=3"]);
    // The third message never came whole, so its id doesn't count
    expect(visits("/resumes").map(({ lastId }) => lastId === null ? null : Buffer.from(lastId, "latin1").toString())).toEqual([null, "ü2", "ü2"]);
    expect(visits("/resumes")[0]?.accept).toBe("text/event-stream");
  });
  test("wait out a server that is busy", async () => {
    expect(await all(api.sse("/flaky"))).toEqual([1, 2]);
    expect(visits("/flaky").length).toBe(5);
  }, 10_000);
  test("give up when nothing ever comes", async () => {
    expect(await all(api.sse("/empty", { retry: 2 }))).toEqual(["network"]);
    expect(visits("/empty").length).toBe(3);
    expect(errors.at(-1)).toMatchObject({ attempts: 3, message: expect.stringContaining("again and again") });
  });
  test("a POST is never sent again, and ends at its last message", async () => {
    const chat = { method: "POST", json: {}, schema: Price, until: "[DONE]" } as const;
    expect(await all(api.sse("/chat/whole", chat))).toEqual([{ amount: 1 }, { amount: 2 }]);
    expect(await all(api.sse("/chat/cut", chat))).toEqual([{ amount: 1 }, { amount: 2 }, "network"]);
    expect(errors.at(-1)?.message).toContain('the stream ended before "[DONE]"');
    expect(visits("/chat/cut").length).toBe(1);
  });
  test("a POST with a key may connect again", async () => {
    const got = await all(api.sse("/chat/again/cut", { method: "POST", json: {}, reconnect: true, idempotencyKey: idempotencyKey("a") }), 3);
    expect(got).toEqual([{ amount: 1 }, { amount: 2 }, { amount: 1 }]);
  });
  test("without reconnecting, a message that breaks off is a failure", async () => {
    expect(await all(api.sse("/half", { reconnect: false }))).toEqual([1, "network"]);
    expect(errors.at(-1)?.message).toContain("in the middle of a message");
  });
  test("each event is checked by its own schema, and others are left out", async () => {
    const got: unknown[] = [];
    for await (const message of api.sse("/events", { events: { price: Price, halt: number } })) {
      got.push(message.ok ? message.event === "price" ? message.data.amount : -message.data : message.error.message.split(": ").at(-2));
    }
    expect(got).toEqual([1, -7, `a message (price) isn't what the schema says at amount`]);
  });
  test("a page to log in is not a stream", async () => {
    expect(await all(api.sse("/login"))).toEqual(["parse"]);
    expect(errors.at(-1)).toMatchObject({ contentType: "text/html", text: "<h1>Log in</h1>", code: 200 });
  });
  test("credentials are renewed when connecting", async () => {
    const auth = bearer({ token: "old", refresh: () => Promise.resolve("new") });
    expect(await all(createClient({ baseUrl: server.url.origin, auth }).sse("/private"), 1)).toEqual([1]);
    expect(visits("/private").map((one) => one.auth)).toEqual(["Bearer old", "Bearer new"]);
  });
});

describe("how long, and until when", () => {
  test("break ends the connection", async () => {
    expect(await all(api.sse("/quiet/break"), 1)).toEqual([1]);
    for (let i = 0; i < 100 && visits("/quiet/break")[0]?.signal.aborted !== true; i++) await Bun.sleep(5);
    expect(visits("/quiet/break")[0]?.signal.aborted).toBe(true);
    expect(visits("/quiet/break").length).toBe(1);
  });
  test("your signal ends it while it waits for a message", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort("enough"), 30);
    expect(await all(api.sse("/quiet/abort", { signal: controller.signal }))).toEqual([1, "aborted"]);
    expect(errors.at(-1)).toMatchObject({ reason: "enough" });
  });
  test("your signal ends it while it waits to connect again", async () => {
    const controller = new AbortController();
    const stream = createClient({ baseUrl: server.url.origin, onRetry: () => controller.abort() }).sse("/half", { signal: controller.signal });
    expect(await all(stream)).toEqual([1, "aborted"]);
  });
  test("timeout is for the start, and totalTimeout for all of it", async () => {
    expect(await all(api.sse("/late", { timeout: "30ms", retry: false }))).toEqual(["timeout"]);
    expect(await all(api.sse("/beats", { timeout: "50ms" }), 2)).toEqual([1, 2]);
    expect(await all(api.sse("/quiet/total", { totalTimeout: "50ms" }))).toEqual([1, "timeout"]);
    expect(errors.at(-1)).toMatchObject({ limit: "total" });
  });
  test("idleTimeout counts from what came last, comments too", async () => {
    expect(await all(api.sse("/beats", { idleTimeout: "100ms" }), 2)).toEqual([1, 2]);
    expect(await all(api.sse("/quiet/idle", { idleTimeout: "30ms", reconnect: false }))).toEqual([1, "timeout"]);
    expect(errors.at(-1)).toMatchObject({ limit: "idle" });
    expect(await all(api.sse("/quiet/idle/again", { idleTimeout: "30ms" }), 2)).toEqual([1, 1]);
  });
  test("the time you take with a message doesn't count", async () => {
    const got: unknown[] = [];
    for await (const line of api.ndjson("/lines", { idleTimeout: "60ms" })) {
      got.push(line.ok);
      await Bun.sleep(80);
    }
    expect(got).toEqual([true, true, true]);
  });
  test("a duration that isn't one is said, not ignored", async () => {
    expect(await all(api.sse("/quiet", { idleTimeout: "soon" as never }))).toEqual(["invalid-request"]);
    expect(await all(api.sse("/quiet", { totalTimeout: "soon" as never }))).toEqual(["invalid-request"]);
  });
  test("a hook that throws is a bug, not a failure", async () => {
    const buggy = createClient({ baseUrl: server.url.origin, onResponse: () => { throw new RangeError("mine"); } });
    await expect(all(buggy.sse("/quiet"))).rejects.toThrow("mine");
  });
});

describe("with a mock", () => {
  test("a stream ends after the last of its answers", async () => {
    const mock = mockFetch(), mocked = createClient({ baseUrl: "/api", fetch: mock });
    mock.on("GET /prices").events([{ data: { amount: 1 }, id: "7" }, { event: "note", data: "two\nlines" }], { cut: true }).events([{ data: 3 }]);
    const got: unknown[] = [];
    for await (const one of mocked.sse("/prices", { as: "text" })) got.push(one.ok ? [one.event, one.data, one.id] : one.error.kind);
    expect(got).toEqual([["message", '{"amount":1}', "7"], ["note", "two\nlines", "7"], ["message", "3", "7"]]);
    expect(mock.calls.map((call) => call.headers.get("Last-Event-ID"))).toEqual([null, "7", "7"]);
  });
  test("lines, and a connection that breaks off", async () => {
    const mock = mockFetch(), mocked = createClient({ baseUrl: "/api", fetch: mock });
    mock.on("GET /rows").lines([1, { a: 2 }]);
    expect(await all(mocked.ndjson("/rows"))).toEqual([1, { a: 2 }]);
    mock.on("GET /rows").lines([1], { cut: true });
    expect(await all(mocked.ndjson("/rows"))).toEqual([1, "network"]);
    mock.on("GET /rows").fail("timeout");
    expect(await all(mocked.ndjson("/rows"))).toEqual(["timeout"]);
  });
  test("a stream forgets what it may have changed", async () => {
    const mock = mockFetch(), mocked = createClient({ baseUrl: "/api", fetch: mock, cacheFor: "5m" });
    mock.on("GET /chats").reply(200, []);
    mock.on("POST /chats").lines([1]);
    await mocked.get("/chats");
    expect(await all(mocked.ndjson("/chats", { method: "POST", json: {} }))).toEqual([1]);
    await mocked.get("/chats");
    expect(mock.calls.length).toBe(3);
  });
});

/** The standard's own steps on the whole text at once: what the parser has to agree with. */
function model(text: string): readonly Part[] {
  const found: Part[] = [];
  let data = "", type = "", id = "", lastId = "";
  const whole = text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
  whole.pop();
  for (const line of whole) {
    if (line === "") {
      lastId = id;
      if (data !== "") found.push({ data: data.slice(0, -1), event: type === "" ? "message" : type, id: lastId });
      data = type = "";
      continue;
    }
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "data") data += `${value}\n`;
    if (field === "event") type = value;
    if (field === "id" && !value.includes("\0")) id = value;
  }
  return found;
}

test("any text, cut anywhere, is read as the standard says", () => {
  const seed = Number(process.env["SEED"] ?? Math.floor(Math.random() * 2 ** 31));
  let state = seed;
  const random = (below: number): number => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return Math.floor((state / 2 ** 31) * below);
  };
  const TOKENS = ["data", "data:", "data: ", "event: a", "event:", "id: 1", "id:", "id: \0", "retry: 5", ":", " ", "é", "🙂", "\uFEFF", "x: y", "\n", "\r", "\r\n", "\n\n", "\r\n\r\n", "\r\r"];
  for (let run = 0; run < 3000; run++) {
    const text = Array.from({ length: random(30) }, () => TOKENS[random(TOKENS.length)] ?? "").join("");
    const bytes = encoder.encode(text);
    const memory: SseMemory = { id: "", wait: 0 };
    const parser = sseParser(memory);
    const got: Part[] = [];
    for (let at = 0; at < bytes.length;) {
      const to = at + random(6);
      got.push(...parser.push(bytes.subarray(at, to)));
      at = to;
    }
    if (JSON.stringify(got) !== JSON.stringify(model(text))) throw new Error(`SEED=${seed}, run ${run}: ${JSON.stringify(text)}\n got ${JSON.stringify(got)}\nwant ${JSON.stringify(model(text))}`);
  }
});

test("a line in thousands of pieces takes no longer than its length", () => {
  const lines = new Lines(/\n/);
  const piece = encoder.encode("x".repeat(1000));
  const start = performance.now();
  for (let i = 0; i < 20_000; i++) lines.push(piece);
  expect(lines.push(encoder.encode("\n"))[0]?.length).toBe(20_000_000);
  expect(performance.now() - start).toBeLessThan(2000);
});
