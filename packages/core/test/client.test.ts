import { describe, expect, test } from "bun:test";
import { array, number, object, string } from "../src/check.ts";
import { createClient, idempotencyKey, safeFetch, type Hooks } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";

const User = object({ id: number, name: string });
const ada = { id: 1, name: "Ada" };
const BASE = "https://api.test/v1";

function setUp(hooks: Hooks = {}) {
  const mock = mockFetch();
  const api = createClient({ baseUrl: BASE, fetch: mock, headers: { Authorization: "Bearer secret", "X-App": "1" }, origins: ["https://files.test"], errors: { 422: object({ fields: array(string) }) }, ...hooks });
  return { mock, api };
}

describe("a client", () => {
  test("adds paths to its baseUrl, and fills them in", async () => {
    const { mock, api } = setUp();
    mock.on("GET /users/:id/posts/:slug").reply(200, ada);
    const user = await api.get("/users/:id/posts/:slug", { params: { id: 1, slug: "a/b ?#ü" }, search: { tags: ["a", "b"], page: 2, draft: false, q: undefined }, schema: User });
    expect(user).toMatchObject({ ok: true, data: ada });
    expect(mock.calls[0]?.url).toBe(`${BASE}/users/1/posts/a%2Fb%20%3F%23%C3%BC?tags=a&tags=b&page=2&draft=false`);
    expect(mock.calls[0]?.params).toEqual({ id: "1", slug: "a/b ?#ü" });
  });

  test("has a function for each method, and any other", async () => {
    const { mock, api } = setUp();
    for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "QUERY", "OPTIONS", "PROPFIND"] as const) mock.on(`${method} /x`).reply(204);
    await Promise.all([api.get("/x"), api.head("/x"), api.post("/x", { json: 1 }), api.put("/x"), api.patch("/x"), api.delete("/x"), api.query("/x", { json: 1 }), api.options("/x"), api.request("/x", { method: "PROPFIND" })]);
    expect(mock.calls.map((call) => call.method)).toEqual(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "QUERY", "OPTIONS", "PROPFIND"]);
    expect(mock.calls.map((call) => call.body)).toEqual(["", "", "1", "", "", "", "1", "", ""]);
  });

  test("sends its headers, and a request's own win", async () => {
    const { mock, api } = setUp();
    mock.on("GET /x").reply(200, 1);
    await api.get("/x", { headers: { "x-app": "2" } });
    expect(mock.calls[0]?.headers.get("X-App")).toBe("2");
    expect(mock.calls[0]?.headers.get("Authorization")).toBe("Bearer secret");
  });

  test("keeps its headers from other servers", async () => {
    const { mock, api } = setUp();
    mock.on("GET https://files.test/a").reply(200, 1);
    expect(await api.get("https://files.test/a", { headers: { "X-Mine": "1" } })).toMatchObject({ ok: true });
    expect(mock.calls[0]?.headers.get("Authorization")).toBeNull();
    expect(mock.calls[0]?.headers.get("X-Mine")).toBe("1");
  });

  test("checks its errors, and a request's own win", async () => {
    const { mock, api } = setUp();
    mock.on("POST /x").reply(422, { fields: ["a"] });
    const made = await api.post("/x", { json: {} });
    if (made.ok || made.error.kind !== "http" || made.error.status !== 422) throw new Error("expected a 422");
    expect(made.error.data.fields).toEqual(["a"]);
    const own = await api.post("/x", { json: {}, errors: { 422: object({ fields: string }) } });
    expect(own).toMatchObject({ error: { kind: "invalid-data" } });
    // There is no body to check
    mock.on("HEAD /x").reply(422);
    expect(await api.head("/x")).toMatchObject({ error: { kind: "http", status: 422 } });
  });
});

