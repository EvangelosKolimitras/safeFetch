import { describe, expect, test } from "bun:test";
import { inspect } from "node:util";
import { object, string } from "../src/check.ts";
import { basic, bearer, createClient, custom, safeFetch, secret, type Auth } from "../src/index.ts";
import { mockFetch, type MockCall } from "../src/testing.ts";

const BASE = "https://api.test/v1";
const tokenOf = (call: MockCall | undefined): string | null | undefined => call?.headers.get("Authorization");

/** An API that takes one token at a time; `rotate()` makes the one before invalid. */
function setUp(make: (server: { readonly token: () => string; readonly rotate: () => string }) => Auth) {
  let count = 1;
  const token = (): string => `t${count}`;
  const mock = mockFetch();
  for (const route of ["GET /me", "POST /things", "PUT /files"] as const) {
    mock.on(route).reply((call) => (tokenOf(call) === `Bearer ${token()}` ? Response.json(call.body) : new Response("", { status: 401 })));
  }
  const auth = make({ token, rotate: () => { count++; return token(); } });
  return { mock, api: createClient({ baseUrl: BASE, fetch: mock, auth, origins: ["https://files.test"] }), rotate: () => { count++; } };
}

describe("bearer", () => {
  test("sends its token to the baseUrl, and nowhere else", async () => {
    const { mock, api } = setUp(() => bearer({ token: secret("t1") }));
    mock.on("GET https://files.test/a").reply(200, 1);
    expect(await api.get("/me")).toMatchObject({ ok: true });
    await api.get("https://files.test/a");
    await api.get("/me", { auth: false });
    await api.get("/me", { headers: { authorization: "Bearer other" } });
    await api.get("https://files.test/a", { auth: bearer({ token: "own" }) });
    expect(mock.calls.map(tokenOf)).toEqual(["Bearer t1", null, null, "Bearer other", "Bearer own"]);
  });

  test("a function is asked each time", async () => {
    let user: string | undefined = "a";
    const { mock, api } = setUp(() => bearer({ token: async () => user }));
    await api.get("/me");
    user = "b";
    await api.get("/me");
    expect(mock.calls.map(tokenOf)).toEqual(["Bearer a", "Bearer b"]);
    user = undefined;
    expect(await api.get("/me")).toMatchObject({ error: { kind: "auth", reason: "no-credentials", attempts: 0 } });
    expect(mock.calls).toHaveLength(2);
  });

  test("without refresh, a 401 is a 401", async () => {
    const { mock, api } = setUp(() => bearer({ token: "old" }));
    expect(await api.get("/me")).toMatchObject({ error: { kind: "http", status: 401, attempts: 1 } });
    expect(mock.calls).toHaveLength(1);
  });

  test("refreshes once for everyone, and sends each request again once", async () => {
    let refreshes = 0;
    const { mock, api, rotate } = setUp((server) => bearer({
      token: "old",
      refresh: async () => { refreshes++; await Bun.sleep(5); return server.token(); },
    }));
    const all = await Promise.all([api.get("/me"), api.post("/things", { json: 1 }), api.get("/me"), api.put("/files", { body: "x" })]);
    expect(all.map((one) => one.ok)).toEqual([true, true, true, true]);
    expect(refreshes).toBe(1);
    expect(mock.calls).toHaveLength(8);
    // The new token is kept
    await api.get("/me");
    expect(refreshes).toBe(1);
    rotate();
    expect(await api.get("/me")).toMatchObject({ ok: true });
    expect(refreshes).toBe(2);
  });

  test("a late 401 for the old token doesn't refresh again", async () => {
    let refreshes = 0;
    const mock = mockFetch();
    const answer = (wait: number) => async (call: MockCall): Promise<Response> => {
      const old = tokenOf(call) === "Bearer old";
      if (old) await Bun.sleep(wait);
      return old ? new Response("", { status: 401 }) : Response.json(1);
    };
    mock.on("GET /fast").reply(answer(0));
    mock.on("GET /slow").reply(answer(30));
    const api = createClient({ baseUrl: BASE, fetch: mock, auth: bearer({ token: "old", refresh: async () => { refreshes++; return "new"; } }) });
    const [fast, slow] = await Promise.all([api.get("/fast"), api.get("/slow")]);
    expect([fast.ok, slow.ok, refreshes]).toEqual([true, true, 1]);
  });

  test("a new token that is refused too is a 401, and doesn't go round in circles", async () => {
    let refreshes = 0;
    const { mock, api } = setUp(() => bearer({ token: "old", refresh: async () => { refreshes++; return "bad"; } }));
    expect(await api.get("/me")).toMatchObject({ error: { kind: "http", status: 401, attempts: 2 } });
    expect([refreshes, mock.calls.length]).toEqual([1, 2]);
  });

  test("the first token can come from refresh too, once for everyone", async () => {
    let refreshes = 0;
    const { mock, api } = setUp((server) => bearer({ refresh: async () => { refreshes++; return server.token(); } }));
    const [a, b] = await Promise.all([api.get("/me"), api.get("/me")]);
    expect([a.ok, b.ok, refreshes, mock.calls.length]).toEqual([true, true, 1, 2]);
  });

  test("a refresh that fails says why, to everyone who waited", async () => {
    const down = mockFetch();
    down.on("POST /refresh").reply(503);
    const { mock, api } = setUp(() => bearer({ token: "old", refresh: async () => {
      const fresh = await safeFetch("https://login.test/refresh", { method: "POST", fetch: { ...down, answer: (request, control) => down.answer(new Request("https://login.test/refresh", request), control) }, schema: object({ token: string }) });
      return fresh.ok ? fresh.data.token : fresh;
    } }));
    down.on("POST https://login.test/refresh").reply(503);
    const all = await Promise.all([api.get("/me"), api.get("/me")]);
    for (const one of all) expect(one).toMatchObject({ error: { kind: "auth", reason: "refresh-failed", cause: { kind: "http", status: 503 }, attempts: 1 } });
    expect(mock.calls).toHaveLength(2);
    expect(down.calls).toHaveLength(1);
    const thrown = setUp(() => bearer({ token: "old", refresh: () => Promise.reject(new RangeError("a bug")) }));
    expect(await thrown.api.get("/me")).toMatchObject({ error: { reason: "refresh-failed", cause: new RangeError("a bug") } });
    const asked = setUp(() => bearer({ token: () => { throw new RangeError("a bug"); } }));
    expect(await asked.api.get("/me")).toMatchObject({ error: { reason: "credentials-failed", attempts: 0 } });
  });

  test("a function that still gives the refused token gets the new one", async () => {
    let refreshes = 0;
    const { api, rotate } = setUp((server) => bearer({ token: () => "t0", refresh: async () => { refreshes++; return server.token(); } }));
    expect((await api.get("/me")).ok).toBe(true);
    expect((await api.get("/me")).ok).toBe(true);
    expect(refreshes).toBe(1);
    rotate();
    expect((await api.get("/me")).ok).toBe(true);
    expect((await api.get("/me")).ok).toBe(true);
    expect(refreshes).toBe(2);
  });

  test("after a logout the refreshed token is gone, whoever keeps it", async () => {
    let stored: string | undefined = "old", refreshes = 0;
    const { mock, api } = setUp((server) => bearer({ token: () => stored, refresh: async () => {
      if (++refreshes > 1) return { ok: false, error: "logged out" };
      return stored = server.token();
    } }));
    expect((await api.get("/me")).ok).toBe(true);
    stored = undefined;
    expect(await api.get("/me")).toMatchObject({ error: { kind: "auth", cause: "logged out" } });
    expect(mock.calls).toHaveLength(2);

    const auth = bearer({ token: "t1" });
    const own = setUp(() => auth);
    expect((await own.api.get("/me")).ok).toBe(true);
    auth.clear();
    expect(await own.api.get("/me")).toMatchObject({ error: { reason: "no-credentials" } });
    auth.set(secret("t1"));
    expect((await own.api.get("/me")).ok).toBe(true);
  });

  test("a logout during a refresh wins", async () => {
    const auth = bearer({ token: "old", refresh: async () => { auth.clear(); return "t1"; } });
    const { mock, api } = setUp(() => auth);
    expect(await api.get("/me")).toMatchObject({ error: { kind: "auth", reason: "no-credentials" } });
    expect(mock.calls).toHaveLength(1);
  });

  test("a stream can't be sent again", async () => {
    let refreshes = 0;
    const { mock, api } = setUp((server) => bearer({ token: "old", refresh: async () => { refreshes++; return server.token(); } }));
    expect(await api.put("/files", { body: new Blob(["a"]).stream() })).toMatchObject({ error: { status: 401 } });
    expect([refreshes, mock.calls.length]).toEqual([0, 1]);
  });

  test("waiting for a refresh ends with the request's own limits, not the refresh", async () => {
    let finish = (_: string): void => {};
    const { api } = setUp(() => bearer({ token: "old", refresh: () => new Promise((resolve) => { finish = resolve; }) }));
    const controller = new AbortController();
    const patient = api.get("/me");
    const [short, total, stopped] = await Promise.all([
      api.get("/me", { timeout: "20ms" }), api.get("/me", { totalTimeout: "20ms" }), api.get("/me", { signal: controller.signal }), Bun.sleep(10).then(() => controller.abort("left")),
    ]);
    expect(short).toMatchObject({ error: { kind: "timeout", limit: "attempt" } });
    expect(total).toMatchObject({ error: { kind: "timeout", limit: "total" } });
    expect(stopped).toMatchObject({ error: { kind: "aborted", reason: "left" } });
    finish("t1");
    expect((await patient).ok).toBe(true);
  });

  test("a try with new credentials doesn't use up a retry", async () => {
    const mock = mockFetch();
    mock.on("GET /x").reply(401).reply(503).reply(503).reply(200, 1);
    const said: string[] = [];
    const api = createClient({ baseUrl: BASE, fetch: mock, auth: bearer({ token: "a", refresh: async () => "b" }), onRetry: ({ why }) => said.push(why) });
    expect(await api.get("/x")).toMatchObject({ ok: true });
    expect(said[0]).toBe("the server answered 401: trying with new credentials");
  });

  test("a token with a line break isn't sent, and isn't shown", async () => {
    const { api } = setUp(() => bearer({ token: "to\nken" }));
    const result = await api.get("/me");
    expect(result).toMatchObject({ error: { kind: "invalid-request", reason: "header-injection" } });
    expect(JSON.stringify(result)).not.toContain("ken\"");
  });
});

