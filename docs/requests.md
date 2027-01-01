# Requests

A client knows where an API is, what goes with every request, and what its errors look like.

```ts
import { createClient, idempotencyKey } from "@osofos/safefetch";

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

Many APIs describe their errors once for all of them. `"4xx"` and `"5xx"` stand for every status you don't list:

```ts
const Problem = object({ title: string });
const api = createClient({ baseUrl: "/api", errors: { 422: Invalid, "4xx": Problem, "5xx": Problem } });
```

Their `data` can be `undefined`: a proxy in between may answer with a page of its own, and then you still get the status.

## Every method

```ts
const one = await api.get("/users/:id", { params: { id: 1 }, schema: User });              // read
const there = await api.head("/users/:id", { params: { id: 1 } });                         // is it there? Only status and headers
const made = await api.post("/users", { json: { name: "Ada" }, schema: User });            // make
const whole = await api.put("/users/:id", { params: { id: 1 }, json: user, schema: User }); // put in place, whole
const part = await api.patch("/users/:id", { params: { id: 1 }, json: { name: "Grace" } }); // change a part
const gone = await api.delete("/users/:id", { params: { id: 1 }, as: "none" });            // take away
const found = await api.query("/users", { json: { where: { name: "Ada" } }, schema: array(User) }); // read, with a question too long for a URL
const can = await api.options("/users", { as: "none" });                                   // what can be done here?
const props = await api.request("/files", { method: "PROPFIND", as: "text" });             // any other registered method
```

`safeFetch()` does the same without a client. Each method has a shortcut that takes the same options: `safeFetch.put(url, { json: user })` is `safeFetch(url, { method: "PUT", json: user })`. The shortcuts are `get`, `head`, `post`, `put`, `patch`, `delete` and `query`; `options` and other methods take `method`, as in `safeFetch(url, { method: "OPTIONS" })`.

What can't work doesn't compile: a body with a `GET`, a `QUERY` without one, `json` next to `body`, a path without its `params`, a `schema` for the answer to a `HEAD`.

| To send | |
|---|---|
| JSON | `json: { name: "Ada" }` |
| A form or a file | `body: new FormData(form)`, `body: file` |
| Text, or any other `BodyInit` | `body: text` |

| To read | `data` is |
|---|---|
| JSON that you know | `schema: User`: a `User` |
| Any JSON | nothing to add: `unknown` |
| Something else | `as: "text"` or `as: "blob"` |
| Nothing | `as: "none"`: `undefined` |
| The `Response` itself | `as: "response"` |

A success also has its `status`, `code` and `headers`.

## How it came

`transport` is the version of HTTP an answer came with, on a success and on a failure of the kind `http`:

```ts
const user = await api.get("/users/:id", { params: { id: 1 } });
if (user.ok && user.transport?.protocol === "h3") console.log("over QUIC");
```

Its `protocol` is `"http/1.1"`, `"h2"` or `"h3"` (or one of the rare `"http/0.9"`, `"http/1.0"` and `"h2c"`), `over` is `"tcp"` or `"quic"`, and `encrypted` says whether the connection is. It is for measuring, not for deciding: `transport` is `undefined` whenever the browser doesn't say, and safeFetch never guesses. That is so

- outside a browser: Node, Bun and Deno don't tell
- for another origin that doesn't send `Timing-Allow-Origin`
- for an answer from a cache, yours or the browser's, if the browser says that it was one
- before the answer is complete: with `as: "response"` it is there once you have read the body, and a stream's messages don't have it
- often with `as: "none"`, which doesn't wait for the body
- when the same request was on its way twice, and the two came in different ways

`fetch()` can't choose the version, and tells nothing about the certificate.

## Retries and time limits

A request is sent again up to 2 times when there is no answer, or a 408, 429, 502, 503 or 504. It waits as long as `Retry-After` says, up to 30 seconds. `POST` and `PATCH` could do their work twice, so they need `retry` and an `idempotencyKey`. `timeout` is for each try, and `totalTimeout` for all of them.

## Safe by default

Parameters are encoded, and can't lead to another path. A client only sends requests to its `baseUrl` and the `origins` you list, and its own `headers` and `auth` only to its `baseUrl`. `http://` needs `insecure: true`, except on this machine or the page's own origin. safeFetch looks at names, not at where DNS leads, so on a server that fetches URLs from strangers it isn't enough protection on its own.

## Who sends it

`bearer()`, `basic()` and `custom()` put credentials on each request. When the server answers 401, `refresh` gets a new token and the request is sent again, once. However many requests need it, there is one refresh, and all of them wait for it.

```ts
import { bearer, createClient, safeFetch } from "@osofos/safefetch";
import { object, string } from "@osofos/safefetch/check";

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

## Ask once

`dedupe` and `cacheFor` are off until you turn them on, for a client or a request, and only for `GET` and `QUERY`:

```ts
const user = await api.get("/users/:id", { params: { id: 1 }, dedupe: true });    // the same request at the same time is sent once
const plans = await api.get("/plans", { cacheFor: "5m" });                       // answered from memory for 5 minutes, and sent once too

api.invalidate("/users/:id", { id: 1 });    // forget one user, and what is beneath
api.invalidate("/users");                   // forget them all
```

Requests are the same when everything is, headers included, so people never get each other's answers. Each caller has its own `timeout` and `signal`, checks the answer with its own schema, and gets data of its own. A client's `POST`, `PUT`, `PATCH` or `DELETE` forgets what is cached for its path. If a cookie says who someone is, call `api.invalidate()` when they log in or out: a page can't see that cookie. The cache is in memory, holds 500 answers, and doesn't look at the server's `Cache-Control`.
