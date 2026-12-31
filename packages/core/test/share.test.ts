import { describe, expect, setSystemTime, test } from "bun:test";
import { number, object, string } from "../src/check.ts";
import { bearer, createClient, type ClientOptions } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";

const BASE = "https://api.test/v1";
const slowly = (status = 200) => async (): Promise<Response> => { await Bun.sleep(5); return Response.json({ id: 1 }, { status }); };

/** A client whose GETs and QUERYs are shared. */
function setUp(options: Pick<ClientOptions, "onRequest" | "onError" | "auth" | "headers"> = {}) {
  const mock = mockFetch();
  mock.on("GET /x").reply(slowly());
  mock.on("QUERY /x").reply(slowly());
  return { mock, api: createClient({ baseUrl: BASE, fetch: mock, dedupe: true, origins: ["https://files.test"], ...options }) };
}

describe("dedupe", () => {
  test("sends the same request once at a time, and gives everyone data of their own", async () => {
    const seen: number[] = [];
    const { mock, api } = setUp({ onRequest: ({ attempt }) => seen.push(attempt) });
    const [a, b, text] = await Promise.all([api.get("/x", { schema: object({ id: number }) }), api.get("/x"), api.get("/x", { as: "text", headers: { Accept: "application/json" } })]);
    expect(mock.calls).toHaveLength(1);
    expect(seen).toEqual([1]);
    if (!a.ok || !b.ok) throw new Error("both should work");
    expect(a.data).toEqual({ id: 1 });
    expect(b.data).toEqual({ id: 1 });
    expect(a.data).not.toBe(b.data);
    expect(text).toMatchObject({ data: '{"id":1}' });
    await api.get("/x");
    expect(mock.calls).toHaveLength(2);
  });

  test("each checks the answer for itself", async () => {
    const { mock, api } = setUp();
    const [good, bad] = await Promise.all([api.get("/x", { schema: object({ id: number }) }), api.get("/x", { schema: object({ id: string }) })]);
    expect([good.ok, bad.ok, mock.calls.length]).toEqual([true, false, 1]);
  });

  test("only what is the same in every way is shared", async () => {
    const { mock, api } = setUp();
    await Promise.all([
      api.get("/x"), api.get("/x", { search: { a: 1 } }), api.get("/x", { headers: { "X-User": "b" } }), api.get("/x", { credentials: "include" }), api.get("/x", { dedupe: false }),
      api.query("/x", { json: { a: 1 } }), api.query("/x", { json: { a: 1 } }), api.query("/x", { json: { a: 2 } }), api.query("/x", { body: new URLSearchParams("a=1") }), api.query("/x", { body: new URLSearchParams("a=1") }),
    ]);
    expect(mock.calls).toHaveLength(9);
  });

  test("never what does its work each time, nor a Response", async () => {
    const { mock, api } = setUp();
    mock.on("POST /x").reply(slowly());
    mock.on("PUT /x").reply(slowly());
    await Promise.all([api.post("/x", { json: 1 }), api.post("/x", { json: 1 }), api.put("/x", { json: 1 }), api.put("/x", { json: 1 })]);
    expect(mock.calls).toHaveLength(4);
    const own = createClient({ baseUrl: BASE, fetch: mock });
    await Promise.all([own.get("/x"), own.get("/x")]);
    expect(mock.calls).toHaveLength(6);
  });

  test("one that leaves doesn't stop the others", async () => {
    const { mock, api } = setUp();
    const controller = new AbortController();
    const [left, late, stayed] = [api.get("/x", { signal: controller.signal }), api.get("/x", { timeout: "1ms", retry: false }), api.get("/x")];
    controller.abort("left");
    expect(await left).toMatchObject({ error: { kind: "aborted", reason: "left" } });
    expect(await late).toMatchObject({ error: { kind: "timeout" } });
    expect((await stayed).ok).toBe(true);
    expect(mock.calls).toHaveLength(1);
  });

  test("once everyone has left, the request is aborted, and the next one is new", async () => {
    let aborted = 0, sent = 0;
    const api = createClient({ baseUrl: BASE, dedupe: true, fetch: (request) => {
      sent++;
      return new Promise((_, reject) => request.signal.addEventListener("abort", () => { aborted++; reject(request.signal.reason); }));
    } });
    const one = new AbortController(), other = new AbortController();
    const both = [api.get("/x", { signal: one.signal }), api.get("/x", { signal: other.signal })];
    one.abort();
    await both[0];
    expect(aborted).toBe(0);
    other.abort();
    await both[1];
    expect([aborted, sent]).toEqual([1, 1]);
    expect(await api.get("/x", { timeout: "5ms", retry: false })).toMatchObject({ error: { kind: "timeout" } });
    expect([aborted, sent]).toEqual([2, 2]);
  });

  test("failures are shared, and so are the tries after them", async () => {
    const errors: string[] = [];
    const { mock, api } = setUp({ onError: ({ kind }) => errors.push(kind) });
    mock.on("GET /flaky").reply(slowly(503)).fail("network").reply(slowly());
    const all = await Promise.all(Array.from({ length: 5 }, () => api.get("/flaky")));
    expect(all.every((one) => one.ok)).toBe(true);
    expect(mock.calls).toHaveLength(3);
    mock.on("GET /late").fail("timeout");
    for (const one of await Promise.all([api.get("/late"), api.get("/late")])) expect(one).toMatchObject({ error: { kind: "timeout", attempts: 3 } });
    expect(mock.calls).toHaveLength(6);
    expect(errors).toEqual(["timeout", "timeout"]);
  });

  test("with real waiting between tries too", async () => {
    let sent = 0;
    const api = createClient({ baseUrl: BASE, dedupe: true, fetch: async () => { await Bun.sleep(20); return new Response("1", { status: ++sent === 1 ? 503 : 200 }); } });
    const all = await Promise.all([api.get("/x"), api.get("/x"), api.get("/x")]);
    expect([all.every((one) => one.ok), sent]).toEqual([true, 2]);
  });

  test("a bug in a hook, or a missing mock, reaches everyone", async () => {
    const { api } = setUp();
    const both = [api.get("/none"), api.get("/none")];
    for (const one of both) await expect(one).rejects.toThrow("mockFetch has no answer for GET /v1/none");
    const bug = setUp({ onRequest: () => { throw new RangeError("a bug"); } });
    for (const one of [bug.api.get("/x"), bug.api.get("/x")]) await expect(one).rejects.toThrow(RangeError);
  });

  test("a body that breaks off, and a status Response refuses", async () => {
    const broken = (): Response => new Response(new ReadableStream({ start: (controller) => controller.error(new Error("gone")) }));
    const { mock, api } = setUp();
    mock.on("GET /broken").reply(broken);
    expect(await api.get("/broken", { retry: false })).toMatchObject({ error: { kind: "network" } });
    mock.on("GET /blocked").reply(999);
    expect(await api.get("/blocked")).toMatchObject({ error: { status: 999 } });
    mock.on("GET /nothing").reply(204);
    expect(await api.get("/nothing")).toMatchObject({ ok: true, status: 204, data: undefined });
  });

  test("with a refresh in between: one 401, one refresh, one more request", async () => {
    let refreshes = 0;
    const { mock, api } = setUp({ auth: bearer({ token: "old", refresh: async () => { refreshes++; return "new"; } }) });
    mock.on("GET /me").reply((call) => slowly(call.headers.get("Authorization") === "Bearer new" ? 200 : 401)());
    const all = await Promise.all([api.get("/me"), api.get("/me"), api.get("/me")]);
    expect([all.every((one) => one.ok), refreshes, mock.calls.length]).toEqual([true, 1, 2]);
  });
});

