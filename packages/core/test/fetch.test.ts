import { describe, expect, test } from "bun:test";
import { array, number, object, optional, string } from "../src/check.ts";
import { safeFetch, statusName, type FailureStatus, type Result } from "../src/index.ts";
import { STATUS_NAMES } from "../src/tables/status.ts";
import { startRaw, startServer } from "./server.ts";

const at = startServer();
const User = object({ id: number, name: string });

/** The failure, or a failing test. */
function errorOf<E>(result: { readonly ok: true } | { readonly ok: false; readonly error: E }): E {
  if (result.ok) throw new Error("it worked");
  return result.error;
}
/** The data, or a failing test. */
function dataOf<D>(result: Result<D>): D {
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
}

describe("an answer", () => {
  test("is checked by its schema", async () => {
    const user = await safeFetch(`${at}/json`, { schema: User });
    if (!user.ok) throw new Error(user.error.message);
    expect(user.data).toEqual({ id: 1, name: "Ada" });
    expect(user).toMatchObject({ status: 200, code: 200 });
    expect(user.headers.get("content-type")).toContain("application/json");
  });

  test("is read as asked", async () => {
    expect(dataOf(await safeFetch(`${at}/json`))).toEqual({ id: 1, name: "Ada" });
    expect(dataOf(await safeFetch(`${at}/text`, { as: "text" }))).toBe("hello");
    expect(await dataOf(await safeFetch(`${at}/text`, { as: "blob" })).text()).toBe("hello");
    expect(await dataOf(await safeFetch(`${at}/json`, { as: "response" })).json()).toEqual({ id: 1, name: "Ada" });
    expect(dataOf(await safeFetch(`${at}/text`, { as: "none" }))).toBeUndefined();
    expect(dataOf(await safeFetch(`${at}/json`, { method: "HEAD" }))).toBeUndefined();
  });

  test.each([204, 205])("without a body (%i) is undefined", async (status) => {
    expect(dataOf(await safeFetch(`${at}/bodyless/${status}`))).toBeUndefined();
    expect(dataOf(await safeFetch(`${at}/bodyless/${status}`, { schema: optional(User) }))).toBeUndefined();
    expect(errorOf(await safeFetch(`${at}/bodyless/${status}`, { schema: User })).kind).toBe("invalid-data");
  });

  test("with a 2xx nobody uses is a success", async () => {
    expect(await safeFetch(`${at}/status/299`, { as: "text" })).toMatchObject({ ok: true, status: "other", code: 299 });
  });
});

describe("a request", () => {
  const Echo = object({ method: string, headers: object({ accept: string, "content-type": optional(string) }), body: string });

  test("sends JSON as JSON", async () => {
    const sent = dataOf(await safeFetch(`${at}/echo`, { method: "POST", json: { a: [1] }, schema: Echo }));
    expect(sent).toMatchObject({ method: "POST", body: '{"a":[1]}', headers: { accept: "application/json", "content-type": "application/json" } });
  });

  test("keeps headers you set", async () => {
    const sent = dataOf(await safeFetch(`${at}/echo`, { method: "PATCH", json: {}, schema: Echo, headers: { "content-type": "application/merge-patch+json", Accept: "application/json;q=1" } }));
    expect(sent.headers).toMatchObject({ "content-type": "application/merge-patch+json", accept: "application/json;q=1" });
  });

  test("can be a QUERY, and any body fetch() takes", async () => {
    expect(dataOf(await safeFetch(`${at}/echo`, { method: "QUERY", json: { q: "a" }, schema: Echo }))).toMatchObject({ method: "QUERY", body: '{"q":"a"}' });
    expect(dataOf(await safeFetch(`${at}/echo`, { method: "PUT", body: "plain", schema: Echo })).body).toBe("plain");
    const stream = new Blob(["streamed"]).stream();
    expect(dataOf(await safeFetch(`${at}/echo`, { method: "POST", body: stream, schema: Echo })).body).toBe("streamed");
  });
});

