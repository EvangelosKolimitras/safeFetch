/** What a stream's items are, what can end it, and which options don't compile. `tsc` is the gate. */
import { expect, test } from "bun:test";
import { number, object, string, type Infer } from "../src/check.ts";
import { bearer, createClient, idempotencyKey, safeFetch, type Progress, type Result, type SseMessage, type Success } from "../src/index.ts";
import { upload, withProgress } from "../src/upload.ts";
import { assertType, typeOnly, type Equal } from "./helpers.ts";

const Price = object({ amount: number });
type Price = Infer<typeof Price>;
const Halt = object({ reason: string });
type Halt = Infer<typeof Halt>;
declare const text: string;
declare const file: Blob;
declare const maybe: { readonly signal?: AbortSignal; readonly idleTimeout?: "5s" };

const api = createClient({ baseUrl: "https://api.test", errors: { 422: Halt } });
const bare = createClient({ baseUrl: "/api", timeout: false });

type ItemOf<S> = S extends AsyncIterable<infer Item> ? Item : never;
type GoodOf<S> = Extract<ItemOf<S>, { readonly ok: true }>;
type KindOf<S> = Extract<ItemOf<S>, { readonly ok: false }> extends { readonly error: { readonly kind: infer K } } ? K : never;
type ResultKind<P> = P extends Promise<Result<unknown, infer _E, infer K>> ? K : never;
type Always = "invalid-request" | "network" | "http" | "parse";

test("each message has the type its event or schema says", () => {
  typeOnly(async () => {
    for await (const message of api.sse("/prices", { events: { price: Price, halt: Halt } })) {
      if (!message.ok) {
        // @ts-expect-error a failure has no data
        void message.data;
        return message.match({ 422: (e) => assertType<Equal<typeof e.data, Halt>>(true), _: () => {} });
      }
      assertType<Equal<typeof message.event, "price" | "halt">>(true);
      // @ts-expect-error which event it is isn't known yet
      void message.data.amount;
      if (message.event === "price") assertType<Equal<typeof message.data, Price>>(true);
      else assertType<Equal<typeof message.data, Halt>>(true);
      // @ts-expect-error nobody asked for this event
      void (message.event === "trade");
      // @ts-expect-error what came can't be changed
      message.id = "";
    }
    return undefined;
  });
  typeOnly(() => {
    const plain = api.sse("/a");
    assertType<Equal<GoodOf<typeof plain>, SseMessage<unknown>>>(true);
    const checked = api.sse("/a", { schema: Price });
    assertType<Equal<GoodOf<typeof checked>, SseMessage<Price>>>(true);
    const said = api.sse("/a", { as: "text" });
    assertType<Equal<GoodOf<typeof said>, SseMessage<string>>>(true);
    const written = api.sse("/a", { events: { tick: (value) => typeof value === "number" } });
    assertType<Equal<GoodOf<typeof written>, SseMessage<number, "tick">>>(true);
    const line = api.ndjson("/a", { schema: Price });
    assertType<Equal<GoodOf<typeof line>, Success<Price>>>(true);
    const predicate = api.ndjson("/a", { schema: (value) => typeof value === "string" });
    assertType<Equal<GoodOf<typeof predicate>, Success<string>>>(true);
    const unknown = api.ndjson("/a");
    assertType<Equal<GoodOf<typeof unknown>, Success<unknown>>>(true);
  });
  expect(typeof api.sse).toBe("function");
});

test("only what can end this stream", () => {
  typeOnly(() => {
    const plain = bare.ndjson("/a");
    assertType<Equal<KindOf<typeof plain>, Always>>(true);
    const said = bare.sse("/a", { as: "text" });
    // Something other than an event stream can come
    assertType<Equal<KindOf<typeof said>, Always>>(true);
    const events = bare.sse("/a", { events: { price: Price } });
    assertType<Equal<KindOf<typeof events>, Always | "invalid-data">>(true);
    const checked = bare.ndjson("/a", { schema: Price });
    assertType<Equal<KindOf<typeof checked>, Always | "invalid-data">>(true);
    const idle = bare.sse("/a", { idleTimeout: "30s" });
    assertType<Equal<KindOf<typeof idle>, Always | "timeout">>(true);
    const patient = bare.sse("/a", { idleTimeout: false });
    assertType<Equal<KindOf<typeof patient>, Always>>(true);
    const either = bare.sse("/a", maybe);
    assertType<Equal<KindOf<typeof either>, Always | "timeout" | "aborted">>(true);
    const started = api.sse("/a");
    assertType<Equal<KindOf<typeof started>, Always | "timeout" | "invalid-data">>(true);
    const whose = createClient({ baseUrl: "/api", timeout: false, auth: bearer({ token: () => text }) }).sse("/a");
    assertType<Equal<KindOf<typeof whose>, Always | "auth">>(true);
  });
  expect(typeof bare.ndjson).toBe("function");
});

