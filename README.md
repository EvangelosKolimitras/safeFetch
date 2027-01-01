# safeFetch

`fetch()` where every way a request can fail is a typed value you have to handle.

```ts
import { createClient } from "@osofos/safefetch";
import { array, number, object, string } from "@osofos/safefetch/check";

const User = object({ id: number, name: string });
const Invalid = object({ fields: array(string) });

const api = createClient({ baseUrl: "/api", errors: { 422: Invalid } });

const user = await api.post("/users", { json: { name: "Ada" }, schema: User });
if (!user.ok) {
  return user.match({
    422: (e) => `Check these fields: ${e.data.fields.join(", ")}`,
    "5xx": () => "Our server has a problem",
    network: (e) => (e.offline ? "You are offline" : "We can't reach the server"),
    _: (e) => e.message,
  });
}
return user.data.name;
```

- **Nothing is thrown.** The promise gives a result. It rejects only when your own code has a bug, such as a schema that throws.
- **Nothing is forgotten.** `match()` doesn't compile with a failure left out. `_` takes the rest, on purpose.
- **Nothing is claimed.** `data` has the type its schema proves, and is `unknown` without one.
- **Only what can happen is in the type.** There is no `aborted` without a `signal`, and no `invalid-data` without a schema.

It has no dependencies, and runs in browsers, Node 22 and later, and Bun.

```sh
npm install @osofos/safefetch
npx @osofos/safefetch init
```

The second line sets up the [lint rules](docs/lint.md) that find a result nobody looks at. It is optional.

## A recipe for each failure