describe("a status that isn't a success", () => {
  /** Those `Bun.serve` can send: it refuses numbers above 599. */
  const sendable = Object.keys(STATUS_NAMES).map(Number).filter((code) => code >= 300 && code < 600 && code !== 444) as FailureStatus[];

  test.each(sendable)("%i", async (code) => {
    // A redirect without Location is an answer like any other
    const error = errorOf(await safeFetch(`${at}/status/${code}`, { retry: false }));
    expect(error).toMatchObject({ kind: "http", status: code, code, name: statusName(code), class: `${Math.floor(code / 100)}xx` });
    expect(error.message).toBe(`GET ${at}/status/${code}: the server answered ${code} ${statusName(code)}`);
  });

  test("and has no name has its class", async () => {
    expect(errorOf(await safeFetch(`${at}/status/441`))).toMatchObject({ status: "other", code: 441, class: "4xx", name: undefined });
    expect(errorOf(await safeFetch(`${at}/status/555`))).toMatchObject({ status: "other", code: 555, class: "5xx" });
    expect(errorOf(await safeFetch(`${at}/status/444`))).toMatchObject({ status: "other", code: 444, class: "4xx" });
  });

  test("and is above 599", async () => {
    const raw = startRaw("HTTP/1.1 999 Request denied\r\nContent-Length: 2\r\nConnection: close\r\n\r\nno");
    expect(errorOf(await safeFetch(raw))).toMatchObject({ status: 999, class: "other", name: "Request Denied", body: "no" });
  });

  test("has its declared data, checked", async () => {
    const errors = { 422: object({ fields: array(string) }) };
    const fields = encodeURIComponent('{"fields":["name"]}');
    const error = errorOf(await safeFetch(`${at}/status/422?body=${fields}`, { errors }));
    if (error.kind !== "http" || error.status !== 422) throw new Error(error.message);
    expect(error.data.fields).toEqual(["name"]);
    expect(error.body).toBe('{"fields":["name"]}');

    expect(errorOf(await safeFetch(`${at}/status/422?body={}`, { errors }))).toMatchObject({ kind: "invalid-data", code: 422, issues: [{ path: ["fields"] }] });
    expect(errorOf(await safeFetch(`${at}/status/422?body=oops`, { errors }))).toMatchObject({ kind: "parse", code: 422, text: "oops" });
    expect(errorOf(await safeFetch(`${at}/status/409?body=oops`, { errors }))).toMatchObject({ kind: "http", status: 409, body: "oops" });
  });

  const withHeader = (code: number, name: string, value: string) => safeFetch(`${at}/status/${code}?headers=${encodeURIComponent(new URLSearchParams({ [name]: value }).toString())}`, { retry: false });

  test("says when to try again", async () => {
    expect(errorOf(await withHeader(429, "Retry-After", "120"))).toMatchObject({ retryAfter: 120_000 });
    expect(errorOf(await withHeader(503, "Retry-After", new Date(Date.now() - 5000).toUTCString()))).toMatchObject({ retryAfter: 0 });
    const inAMinute = errorOf(await withHeader(413, "Retry-After", new Date(Date.now() + 60_000).toUTCString()));
    if (inAMinute.kind !== "http" || inAMinute.status !== 413) throw new Error(inAMinute.message);
    expect(inAMinute.retryAfter).toBeWithin(50_000, 60_001);
    for (const nonsense of ["-1", "1.5", "soon"]) expect(errorOf(await withHeader(429, "Retry-After", nonsense))).toHaveProperty("retryAfter", undefined);
    expect(errorOf(await safeFetch(`${at}/status/429`, { retry: false }))).toHaveProperty("retryAfter", undefined);
    expect(errorOf(await withHeader(500, "Retry-After", "1"))).not.toHaveProperty("retryAfter");
  });

  test("says what is allowed, and how to authenticate", async () => {
    expect(errorOf(await withHeader(405, "Allow", "GET, HEAD,"))).toMatchObject({ allow: ["GET", "HEAD"] });
    expect(errorOf(await withHeader(401, "WWW-Authenticate", 'Bearer realm="a"'))).toMatchObject({ challenges: [{ scheme: "Bearer", realm: "a" }] });
    expect(errorOf(await safeFetch(`${at}/status/401`))).toHaveProperty("challenges", undefined);
  });
});

