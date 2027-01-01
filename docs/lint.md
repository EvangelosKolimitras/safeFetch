# Lint rules

The types make sure a `match()` covers every failure. They can't see a result that nobody looks at, so there are rules for [oxlint](https://oxc.rs/docs/guide/usage/linter):

```sh
npx @osofos/safefetch init
```

This adds the rules to `.oxlintrc.json`, says what to install, and checks that TypeScript is `strict`, which safeFetch's types need.

```ts
await api.post("/users", { json: person });        // ✗ nothing looks at the result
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

## What the rule can't see

Once a result is returned or passed on, it is up to who gets it. A function that only returns a request's result is followed to its callers, in the same file or imported directly. One that does more, or a method of an object from another file, is not. oxlint's support for plugins is still in alpha. The rules run in ESLint too.
