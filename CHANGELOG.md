# Changes

All three packages have the same version. Until 1.0, a new minor version (0.2.0) can break something, and says here what to change.

## 0.1.0 (not released yet)

The first version:

- `safeFetch()` and `createClient()`: every way a request can fail is a typed value, and `match()` doesn't compile when one is left out
- `safefetch/check`: checks for answers, without a dependency
- Retries, time limits, `bearer()` with one refresh for all, shared requests and a cache
- `api.sse()` and `api.ndjson()`, and progress for downloads and uploads
- `safefetch/testing`: `mockFetch()`
- `safefetch-openapi`: endpoints from an OpenAPI 3.0 or 3.1 document
- `oxlint-plugin-safefetch`: finds results that nobody looks at
