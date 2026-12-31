# Tasks

A small task list in plain TypeScript, with a server that fails in every way you ask it to. Each failure is handled where it happens, and the page shows what a person sees next to what the log says.

From the repo's root:

```sh
bun install
bun examples/tasks/server.ts
```

Then open <http://localhost:3000>, log in with any name, and cause some trouble.

| File | What to look at |
|---|---|
| [`src/api.ts`](src/api.ts) | The client: what each request takes and answers, tokens that renew themselves, a `POST` that is safe to send twice |
| [`src/main.ts`](src/main.ts) | `match()` where something can be done about a failure, and `onError` for what is the same everywhere |
| [`src/messages.ts`](src/messages.ts) | One `switch` for all the rest. Take a `case` out: it doesn't compile |
| [`test/app.test.ts`](test/app.test.ts) | Each failure in a test, with `mockFetch()` and with the server |
| [`server.ts`](server.ts) | How each kind of trouble is made |

Open the page in two windows to see changes arrive through `api.sse()`. A token lasts 20 seconds here: leave the page for a while and go on, and it is renewed without a word.