describe("a client goes nowhere else", () => {
  /** A path from outside: the types can't judge it. */
  const go = (path: string, options = {}) => setUp().api.get(path, options);

  test.each([
    ["https://evil.test/x", "origin-not-allowed"],
    ["https://api.test.evil.test/v1/x", "origin-not-allowed"],
    ["https://files.test.evil.test/", "origin-not-allowed"],
    ["http://api.test/v1/x", "origin-not-allowed"],
    ["/../admin", "path-traversal"],
    ["/%2e%2e/admin", "path-traversal"],
    ["/x/..\\..\\admin", "path-traversal"],
    ["https://api.test/admin", "path-traversal"],
    ["https://user:pw@api.test/v1/x", "credentials-in-url"],
  ])("%s", async (path, reason) => {
    expect(await go(path)).toMatchObject({ error: { kind: "invalid-request", reason, attempts: 0 } });
  });

  test("what looks like another server is a path", async () => {
    const mock = mockFetch();
    const api = createClient({ baseUrl: BASE, fetch: mock });
    mock.on("GET //evil.test/x").reply(200, 1);
    expect((await api.get("//evil.test/x")).ok).toBe(true);
    expect(mock.calls[0]?.url).toBe(`${BASE}//evil.test/x`);
  });

  test("a baseUrl that isn't one", async () => {
    const api = createClient({ baseUrl: "nonsense" as string });
    expect(await api.get("/x")).toMatchObject({ error: { reason: "invalid-url" } });
  });
});

describe("trying again", () => {
  test("until it works, for what may pass", async () => {
    const { mock, api } = setUp();
    mock.on("GET /x").fail("network").reply(503).reply(200, 1);
    expect(await api.get("/x")).toMatchObject({ ok: true, data: 1 });
    expect(mock.calls).toHaveLength(3);
    mock.on("QUERY /x").fail("timeout").reply(200, 1);
    expect(await api.query("/x", { json: 1 })).toMatchObject({ ok: true });
  });

  test("two more times and no more, unless you say so", async () => {
    const { mock, api } = setUp();
    mock.on("GET /x").reply(503);
    expect(await api.get("/x")).toMatchObject({ error: { status: 503, attempts: 3 } });
    expect(await api.get("/x", { retry: 4 })).toMatchObject({ error: { attempts: 5 } });
    expect(await api.get("/x", { retry: false })).toMatchObject({ error: { attempts: 1 } });
    expect(await api.get("/x", { retry: 0 })).toMatchObject({ error: { attempts: 1 } });
  });

  test("not for what another try can't change", async () => {
    const { mock, api } = setUp();
    mock.on("GET /missing").reply(404);
    mock.on("GET /broken").reply(500);
    mock.on("GET /text").reply(() => new Response("no JSON"));
    expect(await api.get("/missing")).toMatchObject({ error: { attempts: 1 } });
    expect(await api.get("/broken")).toMatchObject({ error: { attempts: 1 } });
    expect(await api.get("/text")).toMatchObject({ error: { kind: "parse", attempts: 1 } });
  });

  test("never a request that could do its work twice", async () => {
    const mock = mockFetch();
    const api = createClient({ baseUrl: BASE, fetch: mock, retry: 3 });
    mock.on("POST /pay").reply(503);
    mock.on("PATCH /pay").fail("network");
    expect(await api.post("/pay", { json: 1 })).toMatchObject({ error: { attempts: 1 } });
    expect(await api.patch("/pay", { json: 1 })).toMatchObject({ error: { attempts: 1 } });
    expect(await api.post("/pay", { json: 1, idempotencyKey: idempotencyKey("order-1") })).toMatchObject({ error: { attempts: 4 } });
    expect(mock.calls.slice(2).map((call) => call.headers.get("Idempotency-Key"))).toEqual(Array(4).fill("order-1"));
  });

  test("never a stream, which is gone", async () => {
    const { mock, api } = setUp();
    mock.on("PUT /x").reply(503);
    expect(await api.put("/x", { body: new Blob(["a"]).stream() })).toMatchObject({ error: { attempts: 1 } });
  });

  test("waits as long as the server says, and not if that is too long", async () => {
    let tries = 0;
    const flaky = (seconds: string) => (): Promise<Response> => Promise.resolve(++tries === 1 ? new Response("", { status: 429, headers: { "Retry-After": seconds } }) : Response.json(1));
    const start = performance.now();
    expect(await safeFetch("https://a.test", { fetch: flaky("1") })).toMatchObject({ ok: true });
    expect(performance.now() - start).toBeWithin(950, 1900);
    tries = 0;
    expect(await safeFetch("https://a.test", { fetch: flaky("3600") })).toMatchObject({ error: { status: 429, attempts: 1, retryAfter: 3_600_000 } });
  });

  test("stops at the total time, or when it is aborted", async () => {
    const never = (request: Request): Promise<Response> => new Promise((_, reject) => request.signal.addEventListener("abort", () => reject(request.signal.reason)));
    expect(await safeFetch("https://a.test", { fetch: never, totalTimeout: "50ms" })).toMatchObject({ error: { kind: "timeout", limit: "total", attempts: 1 } });
    // The wait would take longer than what is left: no reason to wait at all
    const down = (): Promise<Response> => Promise.resolve(new Response("", { status: 503 }));
    const start = performance.now();
    expect(await safeFetch("https://a.test", { fetch: down, totalTimeout: "100ms" })).toMatchObject({ error: { kind: "http", status: 503, attempts: 1 } });
    expect(performance.now() - start).toBeLessThan(90);
    const controller = new AbortController();
    setTimeout(() => controller.abort("left"), 40);
    expect(await safeFetch("https://a.test", { fetch: down, signal: controller.signal })).toMatchObject({ error: { kind: "aborted", reason: "left", attempts: 1 } });
  });

  test("a key without a value is random", () => {
    expect(idempotencyKey()).toMatch(/^[\da-f]{32}$/);
    expect(idempotencyKey()).not.toBe(idempotencyKey());
  });
});