test("basic encodes any name and password, and refuses a colon in the name", async () => {
  const { mock, api } = setUp(() => basic({ username: "ada", password: secret("pä:ss") }));
  await api.get("/me");
  expect(atob(tokenOf(mock.calls[0])?.slice("Basic ".length) ?? "")).toBe("ada:p\u00c3\u00a4:ss");
  const wrong = setUp(() => basic({ username: "a:b", password: "" }));
  expect(await wrong.api.get("/me")).toMatchObject({ error: { kind: "auth", reason: "credentials-failed" } });
});

test("custom sees the request, and can refresh a session that no header shows", async () => {
  let session = "old";
  const mock = mockFetch();
  mock.on("POST /x").reply(() => new Response("1", { status: session === "old" ? 401 : 200 }));
  const api = createClient({ baseUrl: BASE, fetch: mock, auth: custom({
    headers: ({ method, url, body }) => ({ "X-Signature": secret(`${method} ${url} ${body}`) }),
    refresh: async () => { session = "new"; },
  }) });
  expect(await api.post("/x", { json: { a: 1 }, search: { q: "1" } })).toMatchObject({ ok: true });
  expect(mock.calls.map((call) => call.headers.get("X-Signature"))).toEqual(Array(2).fill(`POST ${BASE}/x?q=1 {"a":1}`));
});

test("a secret doesn't show, however it is printed", () => {
  const key = secret("hunter2");
  expect(key.reveal()).toBe("hunter2");
  for (const shown of [String(key), JSON.stringify({ key }), inspect({ key }), Bun.inspect({ key }), Object.values(key).join("")]) expect(shown).not.toContain("hunter2");
  expect(JSON.stringify({ key })).toBe('{"key":"[redacted]"}');
});
