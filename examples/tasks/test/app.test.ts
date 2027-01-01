import { afterAll, beforeEach, expect, test } from "bun:test";
import { mockFetch } from "@osofos/safefetch/testing";
import { createApi, type Trouble } from "../src/api.ts";
import { messageFor } from "../src/messages.ts";
import { startServer } from "../server.ts";

const signal = new AbortController().signal;
const mock = mockFetch();
beforeEach(() => mock.reset());

/** An app that is logged in, whose server is a mock. */
async function loggedIn(): Promise<ReturnType<typeof createApi>> {
  mock.on("POST /api/refresh").reply(401);
  mock.on("POST /login").reply(200, { token: "t1" });
  const api = createApi({ fetch: mock });
  expect((await api.logIn("Ada")).ok).toBe(true);
  return api;
}

test("a new task that isn't right says what is wrong with it", async () => {
  const api = await loggedIn();
  mock.on("POST /tasks").reply(422, { title: "This is on the list already" });
  const task = await api.add("Twice");
  if (task.ok) throw new Error("It worked");
  expect(task.match({ 422: (e) => e.data.title, _: (e) => messageFor(e) })).toBe("This is on the list already");
});

test("adding a task is tried again under the same key", async () => {
  const api = await loggedIn();
  mock.on("POST /tasks").fail("network").reply(201, { id: 3, title: "Once", isDone: false });
  expect((await api.add("Once")).ok).toBe(true);
  const keys = mock.calls.filter((call) => call.url.endsWith("/tasks")).map((call) => call.headers.get("Idempotency-Key"));
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
});

test("a token that ran out is renewed", async () => {
  const api = await loggedIn();
  mock.on("POST /api/refresh").reply(200, { token: "t2" });
  mock.on("GET /tasks").reply((call) => (call.headers.get("Authorization") === "Bearer t2" ? Response.json([]) : new Response("{}", { status: 401 })));
  expect((await api.load({ signal })).ok).toBe(true);
});

test("without a session, every request says so", async () => {
  mock.on("POST /api/refresh").reply(401);
  const errors: string[] = [];
  const tasks = await createApi({ fetch: mock, onError: (error) => errors.push(messageFor(error)) }).load({ signal });
  expect(tasks.ok ? "it worked" : tasks.error.kind).toBe("auth");
  expect(errors).toEqual(["Log in to go on"]);
});

// The real server, and what it can do wrong

const server = startServer(0);
afterAll(() => server.stop(true));

/** What a browser does with the session's cookie. */
function browser(): (input: string | URL | Request, init?: RequestInit) => Promise<Response> {
  let cookie = "";
  return async (input, init) => {
    const request = new Request(input, init);
    request.headers.set("Cookie", cookie);
    // oxlint-disable-next-line safefetch/no-raw-fetch -- this is what safeFetch sends with
    const response = await fetch(request);
    cookie = response.headers.get("Set-Cookie")?.split(";")[0] ?? cookie;
    return response;
  };
}

const EXPECTED: Readonly<Record<Trouble, string>> = { offline: "network", slow: "timeout", busy: "http", html: "parse", shape: "invalid-data" };
for (const [trouble, kind] of Object.entries(EXPECTED)) {
  test.concurrent(`trouble: ${trouble} is ${kind}`, async () => {
    const api = createApi({ origin: server.url.origin, fetch: browser() });
    expect((await api.logIn("Ada")).ok).toBe(true);
    const tasks = await api.load({ signal, trouble: trouble as Trouble });
    expect(tasks.ok ? "it worked" : tasks.error.kind).toBe(kind);
  }, 15_000);
}