describe("hooks", () => {
  test("see everything, in order", async () => {
    const seen: string[] = [];
    const { mock, api } = setUp({
      onRequest: ({ attempt, request }) => seen.push(`request ${attempt} ${request.url}`),
      onResponse: ({ attempt, code }) => seen.push(`response ${attempt} ${code}`),
      onRetry: ({ attempt, why }) => seen.push(`retry ${attempt} ${why}`),
      onError: (error) => seen.push(`error ${error.kind}`),
    });
    mock.on("GET /x").reply(503).reply(404);
    await api.get("/x", { search: { token: "secret" } });
    const url = `${BASE}/x?token=…`;
    expect(seen).toEqual([`request 1 ${url}`, "response 1 503", "retry 1 the server answered 503 Service Unavailable", `request 2 ${url}`, "response 2 404", "error http"]);
    seen.length = 0;
    await api.get("https://evil.test" as string);
    expect(seen).toEqual(["error invalid-request"]);
  });

  test("that throw are bugs", async () => {
    const { mock, api } = setUp({ onResponse: () => { throw new RangeError("a bug"); } });
    mock.on("GET /x").reply(200, 1);
    await expect(api.get("/x")).rejects.toThrow(RangeError);
  });
});

describe("mockFetch", () => {
  test("fails a test that asks for something not set up", async () => {
    const { mock, api } = setUp();
    await expect(api.get("/x")).rejects.toThrow("mockFetch has no answer for GET /v1/x. It has: nothing");
    mock.on("GET /users/:id").reply(200);
    await expect(api.get("/users")).rejects.toThrow("It has: GET /users/:id");
  });

  test("answers any status, and whatever a function makes", async () => {
    const { mock, api } = setUp();
    mock.on("GET /blocked").reply(999);
    mock.on("POST /echo").reply((call) => Response.json({ id: call.body.length, name: call.search.get("name") }));
    expect(await api.get("/blocked")).toMatchObject({ error: { status: 999, name: "Request Denied" } });
    expect(await api.post("/echo", { body: "abc", search: { name: "Ada" }, schema: User })).toMatchObject({ data: { id: 3, name: "Ada" } });
  });

  test("ends a request like the real thing, at once", async () => {
    const { mock, api } = setUp();
    mock.on("GET /slow").fail("timeout");
    mock.on("GET /gone").fail("network");
    expect(await api.get("/slow")).toMatchObject({ error: { kind: "timeout", limit: "attempt", attempts: 3 } });
    expect(await api.get("/gone")).toMatchObject({ error: { kind: "network" } });
    expect(await api.get("/gone", { signal: AbortSignal.abort("no") })).toMatchObject({ error: { kind: "aborted", reason: "no" } });
  });

  test("the last route wins, and reset forgets", async () => {
    const { mock, api } = setUp();
    mock.on("GET /x").reply(200, 1);
    mock.on("GET /x").reply(200, 2);
    expect(await api.get("/x")).toMatchObject({ data: 2 });
    mock.reset();
    expect(mock.calls).toEqual([]);
    await expect(api.get("/x")).rejects.toThrow("It has: nothing");
  });

  test("a relative baseUrl works without a page", async () => {
    const mock = mockFetch();
    mock.on("GET /x").reply(200, 1);
    expect(await createClient({ baseUrl: "/api/", fetch: mock }).get("/x")).toMatchObject({ ok: true });
    expect(mock.calls[0]?.url).toBe("http://localhost/api/x");
  });
});