test("whoever comes, leaves or tries again when, each gets an answer of their own, and nothing is sent twice at a time", async () => {
  const seed = Number(process.env["SEED"] ?? Date.now() % 100_000);
  let state = seed;
  /** A whole number below `n`. */
  const random = (n: number): number => (state = (state * 48_271 + 11) % 2_147_483_647) % n;
  const rounds = Array.from({ length: 60 }, async () => {
    const flying = new Map<string, number>();
    let most = 0, token = "t0", refreshes = 0;
    const plan = Array.from({ length: 80 }, () => ({ wait: random(8), status: [200, 200, 200, 503, 404, 401][random(6)] ?? 200, breaks: random(8) === 0 }));
    let step = 0;
    const api = createClient({
      baseUrl: BASE, dedupe: true,
      auth: bearer({ token, refresh: async () => { refreshes++; await Bun.sleep(1); return token = `t${refreshes}`; } }),
      fetch: async (request) => {
        const key = `${request.url} ${request.headers.get("Authorization")}`;
        const now = (flying.get(key) ?? 0) + 1;
        flying.set(key, now);
        most = Math.max(most, now);
        const { wait, status, breaks } = plan[step++ % plan.length] ?? { wait: 0, status: 200, breaks: false };
        try {
          await new Promise((resolve, reject) => {
            request.signal.addEventListener("abort", () => reject(request.signal.reason));
            setTimeout(resolve, wait);
          });
          if (breaks) throw new TypeError("broke");
          return Response.json({ url: request.url }, { status, headers: { "Retry-After": "0" } });
        } finally {
          flying.set(key, (flying.get(key) ?? 1) - 1);
        }
      },
    });
    await Promise.all(Array.from({ length: 12 }, async () => {
      const path = `/p${random(2)}`, leaves = random(4) === 0, short = random(4) === 0, comes = random(6), stays = random(8);
      await Bun.sleep(comes);
      const controller = new AbortController();
      if (leaves) setTimeout(() => controller.abort("left"), stays);
      const got = await api.get(path, { signal: controller.signal, timeout: short ? "3ms" : "5s", cacheFor: random(2) === 0 ? "1m" : false });
      if (got.ok) expect(got.data).toEqual({ url: `${BASE}${path}` });
      else if (got.error.kind === "aborted") expect(leaves).toBe(true);
      else if (got.error.kind === "timeout") expect(short).toBe(true);
      else expect(["http", "network"]).toContain(got.error.kind);
    }));
    expect(most).toBe(1);
    expect([...flying.values()].every((count) => count === 0)).toBe(true);
  });
  try {
    await Promise.all(rounds);
  } catch (error) {
    throw new Error(`Failed with SEED=${seed}`, { cause: error });
  }
}, 20_000);

