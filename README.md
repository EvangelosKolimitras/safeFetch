# safeFetch

`fetch()` where every way a request can fail is a typed value you have to handle.

> **Not published yet.** What works today: `safeFetch()`, `match()` and the built-in checks. A client, retries, a lint plugin, caching, streaming and an OpenAPI generator are planned.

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

## What can go wrong

| `kind` | When |
|---|---|
| `invalid-request` | It can't be sent as written: `reason` says why |
| `network` | No answer: no connection, a bad certificate, CORS, an ad blocker |
| `timeout` | It took longer than `timeout`, which is `"30s"` unless you set it |
| `aborted` | Your `signal` was aborted |
| `http` | The server answered with a status that isn't a success |
| `parse` | The answer isn't JSON |
| `invalid-data` | The answer is JSON, and not what the schema says |

Browsers report every `network` failure alike, so safeFetch can't tell a CORS error from a lost connection.

## Schemas

`safefetch/check` has what most answers need, without a dependency. A type predicate works too, and so does any [Standard Schema](https://standardschema.dev).

```ts
const isTags = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((tag) => typeof tag === "string");

const tags = await safeFetch("/api/tags", { schema: isTags });
```

A predicate you write can claim more than it checks. The built-in checks can't.

## Working on it

`bun install`, then `bun run check` runs every gate. The tables in `packages/core/src/tables` come from IANA's registries: `bun run tables` writes them.

MIT
