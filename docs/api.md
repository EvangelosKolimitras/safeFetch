# API reference

<!-- Written by `bun run docs` from the JSDoc in packages/core/src. Don't edit it: your changes would be lost. -->

Every export, by where it is imported from. To learn how to use them, start with the [README](../README.md).

| Import | What for |
|---|---|
| [`@osofos/safefetch`](#osofossafefetch) | [`safeFetch`](#safefetch) [`createClient`](#createclient) [`basic`](#basic) [`bearer`](#bearer) [`custom`](#custom) [`secret`](#secret) [`idempotencyKey`](#idempotencykey) [`isClientError`](#isclienterror) [`isFailureStatus`](#isfailurestatus) [`isHttpStatus`](#ishttpstatus) [`isRedirect`](#isredirect) [`isServerError`](#isservererror) [`isSuccess`](#issuccess) [`statusName`](#statusname) |
| [`@osofos/safefetch/check`](#osofossafefetchcheck) | [`string`](#string) [`number`](#number) [`boolean`](#boolean) [`unknown`](#unknown) [`never`](#never) [`literal`](#literal) [`array`](#array) [`object`](#object) [`record`](#record) [`optional`](#optional) [`nullable`](#nullable) [`union`](#union) [`lazy`](#lazy) [`is`](#is) [`brand`](#brand) |
| [`@osofos/safefetch/endpoint`](#osofossafefetchendpoint) | [`inputOf`](#inputof) [`endpoint`](#endpoint) |
| [`@osofos/safefetch/upload`](#osofossafefetchupload) | [`upload`](#upload) [`withProgress`](#withprogress) |
| [`@osofos/safefetch/testing`](#osofossafefetchtesting) | [`mockFetch`](#mockfetch) |

## @osofos/safefetch

`fetch()` where every way a request can fail is a typed value you have to
handle.

### `safeFetch`

`fetch()` where every way to fail is a value: the promise gives a result to
check, and never rejects because of the request. Only a bug in your own
schema makes it reject.

Each method has a shortcut: `safeFetch.get`, `safeFetch.head`, `safeFetch.post`,
`safeFetch.put`, `safeFetch.patch`, `safeFetch.delete` and `safeFetch.query`.

- `url`: Where to send the request
- `options`: What to send, how to read the answer, and what the server says when it fails

```ts
import { safeFetch } from "@osofos/safefetch";
import { number, object, string } from "@osofos/safefetch/check";

const User = object({ id: number, name: string });

const user = await safeFetch("/api/users/:id", { params: { id: 1 }, schema: User });
if (user.ok) console.log(user.data.name);
else console.error(user.match({ 404: () => "No such user", _: (e) => e.message }));

const made = await safeFetch.post("/api/users", { json: { name: "Ada" }, schema: User });
if (!made.ok) console.error(made.error.message);
```

### `createClient()`

A client for one API: where it is, what goes with every request, and what
its errors look like. Every request has the client's options, unless it
says something else.

```ts
import { createClient } from "@osofos/safefetch";
import { array, number, object, string } from "@osofos/safefetch/check";

const api = createClient({
  baseUrl: "https://api.example.com/v1",
  errors: { 422: object({ fields: array(string) }) },
  onError: (error) => console.error(error.message),
});

const User = object({ id: number, name: string });
const user = await api.get("/users/:id", { params: { id: 1 }, schema: User });
```

### `basic()`

A user name and password with every request, as `Authorization: Basic`.

```ts
const auth = basic({ username: "ada", password: secret(password) });
const api = createClient({ baseUrl: "https://api.example.com", auth });
```

### `bearer()`

A token with every request, as `Authorization: Bearer`. With `refresh`, a
401 gets a new one and sends the request again, once. However many requests
need it, there is one refresh at a time, and all of them wait for it.

`refresh` must not wait for a request of the same client: that one would
wait for the refresh. Use `safeFetch`, or say `auth: false`.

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
auth.clear(); // on logout
```

### `custom()`

Credentials of any other kind: an API key, a signature, or a session in a
cookie that has to be renewed.

When a server redirects to another one, `fetch()` takes `Authorization`
out and leaves other headers in. If that could happen, set
`redirect: "error"`.

```ts
const auth = custom({ headers: () => ({ "X-Api-Key": key }) });
```

### `secret()`

Wrap a token or password, so it can't end up in a log by accident.

```ts
const key = secret(process.env["API_KEY"] ?? "");
console.log(`${key}`); // [redacted]
const api = createClient({ baseUrl: "https://api.example.com", auth: bearer({ token: key }) });
```

### `idempotencyKey()`

A key to send a `POST` or `PATCH` again with. Make it once for each thing
a person does, such as one click on "Pay", not once for each request.
Without a value it is random.

```ts
const key = idempotencyKey(`order-${order.id}`);
await api.post("/payments", { json: payment, retry: 3, idempotencyKey: key });
```

### `isClientError()`

Whether a number is a known 4xx code.

```ts
isClientError(404); // true
```

### `isFailureStatus()`

Whether a number is a known code an answer can fail with.

```ts
isFailureStatus(422); // true
```

### `isHttpStatus()`

Whether a number is a status code somebody uses.

```ts
isHttpStatus(404); // true
isHttpStatus(441); // false: nobody uses it
```

### `isRedirect()`

Whether a number is a known 3xx code.

```ts
isRedirect(304); // true
```

### `isServerError()`

Whether a number is a known 5xx code.

```ts
isServerError(503); // true
```

### `isSuccess()`

Whether a number is a known 2xx code.

```ts
isSuccess(201); // true
```

### `statusName()`

The name of a status code.

```ts
statusName(404); // "Not Found"
```

### `Auth`

How requests say who sends them, from [`bearer`](#bearer), [`basic`](#basic) or [`custom`](#custom).

### `AuthHeaders`

Headers with credentials in them.

```ts nocheck
type AuthHeaders = { readonly [Name in RequestHeader]?: string | Secret } | Readonly<Record<string, string | Secret>>;
```

### `AuthReason`

Why there were no credentials to send.

| | |
|---|---|
| `"no-credentials"` | There is no token: nobody is logged in. |
| `"credentials-failed"` | Your own function for the token or the headers threw. |
| `"refresh-failed"` | `refresh()` threw, or gave a failure. |

### `AuthRequest`

What credentials may depend on: a signature is made of these.

| Name | Type | |
|---|---|---|
| `method` | `HttpMethod` |  |
| `url` | `string` | The whole URL, query and all. |
| `body` | `string \| undefined` | The body, if it is text. |

### `Secret`

Something nobody should read in a log: as text or JSON it is `[redacted]`.

```ts
const key = secret("abc");
key.reveal(); // "abc"
JSON.stringify({ key }); // {"key":"[redacted]"}
```

| | |
|---|---|
| `reveal()` | The value itself. |

### `TokenAuth`

A [`bearer`](#bearer) that keeps its token itself.

Has all of [`Auth`](#auth), and:

| | |
|---|---|
| `set()` | Use this token from now on, such as after a login. |
| `clear()` | Forget the token, such as after a logout. |

### `TokenOptions`

What [`bearer`](#bearer) takes when it keeps the token itself.

| Name | Type | |
|---|---|---|
| `token` | `MaybeToken` | The token to start with. Leave it out if `refresh` or `set()` brings the first one. |
| `refresh` | `Refresh` | Gets a new token when the server answers 401, or there is none yet. Return the failure if it can't. |

### `TokenSourceOptions`

What [`bearer`](#bearer) takes when you keep the token.

| Name | Type | |
|---|---|---|
| `token` | `() => MaybePromise<MaybeToken>` | Asked before each request. Nothing means that nobody is logged in. |
| `refresh` | `Refresh` | Gets a new token when the server answers 401, or there is none yet, and stores it where `token` looks. Return the failure if it can't. |

### `CheckedClient`

The client's options as given, with a message in place of each one that is wrong.

### `Client`

Requests to one API, from [`createClient`](#createclient).

| Name | Type | |
|---|---|---|
| `get` | `Send<D, "GET">` | Read something. |
| `head` | `Send<D, "HEAD">` | Ask whether something is there, and for its headers. |
| `post` | `Send<D, "POST">` | Make something, or have something done. |
| `put` | `Send<D, "PUT">` | Put something in place, whole. |
| `patch` | `Send<D, "PATCH">` | Change a part of something. |
| `delete` | `Send<D, "DELETE">` | Take something away. |
| `query` | `Send<D, "QUERY">` | Read something with a question too long for a URL, sent as the body ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008)). |
| `options` | `Send<D, "OPTIONS">` | Ask what can be done here. |
| `request()` |  | Any other registered method, such as WebDAV's `PROPFIND`. |
| `sse` | `OpenStream<D, "sse", GivenSse>` | Read messages as the server sends them (server-sent events). Each is a result, and a failure is always the last. A `GET` or `QUERY` connects again when the connection ends, and says what it had last; `break` ends it, and so does a server that answers 204. Nothing is sent before you read, and each loop opens a stream of its own. |
| `ndjson` | `OpenStream<D, "ndjson", GivenNdjson>` | Read an answer that is one JSON value on each line, as the lines come. Each is a result, and a failure is always the last. Nothing is sent before you read, and each loop sends a request of its own. |
| `invalidate()` |  | Forget the cached answers at a path and beneath it, or all of them. A parameter without a value stands for any. What a `POST`, `PUT`, `PATCH` or `DELETE` of this client is sent to is forgotten without asking. |

```ts
for await (const message of api.sse("/prices", { events: { price: Price, halt: Halt } })) {
  if (!message.ok) return message.match({ network: () => showOffline(), _: (e) => report(e.message) });
  if (message.event === "price") show(message.data.amount);
  else showHalted(message.data.reason);
}
```

```ts
for await (const row of api.ndjson("/export", { schema: Row })) {
  if (!row.ok) return row.match({ 404: () => "Nothing to export", _: (e) => e.message });
  add(row.data);
}
```

```ts
api.invalidate("/users");                  // the list, each user, and what is beneath them
api.invalidate("/users/:id", { id: 1 });   // one user
api.invalidate();                          // everything, such as after a logout
```

### `ClientOptions`

What [`createClient`](#createclient) takes.

Has all of `ClientDefaults`, and:

| Name | Type | |
|---|---|---|
| `errors` | `ErrorSchemas` | What the API says with a status, for every request. One a request declares itself wins. |

### `GivenClient`

What [`createClient`](#createclient) infers its options as.

```ts nocheck
type GivenClient = ClientDefaults & { readonly errors?: unknown };
```

### `Merged`

A request's options with the client's: the request's win, and `errors` are put together.

### `OpenStream`

Opens a stream: the path, and options where they are needed.

### `Send`

A request with a method of its own: the path, and options where they are needed.

### `IdempotencyKey`

A name for one piece of work, so a server that gets it twice does it once.

```ts nocheck
type IdempotencyKey = string & { readonly [KEY]: true };
```

### `AttemptInfo`

One try of a request.

| Name | Type | |
|---|---|---|
| `request` | `SentRequest` | What is sent, safe to log. |
| `attempt` | `number` | 1 for the first try. |

### `Carried`

What a [`Carrier`](#carrier) sends.

| Name | Type | |
|---|---|---|
| `url` | `URL` |  |
| `method` | `HttpMethod` |  |
| `headers` | `Headers` |  |
| `body` | `BodyInit \| undefined` |  |
| `signal` | `AbortSignal` | Aborts when the time runs out, or your own `signal` does. |
| `options` | `object` | The options that only `fetch()` knows. |
| `moved` | `() => void` | Some of it is on its way: the time starts again. |
| `bug` | `(error: unknown) => void` | Something of yours threw: the request then rejects with it. |

### `Carrier`

Sends a body and says how far it is, which `fetch()` can't: `withProgress()` from `@osofos/safefetch/upload` makes one.

### `Fetcher`

What sends the requests: `fetch()`, one like it, a [`Mock`](#mock) or a [`Carrier`](#carrier).

```ts nocheck
type Fetcher = ((request: Request) => Promise<Response>) | Mock | Carrier;
```

### `Hooks`

Called as requests go on, for logs and measurements. They only watch: what
they return is ignored, and one that throws is a bug that makes the request
reject.

| Name | Type | |
|---|---|---|
| `onRequest` | `((info: AttemptInfo) => void) \| undefined` | Before each try. |
| `onResponse` |  | When an answer's status and headers are there, whatever they say. |
| `onRetry` |  | Before waiting to try again. |
| `onError` | `((error: RequestError) => void) \| undefined` | For every failure a request ends with, handled or not. |

### `Mock`

What answers in place of `fetch()` in a test: `mockFetch()` from `@osofos/safefetch/testing` makes one.

| Name | Type | |
|---|---|---|
| `origin` | `string` | Where relative URLs belong when there is no page. |

### `MockControl`

What a mock may do besides answering.

| Name | Type | |
|---|---|---|
| `basePath` | `string` | The path of the client's `baseUrl`. |
| `expire` | `() => void` | End the request as if its time had run out. |
| `bug` | `(error: Error) => void` | Say what is wrong with the test: the request then rejects with it. |

### `Progress`

How far a body is, in bytes.

| Name | Type | |
|---|---|---|
| `loaded` | `number` |  |
| `total` | `number \| undefined` | How many there will be; `undefined` when nobody says. |

### `CheckedStream`

A stream's options as given, with a message in place of each one that is wrong.

### `EventSchemas`

What each event's data has to be, by the event's name. One without a name is a `message`.

```ts nocheck
type EventSchemas = Readonly<Record<string, Schema<unknown>>>;
```

### `GivenNdjson`

What `api.ndjson()` infers its options as.

```ts nocheck
type GivenNdjson = StreamOptions & { readonly schema?: unknown; readonly errors?: unknown };
```

### `GivenSse`

What `api.sse()` infers its options as.

```ts nocheck
type GivenSse = StreamOptions & SseOnly & { readonly schema?: unknown; readonly errors?: unknown; readonly events?: unknown };
```

### `NdjsonOptions`

What `api.ndjson()` takes.

All of [`StreamOptions`](#streamoptions) and [`AnswerOptions`](#answeroptions).

### `SseMessage`

A message of a stream of server-sent events.

Has all of [`Success`](#success), and:

| Name | Type | |
|---|---|---|
| `event` | `Event` | What kind of message it is: `"message"` when the server doesn't say. |
| `id` | `string` | The last id the server gave, empty when it gave none. A stream that connects again says it, to go on from there. |

### `SseOptions`

What `api.sse()` takes.

Has all of [`StreamOptions`](#streamoptions) and `SseOnly` and [`AnswerOptions`](#answeroptions), and:

| Name | Type | |
|---|---|---|
| `events` | `EventSchemas` | The events you want, and what their data has to be. Others are left out. |

### `StreamOf`

Each item of a stream with these options.

### `StreamOptions`

What every stream takes.

Has all of [`SendOptions`](#sendoptions) without `method`, `as`, `timeout`, `dedupe`, `cacheFor`, `onDownload`, `fetch`, and:

| Name | Type | |
|---|---|---|
| `method` | `Exclude<HttpMethod, "HEAD">` | `"GET"` when left out. |
| `timeout` | `Duration \| false` | The longest the answer may take to start: `"30s"` when left out, `false` for no limit. |
| `idleTimeout` | `Duration \| false` | The longest nothing may come, not even a comment. No limit when left out: many streams are quiet for long. |
| `fetch` | `Exclude<Fetcher, Carrier>` | What sends the request: `fetch()` when left out. |

### `ParamNames`

The names of a path's parameters: `"id"` for `"/users/:id"`.

### `ParamsOf`

`params`, needed exactly when the path has some.

### `ServerHeader`

What a browser drops and a server may send.

```ts nocheck
type ServerHeader = Exclude<ForbiddenHeader, FramingHeader | "Set-Cookie">;
```

### `ParamValue`

What a parameter of a path can be.

```ts nocheck
type ParamValue = string | number;
```

### `SearchValue`

What a key of `search` can be: a list repeats the key, and `undefined` leaves it out.

```ts nocheck
type SearchValue = string | number | boolean | undefined | readonly (string | number | boolean)[];
```

### `AnswerOptions`

The options that say what an answer is.

| Name | Type | |
|---|---|---|
| `schema` | `S` | What the answer has to be. Its type is the type of `data`; without one, `data` is `unknown`. |
| `errors` | `E` | What the server says with a status, or with any `"4xx"` or `"5xx"`: that failure then has it as `data`, checked. |

### `Checked`

The options as given, with a message in place of each one that is wrong or
doesn't go with the others. `Full` has a client's own options in it too.

`schema` and the shapes in `errors` stay `unknown` here, and what is wrong
with them is said at `as` or `method`: a type that depends on `O` would keep
TypeScript from inferring `(value) => typeof value === "string"`.

### `CheckedUrl`

The URL as given, or what is wrong with it.

### `DataOf`

The type of `data`. A request that may be a HEAD may have none.

### `ErrorSchemas`

What the server says with a status, by status. `"4xx"` and `"5xx"` are for
those you don't list: their `data` is `undefined` when the answer is
something else, such as a proxy's own error page.

```ts nocheck
type ErrorSchemas = { readonly [S in FailureStatus | ErrorClass]?: Schema<unknown> };
```

### `ErrorsOf`

The statuses whose answer has a declared shape, and that shape's type.

### `GivenOptions`

What `safeFetch` infers the options as. The two that say what an answer is
are only named here: with their types, TypeScript would take
`(value) => typeof value === "string"` for a function of `any`; without
their names, it would take `{ schema }` for no options at all.

```ts nocheck
type GivenOptions = SendOptions & { readonly schema?: unknown; readonly errors?: unknown };
```

### `KindsOf`

What can happen to the request. An option that is only maybe there counts as there.

### `ReadAs`

How to read an answer that isn't JSON.

```ts nocheck
type ReadAs = "text" | "blob" | "response" | "none";
```

### `RequestOptions`

What `safeFetch` takes. [`Checked`](#checked) holds the rules between them.

All of [`SendOptions`](#sendoptions) and [`AnswerOptions`](#answeroptions).

### `ResultOf`

What a request with these options gives.

```ts nocheck
type ResultOf<O> = Result<DataOf<O>, ErrorsOf<O>, KindsOf<O>>;
```

### `SendOptions`

Every option but the two that say what an answer is.

Has all of `cache`, `credentials`, `integrity`, `keepalive`, `priority`, `referrer`, `referrerPolicy` of `RequestInit`, and:

| Name | Type | |
|---|---|---|
| `method` | `HttpMethod` | `"GET"` when left out. |
| `json` | `unknown` | Sent as JSON. |
| `body` | `BodyInit` | Sent as it is: text, a form, a file, a stream. |
| `as` | `ReadAs` | Read the answer as something other than JSON; `"none"` when you don't need it. |
| `params` | `Readonly<Record<string, ParamValue>>` | What each `:name` in the path is. It is encoded, so it can't become another path. |
| `search` | `Readonly<Record<string, SearchValue>>` | What comes after the `?`. A list repeats its key, and `undefined` leaves one out. |
| `headers` |  | A name HTTP doesn't know, one only servers send and one browsers drop don't compile. Your own start with `X-`, or are in the client's `customHeaders`. |
| `signal` | `AbortSignal \| null \| undefined` | Aborts the request. For a time limit use `timeout`. |
| `timeout` | `Duration \| false` | The longest one try may take, body and all: `"30s"` when left out, `false` for no limit. |
| `totalTimeout` | `Duration \| false` | The longest all tries and the time between them may take. No limit when left out. |
| `retry` | `number \| false` | How many times to send the request again when no answer comes, or a 408, 429, 502, 503 or 504. 2 when left out, and never for a method that could do its work twice: `POST` and `PATCH` need an `idempotencyKey` for it. |
| `idempotencyKey` | `IdempotencyKey` | Sent as `Idempotency-Key`, so a server that gets the request twice does it once. From `idempotencyKey()`. |
| `auth` | `Auth \| false` | Who sends the request: from `bearer()`, `basic()` or `custom()`. A client's goes only to its `baseUrl`; `false` sends a request without it. |
| `onDownload` | `(progress: Progress) => void` | Called as the answer arrives, once with nothing and then with each part of it. Only for an answer that is a success. One that is asked for with this is never shared or cached. For uploads there is `@osofos/safefetch/upload`. |
| `dedupe` | `boolean` | Send a `GET` or `QUERY` once when several are the same at the same time, headers and all. For a client and its requests. |
| `cacheFor` | `Duration \| false` | Answer a `GET` or `QUERY` from memory when the same one, headers and all, was answered no longer ago than this. It shares requests too, as `dedupe` does. For a client and its requests. |
| `insecure` | `boolean` | Let `http://` go to other machines, where anyone on the way can read and change it. |
| `runtime` | `"browser" \| "server"` | `"server"` lets you send what browsers drop, such as `Cookie`. |
| `fetch` | `Fetcher` | What sends the request: `fetch()` when left out. For a framework's own, or a test's `mockFetch()`. |
| `mode` | `"cors" \| "same-origin"` | `"same-origin"` makes a request to another origin fail. `"no-cors"` isn't here: nobody could read its answer. |
| `redirect` | `"follow" \| "error"` | `"error"` makes the request fail when the server sends it elsewhere. |

### `UnreadResponse`

A `Response` nobody has read yet. Its `json()` is `unknown`, not `any`.

Has all of `Response`, and:

| | |
|---|---|
| `json()` | The body as JSON. Nothing has checked it. |
| `clone()` | Another one, to read it twice. |

### `ErrorData`

What a server says with a status, by status: `{ 422: InvalidFields }`.

```ts nocheck
type ErrorData = { readonly [S in FailureStatus | "4xx" | "5xx"]?: unknown };
```

### `Failure`

The request failed. One that can fail in fewer ways, or whose errors have declared shapes, is still a `Failure`: a function that takes any takes it.

| Name | Type | |
|---|---|---|
| `ok` | `false` |  |
| `error` | `RequestError<Errors, Kinds>` | Why, told apart by `kind`. |
| `match()` |  | Handle every failure, and get what the handler returns. A handler is for a status (`404`), a class (`"5xx"`), a kind (`network`, `http`), or `_` for all the rest. The most specific one runs. Leaving a failure out doesn't compile, and neither does a handler nothing can reach. |

```ts
const user = await safeFetch("/api/users/1", { schema: User });
if (!user.ok) {
  return user.match({
    404: () => "No such user",
    network: (e) => (e.offline ? "You are offline" : "Can't reach the server"),
    _: (e) => e.message,
  });
}
```

### `FailureKind`

Every way a request can fail.

```ts nocheck
type FailureKind = keyof ByKind | "http";
```

### `Handlers`

The handlers of [`Failure.match`](#failure).

### `RequestError`

Why a request failed, told apart by `kind`, then by `status` or `class`.
`Errors` holds what the server says with a status, and `Kinds` what can
happen to the request.

```ts nocheck
type RequestError<Errors = {}, Kinds extends FailureKind = FailureKind> = Failures<Errors>[Kinds];
```

### `Result`

What a request gives: a [`Success`](#success) or a [`Failure`](#failure), told apart by `ok`.

```ts nocheck
type Result<Data, Errors = {}, Kinds extends FailureKind = FailureKind> = Success<Data> | Failure<Errors, Kinds>;
```

### `Success`

The request worked.

| Name | Type | |
|---|---|---|
| `ok` | `true` |  |
| `data` | `Data` |  |
| `status` | `SuccessStatus \| "other"` | The status, or `"other"` for a 2xx nobody is known to use. |
| `code` | `number` | The status as a plain number. |
| `headers` | `ReadonlyHeaders` | The answer's headers. Another origin has to expose most of them. |
| `transport` | `Transport \| undefined` | The version of HTTP it came with, such as `"h3"`. Only browsers say it, and of another origin only if it sends `Timing-Allow-Origin`; otherwise, and for an answer from a cache, it is `undefined`. With `as: "response"` it is there once you have read the body, and a stream's messages don't have it. |

### `AbortedFailure`

Your `signal` was aborted.

Has all of [`FailureInfo`](#failureinfo), and:

| Name | Type | |
|---|---|---|
| `kind` | `"aborted"` |  |
| `reason` | `unknown` | What `abort(reason)` was called with; a `DOMException` when it was nothing. |

### `AllowInfo`

A 405, which says what is allowed.

| Name | Type | |
|---|---|---|
| `allow` | `readonly (HttpMethod \| (string & {}))[] \| undefined` | From `Allow`. |

### `AuthFailure`

There were no credentials to send, or no new ones after the server refused the old: ask for a login.

Has all of [`FailureInfo`](#failureinfo), and:

| Name | Type | |
|---|---|---|
| `kind` | `"auth"` |  |
| `reason` | `AuthReason` | What went wrong with the credentials. |
| `cause` | `unknown` | What was thrown, or the failure `refresh()` gave. |

### `ChallengeInfo`

A 401, which says how to authenticate.

| Name | Type | |
|---|---|---|
| `challenges` | `readonly Challenge[] \| undefined` | From `WWW-Authenticate`: every way the server accepts. |

### `FailureInfo`

What every failure has.

| Name | Type | |
|---|---|---|
| `message` | `string` | What happened, for a log. Not for the people who use your app: write those yourself. |
| `request` | `SentRequest` | What was sent, safe to log. |
| `attempts` | `number` | How many times the request was sent; 0 when it couldn't be, or a cached answer was used. |

### `HttpFailure`

The server answered with a status that isn't a success.

Has all of `HttpInfo`, and:

| Name | Type | |
|---|---|---|
| `status` | `S` |  |
| `code` | `S` | The status as a plain number. |
| `class` | `StatusClass<S>` |  |
| `name` | `StatusName<S>` |  |

### `InvalidData`

The answer is JSON, and not what the schema says it is.

Has all of [`FailureInfo`](#failureinfo), and:

| Name | Type | |
|---|---|---|
| `kind` | `"invalid-data"` |  |
| `code` | `number` | The answer's status code. |
| `issues` | `readonly Issue[]` | What is wrong with it. |
| `value` | `unknown` | The JSON as it came. |

### `InvalidReason`

Why a request can't be sent as written.

| | |
|---|---|
| `"invalid-url"` | The URL isn't one, or not one `fetch()` can open. |
| `"credentials-in-url"` | A user name or password in the URL, which ends up in logs. |
| `"insecure-url"` | `http://` to somewhere other than this machine or the page's own origin, without `insecure: true`. |
| `"origin-not-allowed"` | A client was given a URL outside its `baseUrl` and `origins`: a server could be made to ask its own network for things. |
| `"invalid-param"` | A parameter of the path is missing, empty, or not in the path. |
| `"path-traversal"` | A `.` or `..` that would lead to another path than the one you wrote. |
| `"duplicate-search"` | The URL has a `?` already, next to `search`: both could set the same key. |
| `"header-injection"` | A line break in a header's value: whoever wrote it could add headers of their own. |
| `"invalid-header"` | A header name or value HTTP doesn't allow. |
| `"unserializable-json"` | `json` can't be written as JSON: a circular object, a `BigInt`. |
| `"invalid-timeout"` | `timeout`, `totalTimeout`, `idleTimeout` or `cacheFor` isn't a duration such as `"30s"`, or is longer than a timer can be. |
| `"invalid-option"` | `fetch()` refuses another option, or a pair of them. |

### `InvalidRequest`

The request can't be sent as written: nothing left your app.

Has all of [`FailureInfo`](#failureinfo), and:

| Name | Type | |
|---|---|---|
| `kind` | `"invalid-request"` |  |
| `reason` | `InvalidReason` | What is wrong with it. |
| `cause` | `unknown` | What was thrown, if anything was and it holds no secret. |

### `Issue`

One thing wrong with a value, and where in it: `["address", "city"]`.

| Name | Type | |
|---|---|---|
| `message` | `string` |  |
| `path` | `readonly PropertyKey[]` | The keys that lead to it, empty for the value itself. |

### `NetworkFailure`

No answer, or one that broke off: no connection, an unknown host, a bad
certificate, CORS, a content security policy, an ad blocker. Browsers
don't say which, so safeFetch can't either.

Has all of [`FailureInfo`](#failureinfo), and:

| Name | Type | |
|---|---|---|
| `kind` | `"network"` |  |
| `offline` | `boolean` | The browser says there is no connection at all. `false` doesn't mean that there is one. |
| `cause` | `unknown` | What was thrown. |

### `OtherHttpFailure`

A status nobody is known to use. Its class still says whose fault it is.

Has all of `HttpInfo`, and:

| Name | Type | |
|---|---|---|
| `status` | `"other"` |  |
| `code` | `number` | The status as a plain number. |
| `class` | `C` |  |
| `name` | `undefined` |  |

### `ParseFailure`

The answer should be JSON and isn't: often a proxy's or a login's HTML page.

Has all of [`FailureInfo`](#failureinfo), and:

| Name | Type | |
|---|---|---|
| `kind` | `"parse"` |  |
| `code` | `number` | The answer's status code. |
| `contentType` | `string \| null` |  |
| `text` | `string` | The text that isn't JSON. |

### `ReadonlyHeaders`

Headers to read, not to change.

Has all of `has`, `forEach`, `entries`, `keys`, `values` of `Headers`, and:

| | |
|---|---|
| `get()` | A header's value; `null` when it isn't there, or when another origin doesn't expose it. |

### `RetryInfo`

A 413, 429 or 503, which may say when to try again.

| Name | Type | |
|---|---|---|
| `retryAfter` | `number \| undefined` | Milliseconds to wait, from `Retry-After`. |

### `SentRequest`

What was sent, safe to log: the values in the URL's query are taken out.

| Name | Type | |
|---|---|---|
| `method` | `HttpMethod` |  |
| `url` | `string` |  |

### `TimeoutFailure`

The time ran out.

Has all of [`FailureInfo`](#failureinfo), and:

| Name | Type | |
|---|---|---|
| `kind` | `"timeout"` |  |
| `limit` | `"attempt" \| "total" \| "idle" \| "signal"` | Which limit it was: `timeout`, `totalTimeout`, a `signal` from `AbortSignal.timeout()`, or `"idle"`: nothing came for a stream's `idleTimeout`, or an upload stood still. |

### `BasicChallenge`

A user name and a password.

Has all of `ChallengeOf`, and:

| Name | Type | |
|---|---|---|
| `charset` | `string \| undefined` | The encoding the server wants, `"UTF-8"` when it says one. |

### `BearerChallenge`

An access token.

Has all of `ChallengeOf`, and:

| Name | Type | |
|---|---|---|
| `scope` | `string \| undefined` | What the token has to allow. |
| `error` |  | What was wrong with the token that was sent; `undefined` when none was. |
| `errorDescription` | `string \| undefined` | The same for a developer to read. |

### `Challenge`

One way the server accepts to authenticate, told apart by `scheme`.

```ts nocheck
type Challenge = BasicChallenge | BearerChallenge | DigestChallenge | Generic<Exclude<AuthScheme, "Basic" | "Bearer" | "Digest">> | OtherChallenge;
```

### `DigestChallenge`

A hashed password.

Has all of `ChallengeOf`, and:

| Name | Type | |
|---|---|---|
| `nonce` | `string \| undefined` | What the server wants in the answer, so that it can't be used again. |
| `opaque` | `string \| undefined` | To be sent back as it is. |
| `algorithm` | `string \| undefined` | The hash to use, such as `SHA-256`; MD5 when left out. |
| `qop` | `readonly string[]` | What the hash may cover: `auth`, `auth-int`. |
| `stale` | `boolean` | The password was right and the nonce too old. |

### `OtherChallenge`

A scheme that isn't registered.

Has all of `ChallengeOf`, and:

| Name | Type | |
|---|---|---|
| `name` | `string` | What the server called it. |

### `ClearHttp2Transport`

HTTP/2 without encryption. Browsers don't speak it.

| Name | Type | |
|---|---|---|
| `protocol` | `"h2c"` | The version of HTTP. |
| `over` | `"tcp"` | What carries it. |
| `encrypted` | `false` | Whether the connection is. |

### `Http1Transport`

HTTP/1.1, or older.

| Name | Type | |
|---|---|---|
| `protocol` | `"http/0.9" \| "http/1.0" \| "http/1.1"` | The version of HTTP. |
| `over` | `"tcp"` | What carries it. |
| `encrypted` | `boolean` | Whether the connection is, as far as the server or a proxy in front of it. |

### `Http2Transport`

HTTP/2.

| Name | Type | |
|---|---|---|
| `protocol` | `"h2"` | The version of HTTP. |
| `over` | `"tcp"` | What carries it. |
| `encrypted` | `true` | Whether the connection is, as far as the server or a proxy in front of it. |

### `Http3Transport`

HTTP/3, which goes over QUIC and is always encrypted.

| Name | Type | |
|---|---|---|
| `protocol` | `"h3"` | The version of HTTP. |
| `over` | `"quic"` | What carries it. QUIC goes over UDP. |
| `encrypted` | `true` | Whether the connection is, as far as the server or a proxy in front of it. |

### `HttpVersion`

The versions of HTTP, by the names browsers report them with.

```ts nocheck
type HttpVersion = "http/0.9" | "http/1.0" | "http/1.1" | "h2" | "h2c" | "h3";
```

### `Transport`

How an answer came, told apart by `protocol`.

```ts nocheck
type Transport = Http3Transport | Http2Transport | ClearHttp2Transport | Http1Transport;
```

### `Duration`

A length of time with its unit, so seconds can't be taken for milliseconds: `"500ms"`, `"30s"`, `"5m"`.

```ts nocheck
type Duration = `${number}ms` | `${number}s` | `${number}m`;
```

### `BodylessMethod`

The methods `fetch()` sends without a body.

```ts nocheck
type BodylessMethod = "GET" | "HEAD";
```

### `HttpMethod`

Every registered method `fetch()` can send, WebDAV's included.

```ts nocheck
type HttpMethod = keyof Methods;
```

### `IdempotentMethod`

The methods that do the same when sent twice, so a lost answer can be asked for again.

```ts nocheck
type IdempotentMethod = With<"idempotent">;
```

### `SafeMethod`

The methods that change nothing on the server.

```ts nocheck
type SafeMethod = With<"safe">;
```

### `Schema`

What tells whether data from outside is a `T`: a check from `@osofos/safefetch/check`, a type predicate, or any Standard Schema.

```ts nocheck
type Schema<T> = ((value: unknown) => value is T) | StandardSchema<T>;
```

### `SchemaData`

The type a schema proves.

### `SchemaIssue`

One problem, as Standard Schema writes it.

| Name | Type | |
|---|---|---|
| `message` | `string` |  |
| `path` | `readonly (PropertyKey \| { readonly key: PropertyKey })[] \| undefined` |  |

### `SchemaResult`

What a [Standard Schema](https://standardschema.dev) validator answers.

```ts nocheck
type SchemaResult<T> =
  | { readonly value: T; readonly issues?: undefined }
  | { readonly issues: readonly SchemaIssue[] };
```

### `StandardSchema`

The part of [Standard Schema](https://standardschema.dev) safeFetch uses. safeFetch's own checks and many schema libraries have it.

| Name | Type | |
|---|---|---|
| `"~standard"` |  | Where every library puts it. |

### `ClientErrorStatus`

The 4xx codes.

```ts nocheck
type ClientErrorStatus = InClass<"4xx">;
```

### `FailureClass`

The class of a failed answer.

```ts nocheck
type FailureClass = "3xx" | "4xx" | "5xx" | "other";
```

### `FailureStatus`

Every status an answer can fail with: all but 1xx, 2xx, and 444, which nginx only writes to its log.

```ts nocheck
type FailureStatus = Exclude<HttpStatus, InformationalStatus | SuccessStatus | 444>;
```

### `HttpStatus`

Every status code there is: the registered ones and those vendors use anyway.

```ts nocheck
type HttpStatus = keyof StatusNames;
```

### `InformationalStatus`

The 1xx codes. `fetch()` never shows them.

```ts nocheck
type InformationalStatus = InClass<"1xx">;
```

### `RedirectStatus`

The 3xx codes.

```ts nocheck
type RedirectStatus = InClass<"3xx">;
```

### `ServerErrorStatus`

The 5xx codes.

```ts nocheck
type ServerErrorStatus = InClass<"5xx">;
```

### `StatusClass`

The class of a status code; `"other"` for one outside 100 to 599, such as LinkedIn's 999.

### `StatusName`

The name of a status code: `StatusName<404>` is `"Not Found"`. A code two vendors use differently has both names.

```ts nocheck
type StatusName<S extends HttpStatus = HttpStatus> = StatusNames[S];
```

### `SuccessStatus`

The 2xx codes.

```ts nocheck
type SuccessStatus = InClass<"2xx">;
```

### `RegisteredStatus`

The status codes in IANA's registry.

### `AuthScheme`

The registered ways to authenticate, as `Authorization` and `WWW-Authenticate` name them.

### `DeprecatedHeader`

Headers the registry calls obsolete or deprecated.

### `ForbiddenHeader`

Headers browsers drop from a request without a word.

### `HeaderName`

Every header field in IANA's registry, and the few in wide use that aren't.

```ts nocheck
type HeaderName = ForbiddenHeader | ResponseOnlyHeader | RequestHeader;
```

### `RequestHeader`

Headers a client can send.

### `ResponseOnlyHeader`

Headers only servers send.

## @osofos/safefetch/check

Checks for data from outside, without a dependency. Each says what a value
has to be, and its type follows from that, so the two can't disagree. They
only check: nothing is converted, and a value passes as it came.

Every check is a [Standard Schema](https://standardschema.dev), so other
libraries take them too.

### `string`

Any text.

```ts
const Names = array(string);
```

### `number`

Any number but `NaN` and the infinite ones, which JSON doesn't have.

```ts
const User = object({ id: number, name: string });
```

### `boolean`

`true` or `false`.

```ts
const Task = object({ title: string, isDone: boolean });
```

### `unknown`

Anything at all: narrow it where you use it.

```ts
const Event = object({ kind: string, details: unknown });
```

### `never`

Nothing: for a key that may not be there, as `optional(never)`.

```ts
const Anonymous = object({ name: string, email: optional(never) });
```

### `literal()`

Exactly one of these values.

```ts
const Role = literal("admin", "member");
type Role = Infer<typeof Role>; // "admin" | "member"
```

### `array()`

A list.

```ts
const users = await api.get("/users", { schema: array(User) });
```

### `object()`

An object with these keys. Keys it doesn't name are left alone, and aren't
in the type, unless you say what they are: `object({ id: number }, string)`.

```ts
const User = object({ id: number, name: string, nickname: optional(string) });
const Labels = object({ id: number }, string); // `id`, and any other key with text
```

### `record()`

An object whose keys aren't known, all with the same kind of value.

```ts
const Prices = record(number); // { "apple": 1.2, "pear": 2 }
```

### `optional()`

In [`object`](#object), a key that may be missing. On its own, a value or
`undefined`, which is what a 204 gives.

```ts
const User = object({ name: string, nickname: optional(string) });
```

### `nullable()`

A value or `null`.

```ts
const Task = object({ title: string, doneAt: nullable(string) });
```

### `union()`

Any one of these. When none fits, it says what is wrong with the one that
came closest.

```ts
const Shape = union(
  object({ kind: literal("circle"), radius: number }),
  object({ kind: literal("square"), side: number }),
);
```

### `lazy()`

A check that is only looked up when it is needed, for data that contains
its own kind. TypeScript can't work out such a type, so say it.

```ts
interface Folder { readonly name: string; readonly folders: readonly Folder[] }
const Folder: Check<Folder> = object({ name: string, folders: array(lazy(() => Folder)) });
```

### `is()`

Whether a value fits a check: how text from a URL becomes an id with a
[`brand`](#brand), for example.

```ts
const UserId = brand(string, "UserId");
if (!is(UserId, text)) return notFound();
await api.get("/users/:id", { params: { id: text } });
```

### `brand()`

The same check, with a type of its own: an order's id then can't be used
where a user's is asked for. Only the type differs.

```ts
const UserId = brand(number, "UserId");
const User = object({ id: UserId, name: string });
```

### `Check`

Says whether a value is a `T`, and if not, what is wrong with it.

Has all of [`StandardSchema`](#standardschema), and:

| Name | Type | |
|---|---|---|
| `"~standard"` |  | What makes it a Standard Schema, for other libraries. |

### `Optional`

A key that may be missing.

Has all of [`Check`](#check), and:

| Name | Type | |
|---|---|---|
| `optional` | `true` | Tells [`object`](#object) that the key may be missing. |

### `Infer`

The type a check proves.

### `Literal`

What [`literal`](#literal) takes: the values JSON has.

```ts nocheck
type Literal = string | number | boolean | null;
```

### `Shape`

The keys an object has to have; the ones of [`optional`](#optional) may be missing.

```ts nocheck
type Shape = Readonly<Record<string, Check<unknown>>>;
```

### `ObjectOf`

The type of an object with these keys.

### `OpenObject`

An object with these keys, whose other keys all have the same kind of value.

```ts nocheck
type OpenObject<S extends Shape, T> = ObjectOf<S> & { readonly [key: string]: T | ObjectOf<S>[keyof ObjectOf<S>] };
```

### `Branded`

A `T` that went through the check named `Name`: no other `T` can take its place.

```ts nocheck
type Branded<T, Name extends string> = T & { readonly [BRAND]: { readonly [N in Name]: true } };
```

## @osofos/safefetch/endpoint

Requests described once and sent from anywhere: what each takes, what it
answers, and what its errors look like. `@osofos/safefetch-openapi` writes them
from an OpenAPI document, and you can write them by hand.

### `inputOf()`

What an endpoint takes, for its `input`: `inputOf<{ readonly json: NewUser
}>()`.

```ts
const createUser = endpoint("POST /users", {
  input: inputOf<{ readonly json: { readonly name: string } }>(),
  schema: User,
});
```

### `endpoint()`

Describe a request.

```ts
const getUser = endpoint("GET /users/:id", { schema: User });

const user = await getUser(api, { params: { id: 1 } });
```

### `EndpointInput`

What a request can take: the parts of it that differ from call to call.

| Name | Type | |
|---|---|---|
| `params` | `Readonly<Record<string, ParamValue>>` |  |
| `search` | `object` | Values that aren't plain or a list need a [`SearchStyle`](#searchstyle). |
| `headers` | `Readonly<Record<string, string \| undefined>>` |  |
| `json` | `unknown` | Sent as JSON. |
| `body` | `BodyInit` | Sent as it is. |
| `form` | `object` | Sent as a form, the way [`EndpointSpec.form`](#endpointspec) says. |
| `idempotencyKey` | `IdempotencyKey` | For work that must be done once. |

### `InputOf`

Says what an endpoint takes. There is nothing in it at run time: from [`inputOf`](#inputof).

### `SearchStyle`

How a value of `search` is written that isn't simply `key=value`, or a
list that repeats its key: a list as one text, an object as JSON, or
either in brackets, `key[name]=value` and `key[0]=value`.

```ts nocheck
type SearchStyle = "comma" | "space" | "pipe" | "json" | "brackets";
```

### `FormStyle`

How a form is sent; with `"brackets"`, URL-encoded with lists and objects in brackets.

```ts nocheck
type FormStyle = "multipart" | "urlencoded" | "brackets";
```

### `EndpointSpec`

What holds for every call of an endpoint.

| Name | Type | |
|---|---|---|
| `input` | `InputOf<EndpointInput>` | What it takes, from [`inputOf`](#inputof). Left out, only the path's parameters. |
| `schema` | `unknown` | What the answer has to be. |
| `errors` | `unknown` | What the server says with a status. |
| `as` | `ReadAs` | Read the answer as something other than JSON. |
| `headers` | `Readonly<Record<string, string>>` | Sent each time. |
| `search` | `Readonly<Record<string, SearchStyle>>` | How to write each value of `search` that isn't plain. |
| `form` | `FormStyle` | How to send a `form`: `"multipart"` when left out. |

### `Endpoint`

A request that is described, from [`endpoint`](#endpoint): call it with a client and what it takes.

| Name | Type | |
|---|---|---|
| `route` | `R` | Its method and path, such as for a mock: `mock.on(getUser.route)`. |

## @osofos/safefetch/upload

Uploads that say how far they are. `fetch()` can't tell, so these go through
`XMLHttpRequest`, and only work in a browser. Everything else is as with
`safeFetch()`: the same options, the same failures, the same `match()`.

### `upload()`

Send a file and say how far it is. While it moves it may take as long as it
needs: the time runs out when nothing has moved for 30 seconds. With a
`timeout`, that is the longest one try may take. For a client, use
[`withProgress`](#withprogress).

To another origin, the browser first asks with an `OPTIONS` request, even
for a body it would send without asking otherwise.

```ts
import { upload } from "@osofos/safefetch/upload";

const sent = await upload("/api/photos/:id", {
  method: "PUT",
  params: { id: 1 },
  body: file,
  onUpload: ({ loaded }) => console.log(`${loaded} of ${file.size} bytes`),
});
```

### `withProgress()`

What a client's request needs to say how far its body is: give it as
`fetch`. In a test, a client's `mockFetch()` answers in its place.

The time runs out when nothing has moved for 30 seconds. If the client or
the request has a `timeout`, that is the longest one try may take.

```ts
import { withProgress } from "@osofos/safefetch/upload";

const sent = await api.post("/photos", {
  body: file,
  fetch: withProgress(({ loaded, total }) => show(loaded, total)),
});
```

### `UploadOptions`

What [`upload`](#upload) takes.

Has all of [`SendOptions`](#sendoptions) without `method`, `body`, `credentials`, `dedupe`, `cacheFor` and [`AnswerOptions`](#answeroptions), and:

| Name | Type | |
|---|---|---|
| `method` | `"POST" \| "PUT" \| "PATCH"` | `"POST"` when left out. |
| `body` | `Exclude<BodyInit, ReadableStream>` | A file, a form, text. Not a stream: a browser can't say how far one is. |
| `credentials` | `"same-origin" \| "include"` | `"include"` sends cookies to another origin too. `XMLHttpRequest` can't leave them out. |
| `onUpload` | `(progress: Progress) => void` | Called as the body is sent. |

### `GivenUpload`

What [`upload`](#upload) infers its options as.

```ts nocheck
type GivenUpload = Omit<UploadOptions, "schema" | "errors"> & { readonly schema?: unknown; readonly errors?: unknown };
```

Also exports [`Carrier`](#carrier), [`Progress`](#progress).

## @osofos/safefetch/testing

Answers for tests, without a network. Each way a request can fail is one
line to set up, so each branch of a `match()` can be tested.

### `mockFetch()`

A `fetch()` for tests. A request nobody set up makes the test fail with a
message, and retries don't wait.

- `options`: `origin`: where relative URLs belong when the test has no page; `"http://localhost"` when left out

```ts
const mock = mockFetch();
const api = createClient({ baseUrl: "/api", fetch: mock });
mock.on("GET /users/:id").reply(404);
```

### `Route`

A method and the path as a client gets it, parameters and all: `"GET /users/:id"`.

```ts nocheck
type Route = `${HttpMethod} ${"/" | "http://" | "https://"}${string}`;
```

### `MockCall`

A request the mock got.

| Name | Type | |
|---|---|---|
| `method` | `string` |  |
| `url` | `string` |  |
| `params` | `Readonly<Record<string, string>>` | What each `:name` of the route was. |
| `search` | `URLSearchParams` |  |
| `headers` | `Headers` |  |
| `body` | `string` | The body as text. |

### `MockEvent`

One server-sent event of a mock.

| Name | Type | |
|---|---|---|
| `data` | `unknown` |  |
| `event` | `string` | `"message"` when left out. |
| `id` | `string` |  |

### `Answers`

What a route answers. More than one: in this order, and the last one from then on.

| | |
|---|---|
| `reply()` | Answer with a status and, as JSON, this data. |
| `events()` | Answer with server-sent events, then end the connection; with `cut`, as if it broke off. `data` that isn't text is sent as JSON. When a stream connects again after the last of its answers, the server says that there is no more, so a test comes to its end. |
| `lines()` | Answer with these values as JSON, one on each line; with `cut`, as if the connection broke off after them. |
| `fail()` | Fail as if there were no connection, or the time had run out: without waiting for it. |

### `MockFetch`

What [`mockFetch`](#mockfetch) makes: give it to a client or a request as `fetch`.

Has all of [`Mock`](#mock), and:

| Name | Type | |
|---|---|---|
| `on()` |  | Set up answers. The route set up last wins. |
| `calls` | `readonly MockCall[]` | Every request so far. |
| `reset()` |  | Forget all answers and calls. |