describe("cacheFor", () => {
  test("answers from memory until it is too old, for each request's own idea of old", async () => {
    try {
      setSystemTime(new Date("2027-01-01T00:00:00Z"));
      const { mock, api } = setUp();
      const get = (cacheFor: "10s" | "1m") => api.get("/x", { cacheFor });
      const [a, b] = await Promise.all([get("1m"), get("1m")]);
      expect([a.ok, b.ok, mock.calls.length]).toEqual([true, true, 1]);
      expect(await get("1m")).toMatchObject({ ok: true, data: { id: 1 }, status: 200 });
      expect(mock.calls).toHaveLength(1);
      setSystemTime(new Date("2027-01-01T00:00:30Z"));
      await get("1m");
      expect(mock.calls).toHaveLength(1);
      await get("10s");
      expect(mock.calls).toHaveLength(2);
      // Nobody asked for it to be kept
      await api.get("/x");
      expect(mock.calls).toHaveLength(3);
      setSystemTime(new Date("2027-01-01T00:02:00Z"));
      await get("1m");
      expect(mock.calls).toHaveLength(4);
      // A clock set back doesn't make an answer new
      setSystemTime(new Date("2026-01-01T00:00:00Z"));
      await get("1m");
      expect(mock.calls).toHaveLength(5);
    } finally {
      setSystemTime();
    }
  });

  test("keeps no failure, and nobody else's answer", async () => {
    let user = "a";
    const { mock, api } = setUp({ auth: bearer({ token: () => user }) });
    mock.on("GET /me").reply((call) => Response.json(call.headers.get("Authorization")));
    const me = () => api.get("/me", { cacheFor: "1m" });
    expect(await me()).toMatchObject({ data: "Bearer a" });
    user = "b";
    expect(await me()).toMatchObject({ data: "Bearer b" });
    user = "a";
    expect(await me()).toMatchObject({ data: "Bearer a" });
    expect(mock.calls).toHaveLength(2);
    mock.on("GET /missing").reply(404).reply(200, 1);
    expect((await api.get("/missing", { cacheFor: "1m" })).ok).toBe(false);
    expect((await api.get("/missing", { cacheFor: "1m" })).ok).toBe(true);
  });

  test("a cached answer is checked again, and an aborted request gets none", async () => {
    const { mock, api } = setUp();
    await api.get("/x", { cacheFor: "1m" });
    expect(await api.get("/x", { cacheFor: "1m", schema: object({ id: string }) })).toMatchObject({ error: { kind: "invalid-data", attempts: 0 } });
    expect(await api.get("/x", { cacheFor: "1m", signal: AbortSignal.abort("no") })).toMatchObject({ error: { kind: "aborted", attempts: 0 } });
    expect(await api.get("/x", { cacheFor: "soon" as "1m" })).toMatchObject({ error: { reason: "invalid-timeout" } });
    expect(mock.calls).toHaveLength(1);
  });

  test("another fetch has answers of its own", async () => {
    const { mock, api } = setUp();
    await api.get("/x", { cacheFor: "1m" });
    expect(await api.get("/x", { cacheFor: "1m", fetch: () => Promise.resolve(Response.json("other")) })).toMatchObject({ data: "other" });
    expect(await api.get("/x", { cacheFor: "1m" })).toMatchObject({ data: { id: 1 } });
    expect(mock.calls).toHaveLength(1);
  });

  test("the oldest answers go when there are too many", async () => {
    const mock = mockFetch();
    mock.on("GET /items/:id").reply(200, 1);
    const api = createClient({ baseUrl: BASE, fetch: mock, cacheFor: "1m" });
    const get = (id: number) => api.get("/items/:id", { params: { id } });
    for (let id = 0; id <= 500; id++) await get(id);
    expect(mock.calls).toHaveLength(501);
    await get(500);
    await get(1);
    expect(mock.calls).toHaveLength(501);
    await get(0);
    expect(mock.calls).toHaveLength(502);
  });
});

