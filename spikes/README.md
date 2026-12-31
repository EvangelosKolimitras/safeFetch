# Experiments

Small tests of the ideas that could have changed the design. Not part of the package, and removed once each one has a real version.

| File | What it proved |
|---|---|
| `match.ts` | `match()` rejects a missing, impossible or misspelled failure, and stays fast to type-check |
| `headers-check.ts` | Wrong, forbidden and injected headers are compile errors with a readable message |
| `plugin/`, `lint-project/` | An oxlint plugin finds results nobody handles (`bad.ts`) and leaves correct code alone (`good.ts`) |

In the `*.test.ts` files, the lines under `// bad` must fail to compile.
