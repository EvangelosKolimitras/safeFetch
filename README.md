# safeFetch

`fetch()` where every way a request can fail is a typed value you have to handle.

> **Not published yet.** What works today: `safeFetch()`, `createClient()`, `match()`, retries, the built-in checks, `mockFetch()`, the lint rules, token refresh, shared requests and caching. Streaming and an OpenAPI generator are planned.

```ts
import { safeFetch } from "safefetch";
import { array, number, object, string } from "safefetch/check";

const User = object({ id: number, name: string });
const Invalid = object({ fields: array(string) });

const user = await safeFetch("/api/users", {
  method: "POST",
  json: { name: "Ada" },
  schema: User,
  errors: { 422: Invalid },
});

if (!user.ok) {
  return user.match({
    422: (e) => `Check these fields: ${e.data.fields.join(", ")}`,
    "5xx": () => "Our server has a problem",
    network: (e) => (e.offline ? "You are offline" : "Can't reach the server"),
    _: (e) => e.message,
  });
}
return user.data.name;
```

- **Nothing is thrown.** The promise gives a result. It rejects only when your own schema has a bug.
- **Nothing is forgotten.** `match()` doesn't compile with a failure left out. `_` takes the rest, on purpose.
- **Nothing is claimed.** `data` has the type its schema proves, and is `unknown` without one.
- **Only what can happen is in the type.** There is no `aborted` without a `signal`, and no `invalid-data` without a schema.

## A client

```ts
import { createClient, idempotencyKey } from "safefetch";

const api = createClient({
  baseUrl: "https://api.example.com/v1",
  errors: { 422: Invalid },
  onError: (error) => console.error(error.message),
});

const user = await api.get("/users/:id", { params: { id: 1 }, schema: User });
const found = await api.get("/users", { search: { name: "Ada", tag: ["a", "b"] } });
const paid = await api.post("/payments", {
  json: { amount: 5 },
  retry: 3,
  idempotencyKey: idempotencyKey("order-17"),
});
```

There are `get`, `head`, `post`, `put`, `patch`, `delete`, `query` and `options`, and `request` for any other registered method.

**Retries.** A request is sent again up to 2 times when there is no answer, or a 408, 429, 502, 503 or 504. It waits as long as `Retry-After` says, up to 30 seconds. `POST` and `PATCH` could do their work twice, so they need `retry` and an `idempotencyKey`. `timeout` is for each try, and `totalTimeout` for all of them.

**Safe by default.** Parameters are encoded, and can't lead to another path. A client only sends requests to its `baseUrl` and the `origins` you list, and its own `headers` and `auth` only to its `baseUrl`. `http://` needs `insecure: true`, except on this machine or the page's own origin. safeFetch looks at names, not at where DNS leads, so on a server that fetches URLs from strangers it isn't enough protection on its own.

**Who sends it.** `bearer()`, `basic()` and `custom()` put credentials on each request. When the server answers 401, `refresh` gets a new token and the request is sent again, once. However many requests need it, there is one refresh, and all of them wait for it.

```ts
import { bearer, createClient, safeFetch } from "safefetch";
import { object, string } from "safefetch/check";

const auth = bearer({
  refresh: async () => {
    const fresh = await safeFetch("/auth/refresh", { method: "POST", schema: object({ token: string }) });
    return fresh.ok ? fresh.data.token : fresh;
  },
});
const api = createClient({ baseUrl: "/api", auth });
```

- This one keeps its token in memory: `auth.set(token)` after a login, `auth.clear()` after a logout. To keep it yourself, pass a function: `token: () => localStorage.getItem("token")`.
- When there is no token, or `refresh` fails, the request fails with the kind `auth`: the place to send people to your login.
- Use `safeFetch` in `refresh`, not the client itself. The client's requests wait for the refresh, so it would wait for itself.
- `auth: false` sends one request without credentials. `secret(value)` wraps a token so that it can't end up in a log.

**Ask once.** Both are off until you turn them on, for a client or a request, and only for `GET` and `QUERY`:

