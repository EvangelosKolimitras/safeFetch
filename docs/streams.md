# Streams and progress

## Messages as they come

`api.sse()` reads server-sent events, and `api.ndjson()` reads one JSON value per line. Both are read with `for await`. Each item is a result, and a failure is always the last one:

```ts
const Price = object({ amount: number });
const Halt = object({ reason: string });

for await (const message of api.sse("/prices", { events: { price: Price, halt: Halt } })) {
  if (!message.ok) return message.match({ network: () => "Connection lost", _: (e) => e.message });
  if (message.event === "price") console.log(message.data.amount);
  else console.log(message.data.reason);
}
```

An answer that is written as you read it, asked for with a `POST`:

```ts
const answer = api.sse("/chat", { method: "POST", json: { question }, schema: object({ text: string }), until: "[DONE]" });
for await (const part of answer) {
  if (!part.ok) return part.error.message;
  console.log(part.data.text);
}
```

- Nothing is sent before you read, and each loop sends a request of its own. `break` closes the connection.
- A `GET` or `QUERY` of `api.sse()` connects again when the connection ends, also when the server ends it, and says the last `id` it got, as the browser's `EventSource` does. It gives up after 10 times in a row without a message, or as many as `retry` says. For a stream that has an end, use `until` or `reconnect: false`, or let the server answer 204.
- A `POST` is never sent again. With `until`, one that breaks off is a failure and not a short answer.
- `timeout` is for the start of the answer. Add `idleTimeout: "1m"` to notice a connection that is dead: nothing came for that long, not even a comment.
- Events you don't list in `events` are left out. Without `events` or `schema`, `data` is `unknown`; with `as: "text"` it is the text.

## How far it is

`onDownload` is called as an answer arrives:

```ts
const report = await api.get("/report", { as: "blob", timeout: false, onDownload: ({ loaded, total }) => console.log(loaded, total) });
```

`total` is `undefined` when the server doesn't say how much there is, or packs the answer. `fetch()` can't say how far an upload is, so those are in an entry of their own, for browsers only:

```ts
import { upload, withProgress } from "@osofos/safefetch/upload";

const sent = await upload("/api/photos", { body: file, onUpload: ({ loaded, total }) => console.log(loaded, total) });
const same = await api.post("/photos", { body: file, fetch: withProgress(({ loaded }) => console.log(loaded)) });
```

An upload may take as long as it moves, and times out when it stands still for 30 seconds. If you or the client set a `timeout`, that is for all of it.

A server may refuse a file before it has read all of it, for example with a 413. Safari can then report that the connection broke, so you get `network` and not `http`: say how big a file may be before you send it.