test("what a stream can't be asked", () => {
  typeOnly(() => {
    api.sse("/a/:id", { params: { id: 1 } });
    api.sse("/chat", { method: "POST", json: { text }, until: "[DONE]", schema: Price });
    api.sse("/chat", { method: "POST", json: { text }, reconnect: false });
    api.sse("/chat", { method: "POST", json: { text }, reconnect: true, idempotencyKey: idempotencyKey() });
    api.sse("/find", { method: "QUERY", json: { text }, reconnect: true });
    api.ndjson("/find", { method: "QUERY", json: { text } });
    // @ts-expect-error a parameter without a value
    api.sse("/a/:id");
    // @ts-expect-error the same
    api.sse("/a/:id", { schema: Price });
    // @ts-expect-error the path has no such parameter
    api.sse("/a/:id", { params: { id: 1, name: "a" } });
    // @ts-expect-error another server
    api.sse("https://evil.test/a");
    // @ts-expect-error the answer to HEAD has no body
    api.sse("/a", { method: "HEAD" });
    // @ts-expect-error QUERY asks with a body
    api.ndjson("/a", { method: "QUERY" });
    // @ts-expect-error a GET has no body
    api.sse("/a", { json: {} });
    // @ts-expect-error either, not both
    api.sse("/a", { schema: Price, events: { price: Price } });
    // @ts-expect-error a schema is for JSON
    api.sse("/a", { schema: Price, as: "text" });
    // @ts-expect-error the same for events
    api.sse("/a", { events: { price: Price }, as: "text" });
    // @ts-expect-error a stream of blobs isn't one
    api.sse("/a", { as: "blob" });
    // @ts-expect-error it would do its work twice
    api.sse("/a", { method: "POST", json: {}, reconnect: true });
    // @ts-expect-error a time limit is longer than zero
    api.sse("/a", { idleTimeout: "0s" });
    // @ts-expect-error every loop opens a stream of its own
    api.sse("/a", { dedupe: true });
    // @ts-expect-error the same
    api.ndjson("/a", { cacheFor: "5m" });
    const shared = { dedupe: true, as: "text" } as const;
    // @ts-expect-error also when the options come from somewhere else
    api.sse("/a", shared);
    // @ts-expect-error lines have no events
    api.ndjson("/a", { events: { price: Price } });
    // @ts-expect-error or an end that is a message
    api.ndjson("/a", { until: "[DONE]" });
    // @ts-expect-error a stream has no progress
    api.ndjson("/a", { onDownload: () => {} });
    // @ts-expect-error an upload's answer comes in one piece
    api.sse("/a", { fetch: withProgress(() => {}) });
    // @ts-expect-error there is no such option
    api.sse("/a", { shema: Price });
    // @ts-expect-error it isn't a promise: it has to be read
    void api.sse("/a").then;
  });
  expect(true).toBe(true);
});

test("progress, down and up", () => {
  typeOnly(() => {
    void safeFetch("/a", { as: "blob", onDownload: (progress) => assertType<Equal<typeof progress, Progress>>(true) });
    void api.get("/a", { onDownload: ({ loaded, total }) => assertType<Equal<[typeof loaded, typeof total], [number, number | undefined]>>(true) });
    // @ts-expect-error nobody reads it
    void safeFetch("/a", { as: "response", onDownload: () => {} });
    // @ts-expect-error nobody reads it
    void safeFetch("/a", { as: "none", onDownload: () => {} });
    // @ts-expect-error there is nothing to read
    void safeFetch("/a", { method: "HEAD", onDownload: () => {} });
    // @ts-expect-error a shared answer isn't one's own
    void api.get("/a", { cacheFor: "5m", onDownload: () => {} });
    // @ts-expect-error it belongs to one request
    createClient({ baseUrl: "/api", onDownload: () => {} });

    const sent = upload("/photos/:id", { params: { id: 1 }, body: file, timeout: false, schema: Price, errors: { 422: Halt }, onUpload: (progress) => assertType<Equal<typeof progress, Progress>>(true) });
    assertType<Equal<ResultKind<typeof sent>, Always | "invalid-data">>(true);
    const plain = upload("/photos", { body: file, onUpload: () => {} });
    assertType<Equal<ResultKind<typeof plain>, Always | "timeout">>(true);
    void upload("/photos", { method: "PUT", json: { text }, onUpload: () => {} });
    void api.post("/photos", { body: file, fetch: withProgress(({ loaded }) => assertType<Equal<typeof loaded, number>>(true)) });
    // @ts-expect-error nothing to send
    void upload("/photos", { onUpload: () => {} });
    // @ts-expect-error one of them
    void upload("/photos", { body: file, json: {}, onUpload: () => {} });
    // @ts-expect-error a browser can't say how far a stream is
    void upload("/photos", { body: new ReadableStream(), onUpload: () => {} });
    // @ts-expect-error a GET has no body
    void upload("/photos", { method: "GET", body: file, onUpload: () => {} });
    // @ts-expect-error without it, safeFetch() does the same
    void upload("/photos", { body: file });
    // @ts-expect-error XMLHttpRequest can't
    void upload("/photos", { body: file, onUpload: () => {}, keepalive: true });
    // @ts-expect-error or do without the page's cookies
    void upload("/photos", { body: file, onUpload: () => {}, credentials: "omit" });
    // @ts-expect-error twice, it could do its work twice
    void upload("/photos", { body: file, onUpload: () => {}, retry: 2 });
    // @ts-expect-error a parameter without a value
    void upload("/photos/:id", { body: file, onUpload: () => {} });
    // @ts-expect-error anyone on the way can read it
    void upload("http://a.test/photos", { body: file, onUpload: () => {} });
    // @ts-expect-error there is no such option
    void upload("/photos", { body: file, onUpload: () => {}, shema: Price });
  });
  expect(true).toBe(true);
});