```ts
const user = await api.get("/users/:id", { params: { id: 1 }, dedupe: true });    // the same request at the same time is sent once
const plans = await api.get("/plans", { cacheFor: "5m" });                       // answered from memory for 5 minutes, and sent once too

api.invalidate("/users/:id", { id: 1 });    // forget one user, and what is beneath
api.invalidate("/users");                   // forget them all
```

Requests are the same when everything is, headers included, so people never get each other's answers. Each caller has its own `timeout` and `signal`, checks the answer with its own schema, and gets data of its own. A client's `POST`, `PUT`, `PATCH` or `DELETE` forgets what is cached for its path. If a cookie says who someone is, call `api.invalidate()` when they log in or out: a page can't see that cookie. The cache is in memory, holds 500 answers, and doesn't look at the server's `Cache-Control`.

## What can go wrong

| `kind` | When |
|---|---|
| `invalid-request` | It can't be sent as written: `reason` says why |
| `network` | No answer: no connection, a bad certificate, CORS, an ad blocker |
| `timeout` | It took longer than `timeout`, which is `"30s"` unless you set it, or than `totalTimeout` |
| `aborted` | Your `signal` was aborted |
| `auth` | There were no credentials to send, or `refresh` gave no new ones |
| `http` | The server answered with a status that isn't a success |
| `parse` | The answer isn't JSON |
| `invalid-data` | The answer is JSON, and not what the schema says |

Browsers report every `network` failure alike, so safeFetch can't tell a CORS error from a lost connection.

## Lint rules

The types make sure a `match()` covers every failure. They can't see a result that nobody looks at, so there are rules for [oxlint](https://oxc.rs/docs/guide/usage/linter):

```sh
npx safefetch init
```

This adds the rules to `.oxlintrc.json`, says what to install, and checks that TypeScript is `strict`, which safeFetch's types need.

```ts
await api.post("/users", { json: user });          // ✗ nothing looks at the result
const user = await api.get("/me");                 // ✗ `user` can be a failure, and nothing handles it
if (user.ok) show(user.data);
await Promise.all(ids.map((id) => remove(id)));    // ✗ here too, when remove() returns a request's result
await fetch("/me");                                // ✗ hides how a request can fail
```

- `safefetch/must-handle` wants each result's `error` read, its `match()` called, or the result returned or passed on. To ignore a failure, say so: `result.match({ _: () => undefined })`.
- `safefetch/no-raw-fetch` finds `fetch()` and `XMLHttpRequest`.
- Two of oxlint's own rules are turned on with them: `no-floating-promises`, and `switch-exhaustiveness-check` for a `switch` over `error.kind`. They need type information, so the preset turns on `typeAware`, also for other rules you use.

A client is recognized when it is made in the same file, imported by a relative path or one of `paths` in `tsconfig.json`, or has the type `Client`. For one from anywhere else, such as another package or a hook, name the module:

```json
{ "rules": { "safefetch/must-handle": ["error", { "clients": ["@acme/api", "src/hooks/use-api.ts"] }] } }
```

**What the rule can't see.** Once a result is returned or passed on, it is up to who gets it. A function that only returns a request's result is followed to its callers, in the same file or imported directly. One that does more, or a method of an object from another file, is not. oxlint's support for plugins is still in alpha. The rules run in ESLint too.

## Schemas

`safefetch/check` has what most answers need, without a dependency. A type predicate works too, and so does any [Standard Schema](https://standardschema.dev).

```ts
const isTags = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((tag) => typeof tag === "string");

const tags = await safeFetch("/api/tags", { schema: isTags });
```

A predicate you write can claim more than it checks. The built-in checks can't.

## Testing

```ts
import { mockFetch } from "safefetch/testing";

const mock = mockFetch();
const api = createClient({ baseUrl: "/api", fetch: mock });

mock.on("GET /users/:id").reply(200, { id: 1, name: "Ada" });
mock.on("POST /users").reply(422, { fields: ["name"] });
mock.on("GET /reports").fail("timeout");
```

A failed try doesn't wait here, and a request nobody set up fails the test.

## Working on it

`bun install`, then `bun run check` runs every gate. The tables in `packages/core/src/tables` come from IANA's registries: `bun run tables` writes them.

MIT
