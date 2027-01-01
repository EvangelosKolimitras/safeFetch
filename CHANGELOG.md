# Changes

All three packages have the same version. Until 1.0, a new minor version (0.2.0) can break something, and says here what to change.

## Unreleased

- New: `safeFetch.get`, `head`, `post`, `put`, `patch`, `delete` and `query` send a request with that method, and take the options the client's methods take. `safeFetch.post(url, { json })` is `safeFetch(url, { method: "POST", json })`.

Nothing to change.

## 0.2.0

- New: `transport`, on a success and on an `http` failure, is the version of HTTP an answer came with (`"h3"`, `"h2"`, `"http/1.1"`), where the browser says it. See [how it came](docs/requests.md#how-it-came).
- Fixed: `timeout`, `totalTimeout` and `signal` now end a request even if the browser doesn't. Safari's engine sometimes left one waiting forever when its connection broke off over HTTP/2.
- Checked on real pages in Chromium, Firefox and WebKit, and in Safari on a Mac.

To change: a test that builds an `HttpFailure` by hand needs `transport: undefined` in it. With `mockFetch()` there is nothing to do.

## 0.1.1

- The library from JSR gave a type error inside its own types when `skipLibCheck` is off. The one from npm never did, and nothing else changed.

## 0.1.0

The first version:

- `safeFetch()` and `createClient()`: every way a request can fail is a typed value, and `match()` doesn't compile when one is left out
- `@osofos/safefetch/check`: checks for answers, without a dependency
- Retries, time limits, `bearer()` with one refresh for all, shared requests and a cache
- `api.sse()` and `api.ndjson()`, and progress for downloads and uploads
- `@osofos/safefetch/testing`: `mockFetch()`
- `@osofos/safefetch-openapi`: endpoints from an OpenAPI 3.0 or 3.1 document
- `@osofos/oxlint-plugin-safefetch`: finds results that nobody looks at