describe("invalidate", () => {
  const PATHS = ["/users", "/users/1", "/users/1/posts", "/users/2", "/usersettings"] as const;
  /** Which paths are asked for again after `change`. */
  async function forgotten(change: (api: ReturnType<typeof make>) => unknown): Promise<readonly string[]> {
    const mock = mockFetch();
    const api = make(mock);
    for (const path of PATHS) mock.on(`GET ${path}`).reply(200, 1);
    for (const method of ["POST", "PUT", "QUERY", "HEAD"] as const) for (const path of PATHS) mock.on(`${method} ${path}`).reply(method === "PUT" ? 500 : 200, 1);
    for (const path of PATHS) await api.get(path as string);
    await change(api);
    mock.reset();
    for (const path of PATHS) mock.on(`GET ${path}`).reply(200, 1);
    for (const path of PATHS) await api.get(path as string);
    return mock.calls.map((call) => new URL(call.url).pathname.replace("/v1", ""));
  }
  const make = (mock: ReturnType<typeof mockFetch>) => createClient({ baseUrl: BASE, fetch: mock, cacheFor: "1m" });

  test("a path and what is beneath it, a parameter, or everything", async () => {
    expect(await forgotten(() => {})).toEqual([]);
    expect(await forgotten((api) => api.invalidate())).toEqual([...PATHS]);
    expect(await forgotten((api) => api.invalidate("/"))).toEqual([...PATHS]);
    expect(await forgotten((api) => api.invalidate("/users"))).toEqual(["/users", "/users/1", "/users/1/posts", "/users/2"]);
    expect(await forgotten((api) => api.invalidate("/users/:id"))).toEqual(["/users/1", "/users/1/posts", "/users/2"]);
    expect(await forgotten((api) => api.invalidate("/users/:id", { id: 1 }))).toEqual(["/users/1", "/users/1/posts"]);
    expect(await forgotten((api) => api.invalidate("/users/:id/posts"))).toEqual(["/users/1/posts"]);
    expect(await forgotten((api) => api.invalidate("https://api.test/v1/users/2"))).toEqual(["/users/2"]);
  });

  test("what was changed, even if the answer was an error, and not what was only read", async () => {
    expect(await forgotten((api) => api.post("/users/1", { json: 1 }))).toEqual(["/users/1", "/users/1/posts"]);
    expect(await forgotten((api) => api.put("/users/2", { json: 1 }))).toEqual(["/users/2"]);
    expect(await forgotten((api) => api.query("/users", { json: 1 }))).toEqual([]);
    expect(await forgotten((api) => api.head("/users"))).toEqual([]);
  });

  test("an answer that was on its way isn't kept, and nobody new gets it", async () => {
    const { mock, api } = setUp();
    const before = api.get("/x", { cacheFor: "1m" });
    api.invalidate("/x");
    const after = api.get("/x", { cacheFor: "1m" });
    expect([(await before).ok, (await after).ok]).toEqual([true, true]);
    expect(mock.calls).toHaveLength(2);
    await api.get("/x", { cacheFor: "1m" });
    expect(mock.calls).toHaveLength(2);
  });

  test("a path that can't be one is a mistake in the code", () => {
    const { api } = setUp();
    expect(() => api.invalidate("https://evil.test" as string)).toThrow("only sends requests to");
    expect(() => api.invalidate("/users/:id" as string, { ids: 1 })).toThrow('no parameter "ids"');
  });
});