describe("no usable answer", () => {
  test("is a network failure when there is none", async () => {
    const closed = Bun.serve({ port: 0, fetch: () => new Response() });
    const url = closed.url.href;
    await closed.stop(true);
    const error = errorOf(await safeFetch(url, { retry: false }));
    expect(error).toMatchObject({ kind: "network", offline: false, attempts: 1 });
    if (error.kind === "network") expect(error.cause).toBeInstanceOf(Error);
  });

  test("is a network failure when it breaks off", async () => {
    const raw = startRaw("HTTP/1.1 200 OK\r\nContent-Length: 100\r\nConnection: close\r\n\r\n{");
    expect(errorOf(await safeFetch(raw, { retry: false })).kind).toBe("network");
    // The status says more than what is missing of its body
    const refused = startRaw("HTTP/1.1 500 Oops\r\nContent-Length: 100\r\nConnection: close\r\n\r\n{");
    expect(errorOf(await safeFetch(refused))).toMatchObject({ kind: "http", status: 500, body: "" });
  });

  test("is a parse failure when it isn't JSON", async () => {
    expect(errorOf(await safeFetch(`${at}/html`))).toMatchObject({ kind: "parse", code: 200, contentType: "text/html", text: "<h1>Log in</h1>" });
    expect(errorOf(await safeFetch(`${at}/empty`))).toMatchObject({ kind: "parse", text: "" });
  });

  test("is invalid data when the schema says so", async () => {
    const error = errorOf(await safeFetch(`${at}/json`, { schema: object({ id: string }) }));
    expect(error).toMatchObject({ kind: "invalid-data", code: 200, value: { id: 1, name: "Ada" }, issues: [{ path: ["id"], message: "expected a string, got 1" }] });
    expect(error.message).toEndWith("isn't what the schema says at id: expected a string, got 1");
    expect(errorOf(await safeFetch(`${at}/json`, { schema: (value) => typeof value === "string" })).kind).toBe("invalid-data");
  });

  test("rejects only for a bug in a schema", async () => {
    const broken = (_: unknown): _ is string => { throw new RangeError("a bug"); };
    await expect(safeFetch(`${at}/json`, { schema: broken })).rejects.toThrow(RangeError);
  });
});

describe("a request that ends early", () => {
  // Safari's engine does this now and then
  test("ends also when fetch() doesn't notice", async () => {
    const stuck = (status: number) => () => Promise.resolve(new Response(new ReadableStream({ pull: () => new Promise(() => {}) }), { status }));
    for (const fetch of [stuck(200), stuck(404), () => new Promise<Response>(() => {})]) {
      expect(errorOf(await safeFetch("https://a.b", { fetch, timeout: "20ms", retry: false }))).toMatchObject({ kind: "timeout", limit: "attempt" });
      expect(errorOf(await safeFetch("https://a.b", { fetch, signal: AbortSignal.timeout(20) }))).toMatchObject({ kind: "timeout", limit: "signal" });
    }
  });

  test("ran out of time", async () => {
    expect(errorOf(await safeFetch(`${at}/slow`, { timeout: "20ms", retry: false }))).toMatchObject({ kind: "timeout", limit: "attempt" });
    expect(errorOf(await safeFetch(`${at}/slow-body`, { timeout: "50ms", retry: false }))).toMatchObject({ kind: "timeout", limit: "attempt" });
    expect(errorOf(await safeFetch(`${at}/slow-body/500`, { timeout: "50ms", retry: false }))).toMatchObject({ kind: "timeout" });
    expect(errorOf(await safeFetch(`${at}/slow`, { signal: AbortSignal.timeout(20) }))).toMatchObject({ kind: "timeout", limit: "signal" });
  });

  test("was aborted, whatever the reason", async () => {
    for (const reason of [undefined, "left the page", 0, null, new TypeError("mine")]) {
      const controller = new AbortController();
      setTimeout(() => controller.abort(reason), 10);
      const error = errorOf(await safeFetch(`${at}/slow`, { signal: controller.signal }));
      if (error.kind !== "aborted") throw new Error(error.message);
      if (reason === undefined) expect(error.reason).toBeInstanceOf(DOMException);
      else expect(error.reason).toBe(reason);
    }
  });

  test("was aborted before it began, or while its body came", async () => {
    expect(errorOf(await safeFetch(`${at}/json`, { signal: AbortSignal.abort("no") }))).toMatchObject({ kind: "aborted", reason: "no" });
    const controller = new AbortController();
    setTimeout(() => controller.abort("no"), 50);
    expect(errorOf(await safeFetch(`${at}/slow-body`, { signal: controller.signal }))).toMatchObject({ kind: "aborted", reason: "no" });
  });

  test("was ended by whichever came first", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 60);
    expect(errorOf(await safeFetch(`${at}/slow`, { signal: controller.signal, timeout: "10ms", retry: false })).kind).toBe("timeout");
  });
});