| `kind` | When | Who can do something |
|---|---|---|
| [`network`](#network-no-answer) | No answer: no connection, a bad certificate, CORS, an ad blocker | The person, by trying again |
| [`timeout`](#timeout-it-took-too-long) | It took longer than you allowed | The person, by trying again |
| [`aborted`](#aborted-you-stopped-it) | Your `signal` was aborted | Nobody has to |
| [`auth`](#auth-nobody-is-logged-in) | There were no credentials to send, or no new ones | The person, by logging in |
| [`http`](#http-the-server-said-no) | The server answered with a status that isn't a success | Depends on the status |
| [`parse`](#parse-it-isnt-json) | The answer isn't JSON | Whoever runs the server or network |
| [`invalid-data`](#invalid-data-its-not-what-you-expected) | The answer is JSON, and not what the schema says | Whoever writes the app or the API |
| [`invalid-request`](#invalid-request-it-cant-be-sent) | It can't be sent as written | You: `reason` says what is wrong |

### `network`: no answer

Browsers report every one of these alike, so safeFetch can't tell a CORS error from a lost connection. `offline` is `true` only when the browser is sure that there is no connection.

```ts
async function load(): Promise<void> {
  const users = await api.get("/users", { schema: array(User) });
  if (users.ok) return showUsers(users.data);

  users.match({
    network: (e) => {
      showProblem(e.offline ? "You are offline. This page loads when you're back" : "We can't reach the server");
      if (e.offline) addEventListener("online", () => void load(), { once: true });
    },
    _: (e) => showProblem(messageFor(e)),
  });
}
```

By then a `GET` was sent three times: [retries](docs/requests.md#retries-and-time-limits) are on where they can't do harm.

### `timeout`: it took too long

One try may take 30 seconds. Say so when you know that something takes longer:

```ts
const report = await api.get("/report", { as: "blob", timeout: "2m", retry: false });
if (!report.ok) {
  return report.match({
    timeout: () => "The report takes too long. Try a shorter period",
    _: (e) => messageFor(e),
  });
}
```

With `totalTimeout: "1m"`, all tries together get a minute. `e.limit` says which of the two ran out.

### `aborted`: you stopped it

A search while someone types: each letter makes the last request pointless, so stop it. That isn't a problem to show.

```ts
let last = new AbortController();

async function search(name: string): Promise<void> {
  last.abort();
  last = new AbortController();
  const found = await api.get("/users", { search: { name }, signal: last.signal, schema: array(User) });
  if (found.ok) return showUsers(found.data);

  found.match({
    aborted: () => undefined,
    _: (e) => showProblem(messageFor(e)),
  });
}
```

### `auth`: nobody is logged in

`bearer()` gets a new token by itself when the server refuses the old one. `auth` is what is left when it can't. That is the same for every request, so do it in one place:

```ts
import { bearer, createClient, safeFetch } from "@osofos/safefetch";
import { object, string } from "@osofos/safefetch/check";

const Session = object({ token: string });
const auth = bearer({
  refresh: async () => {
    const session = await safeFetch("/auth/refresh", { method: "POST", schema: Session });
    return session.ok ? session.data.token : session;
  },
});

export const api = createClient({
  baseUrl: "/api",
  auth,
  onError: (error) => {
    if (error.kind === "auth") location.assign("/login");
  },
});
```

If `refresh` failed because the connection did, `e.cause` is that failure: look at it if you'd rather not send people to the login then.

### `http`: the server said no

Name the statuses that mean something here, and give a shape to those whose answer says more:

```ts
const made = await api.post("/users", { json: { name }, schema: User, errors: { 422: Invalid } });
if (!made.ok) {
  return made.match({
    409: () => "There is a user with this name already",
    422: (e) => showFieldErrors(e.data.fields),
    429: (e) => `That was a lot. Try again in ${Math.ceil((e.retryAfter ?? 60_000) / 1000)} seconds`,
    "5xx": () => "Our server has a problem. Try again in a while",
    _: (e) => messageFor(e),
  });
}
```

- The most specific one runs: `422`, then `"4xx"`, then `http`, then `_`.
- Every status in use has its type, the ones of Cloudflare, nginx and others too. `441` doesn't compile, since nobody sends it.
- `e.name` is `"Not Found"`, `e.body` the answer as text, and `e.headers` its headers. A 401 has `challenges`, a 405 `allow`, and a 413, 429 or 503 `retryAfter`, in milliseconds.

### `parse`: it isn't JSON

The status says that all is well, and the answer is a web page. Usually something in between wrote it: a hotel's Wi-Fi, a company's proxy, or your own server with its start page for a path it doesn't know.

```ts
const user = await api.get("/me", { schema: User });
if (!user.ok) {
  return user.match({
    parse: (e) => {
      report(`Expected JSON and got ${e.contentType}: ${e.text.slice(0, 200)}`);
      return "Something between you and our server answered. Do you have to log in to this network?";
    },
    _: (e) => messageFor(e),
  });
}
```

If the answer isn't meant to be JSON, say so: `as: "text"`, `as: "blob"`, or `as: "none"` when you don't need it.

### `invalid-data`: it's not what you expected

The API changed, or never was what you thought. You hear it here, by name, and not as `undefined is not an object` three screens later.

```ts
const user = await api.get("/me", { schema: User });
if (!user.ok) {
  return user.match({
    "invalid-data": (e) => {
      for (const issue of e.issues) report(`/me, ${issue.path.join(".")}: ${issue.message}`);
      return "This page needs an update. We've been told";
    },
    _: (e) => messageFor(e),
  });
}
```

A message says what was there, such as `expected a number, got "Ada"`, with up to 40 characters of a text. If that could be private, log only the `path`.

### `invalid-request`: it can't be sent

Nothing left your app. In your own code this is a bug, and most of them don't compile. It can happen when a part comes from someone else, such as an address that a person types:

```ts
// On a page, "hello" is a path of your own site: only take whole addresses
if (!URL.canParse(address)) return "This isn't a web address";

const picture = await safeFetch(address, { as: "blob" });
if (!picture.ok) {
  return picture.match({
    "invalid-request": (e) => {
      switch (e.reason) {
        case "invalid-url": return "This address isn't one of a web page";
        case "insecure-url": return "This address has to start with https://";
        case "credentials-in-url": return "Take the password out of this address";
        default: return e.message;
      }
    },
    _: (e) => messageFor(e),
  });
}
```

A client also refuses to go [anywhere else](docs/requests.md#safe-by-default) than its `baseUrl` and `origins`.

### All of them, in one place

`error` is a union that is told apart by `kind`, so a `switch` works as well. TypeScript complains when a kind is missing. The recipes above use this for what they don't name themselves:

```ts
import type { RequestError } from "@osofos/safefetch";

export function messageFor(error: RequestError): string {
  switch (error.kind) {
    case "network": return error.offline ? "You are offline" : "We can't reach the server. Try again in a moment";
    case "timeout": return "The server takes too long. Try again in a moment";
    case "aborted": return "Stopped";
    case "auth": return "Log in to go on";
    case "http": return error.class === "5xx" ? "Our server has a problem. Try again in a while" : "The server didn't accept this";
    case "parse":
    case "invalid-data": return "We got an answer that we don't understand";
    case "invalid-request": return "This can't be sent";
  }
}
```

`error.message` is for a log, not for people: `GET https://example.com/api/users/1: the server answered 404 Not Found`. What stands after the `?` in a URL is left out of it.

### Where something has to throw

Some libraries want a promise that rejects. Throw it yourself, where they ask, and nowhere else:

```ts
export async function loadUser(id: number): Promise<{ readonly name: string }> {
  const user = await api.get("/users/:id", { params: { id }, schema: User });
  if (!user.ok) throw new Error(user.error.message, { cause: user.error });
  return user.data;
}
```

## Guides

- [Requests](docs/requests.md): every method, retries and time limits, credentials, sharing and caching answers
- [Streams and progress](docs/streams.md): server-sent events, a JSON value per line, how far a download or upload is
- [Endpoints from an OpenAPI document](docs/openapi.md): typed functions for a whole API
- [Checks](docs/checks.md): say what an answer has to be
- [Testing](docs/testing.md): each failure in one line
- [Lint rules](docs/lint.md): find the results that nobody looks at
- [API reference](docs/api.md): every export

[`examples/tasks`](examples/tasks) is a small app that shows each failure while you use it.

## Working on it

`bun install`, then `bun run check` runs every gate. `bun run docs` writes the API reference from the source. `RUNS=5000 bun test packages/openapi` compares more random schemas with the code written for them. The tables in `packages/core/src/tables` come from IANA's registries: `bun run tables` writes them. [RELEASING.md](RELEASING.md) says how to publish.

MIT