describe("a request that can't be sent", () => {
  /** What the types refuse and data from elsewhere can still be. */
  const send = (url: string, options: object = {}): Promise<Result<unknown>> => safeFetch(url, options as { readonly timeout: "5s" });

  test.each([
    ["not a url", {}, "invalid-url"],
    ["http://", {}, "invalid-url"],
    ["ftp://a.b/c", {}, "invalid-url"],
    ["javascript:alert(1)", {}, "invalid-url"],
    ["https://ada:secret@a.b/", {}, "credentials-in-url"],
    ["https://a.b", { headers: { "X-A": "1\r\nX-Admin: 1" } }, "header-injection"],
    ["https://a.b", { headers: { "X A": "1" } }, "invalid-header"],
    ["https://a.b", { headers: { "X-A": "✓" } }, "invalid-header"],
    ["https://a.b", { method: "POST", json: undefined }, "unserializable-json"],
    ["https://a.b", { method: "POST", json: 1n }, "unserializable-json"],
    ["https://a.b", { timeout: "soon" }, "invalid-timeout"],
    ["https://a.b", { timeout: "-1s" }, "invalid-timeout"],
    ["https://a.b", { timeout: "36000m" }, "invalid-timeout"],
    ["https://a.b", { totalTimeout: "1h" }, "invalid-timeout"],
    ["https://a.b", { retry: 1.5 }, "invalid-option"],
    ["https://a.b", { retry: -1 }, "invalid-option"],
    ["http://a.b", {}, "insecure-url"],
    ["http://localhost.a.b", {}, "insecure-url"],
    ["https://a.b/:id", {}, "invalid-param"],
    ["https://a.b/:id", { params: { id: "" } }, "invalid-param"],
    ["https://a.b/:id", { params: { id: Number.NaN } }, "invalid-param"],
    ["https://a.b/:id", { params: { id: 1, other: 2 } }, "invalid-param"],
    ["https://a.b/:toString", {}, "invalid-param"],
    ["https://a.b/x/:id/y", { params: { id: ".." } }, "path-traversal"],
    ["https://a.b/?a=1", { search: { a: 2 } }, "duplicate-search"],
    ["https://a.b", { method: "GET", body: "a" }, "invalid-option"],
    ["https://a.b", { method: "POST", json: 1, body: "a" }, "invalid-option"],
  ])("%s %o", async (url, options, reason) => {
    expect(errorOf(await send(url, options))).toMatchObject({ kind: "invalid-request", reason, attempts: 0 });
  });

  test("keeps secrets out of what it says", async () => {
    const seen = async (url: string, options?: object) => { const e = errorOf(await send(url, options)); return Bun.inspect({ ...e, body: "" }) + e.message; };
    expect(await seen("https://ada:hunter2@a.b/")).not.toContain("hunter2");
    expect(await seen("//ada:hunter2@a.b/?token=hunter2#hunter2")).not.toContain("hunter2");
    expect(await seen("https://a.b/?token=hunter2", { headers: { Authorization: "Bearer hunter2✓" } })).not.toContain("hunter2");
    expect(await seen(`${at}/status/404?token=hunter2&b=hunter2#hunter2`)).not.toContain("hunter2");
    expect(errorOf(await send(`${at}/status/404?token=hunter2&b=1`)).request).toEqual({ method: "GET", url: `${at}/status/404?token=…&b=…` });
  });
});
