/**
 * Which failures and data each request has, and which requests don't compile.
 * `tsc` is the gate: every `@ts-expect-error` line must fail. Nothing here
 * sends a request.
 */
import { expect, test } from "bun:test";
import { array, brand, number, object, optional, string, type Infer } from "../src/check.ts";
import { safeFetch, type FailureKind, type HttpMethod, type RequestOptions, type Result, type SuccessStatus, type UnreadResponse } from "../src/index.ts";
import { assertType, typeOnly, type Equal } from "./helpers.ts";

const User = object({ id: number, name: string });
type User = Infer<typeof User>;
const Invalid = object({ fields: array(string) });
type Invalid = Infer<typeof Invalid>;
interface Item { id: string }
declare const signal: AbortSignal;

type KindOf<P> = P extends Promise<Result<unknown, infer _E, infer K>> ? K : never;
type DataOf<P> = P extends Promise<infer R> ? Extract<R, { readonly ok: true }> extends { readonly data: infer D } ? D : never : never;
type ErrorOf<P> = P extends Promise<infer R> ? Extract<R, { readonly ok: false }> extends { readonly error: infer E } ? E : never : never;
type Always = "invalid-request" | "network" | "http";

test("only the failures that can happen are in the type", () => {
  typeOnly(() => {
    const plain = safeFetch("/x");
    assertType<Equal<KindOf<typeof plain>, Always | "timeout" | "parse">>(true);
    const empty = safeFetch("/x", {});
    assertType<Equal<KindOf<typeof empty>, Always | "timeout" | "parse">>(true);
    const checked = safeFetch("/x", { schema: User });
    assertType<Equal<KindOf<typeof checked>, Always | "timeout" | "parse" | "invalid-data">>(true);
    const endless = safeFetch("/x", { as: "text", timeout: false });
    assertType<Equal<KindOf<typeof endless>, Always>>(true);
    const stoppable = safeFetch("/x", { as: "none", timeout: false, signal });
    assertType<Equal<KindOf<typeof stoppable>, Always | "timeout" | "aborted">>(true);
    const declared = safeFetch("/x", { as: "none", timeout: false, errors: { 422: Invalid } });
    assertType<Equal<KindOf<typeof declared>, Always | "parse" | "invalid-data">>(true);
    const head = safeFetch("/x", { method: "HEAD", timeout: false });
    assertType<Equal<KindOf<typeof head>, Always>>(true);
    const noSignal = safeFetch("/x", { as: "none", timeout: false, signal: undefined });
    assertType<Equal<KindOf<typeof noSignal>, Always>>(true);

    // One that may be there counts as there
    const maybe = safeFetch("/x", {} as { signal?: AbortSignal; timeout: false; as: "text" });
    assertType<Equal<KindOf<typeof maybe>, Always | "timeout" | "aborted">>(true);
    const either = safeFetch("/x", {} as { timeout: false | "5s"; as: "text" });
    assertType<Equal<KindOf<typeof either>, Always | "timeout">>(true);
    const maybeAs = safeFetch("/x", {} as { timeout: false; as?: "text" });
    assertType<Equal<KindOf<typeof maybeAs>, Always | "parse">>(true);
    assertType<Equal<DataOf<typeof maybeAs>, unknown>>(true);
    const maybeErrors = safeFetch("/x", {} as { timeout: false; as: "text"; errors?: { 422: typeof Invalid } });
    assertType<Equal<KindOf<typeof maybeErrors>, Always | "parse" | "invalid-data">>(true);
  });
  expect(typeof safeFetch).toBe("function");
});

test("the data has the type its schema proves", () => {
  typeOnly(() => {
    const plain = safeFetch("/x");
    assertType<Equal<DataOf<typeof plain>, unknown>>(true);
    const checked = safeFetch("/x", { schema: User });
    assertType<Equal<DataOf<typeof checked>, { readonly id: number; readonly name: string }>>(true);
    const byPredicate = safeFetch("/x", { schema: (value): value is User => typeof value === "object" });
    assertType<Equal<DataOf<typeof byPredicate>, User>>(true);
    const inferred = safeFetch("/x", { schema: (value) => typeof value === "string" });
    assertType<Equal<DataOf<typeof inferred>, string>>(true);
    // Next to other options, which decide whether they go together
    const posted = safeFetch("/x", {
      method: "POST", json: { name: "a" }, headers: { "X-Trace": "1" }, timeout: "5s",
      schema: (value) => typeof value === "number", errors: { 409: (value) => typeof value === "string", 422: Invalid },
    });
    assertType<Equal<DataOf<typeof posted>, number>>(true);
    const refused = null as unknown as ErrorOf<typeof posted>;
    if (refused.kind === "http" && refused.status === 409) assertType<Equal<typeof refused.data, string>>(true);
    if (refused.kind === "http" && refused.status === 422) assertType<Equal<typeof refused.data, Invalid>>(true);
    // @ts-expect-error still a mistake with one of them there
    void safeFetch("/x", { json: { name: "a" }, schema: (value) => typeof value === "number" });
    // What JSON.parse() gives can be anything, so it may be a schema
    const anything = safeFetch("/x", { timeout: false, schema: JSON.parse("1") });
    assertType<Equal<KindOf<typeof anything>, Always | "parse" | "invalid-data">>(true);
    assertType<Equal<DataOf<typeof anything>, unknown>>(true);
    const list = safeFetch("/x", { schema: Array.isArray });
    assertType<Equal<DataOf<typeof list>, readonly unknown[]>>(true);
    const maybe = safeFetch("/x", {} as { schema?: typeof User });
    assertType<Equal<DataOf<typeof maybe>, unknown>>(true);
    // As other libraries declare theirs
    const other = {} as {
      readonly "~standard": {
        readonly version: 1; readonly vendor: string;
        readonly validate: (value: unknown, options?: { readonly libraryOptions?: Record<string, unknown> | undefined }) =>
          | { readonly value: Item; readonly issues?: undefined } | { readonly issues: ReadonlyArray<{ readonly message: string }> }
          | Promise<{ readonly value: Item; readonly issues?: undefined } | { readonly issues: ReadonlyArray<{ readonly message: string }> }>;
        readonly types?: { readonly input: string; readonly output: Item } | undefined;
      };
    };
    const byOther = safeFetch("/x", { schema: other });
    assertType<Equal<DataOf<typeof byOther>, Item>>(true);

    const text = safeFetch("/x", { as: "text" });
    assertType<Equal<DataOf<typeof text>, string>>(true);
    const blob = safeFetch("/x", { as: "blob" });
    assertType<Equal<DataOf<typeof blob>, Blob>>(true);
    const response = safeFetch("/x", { as: "response" });
    assertType<Equal<DataOf<typeof response>, UnreadResponse>>(true);
    const none = safeFetch("/x", { as: "none" });
    assertType<Equal<DataOf<typeof none>, undefined>>(true);
    const head = safeFetch("/x", { method: "HEAD" });
    assertType<Equal<DataOf<typeof head>, undefined>>(true);

    const anyMethod = safeFetch("/x", { method: "GET" as HttpMethod, schema: User });
    assertType<Equal<DataOf<typeof anyMethod>, User | undefined>>(true);

    // @ts-expect-error a claim proves nothing
    void safeFetch<User>("/x");
    // @ts-expect-error neither does a claim about the options
    void safeFetch<{ schema: typeof User }, typeof User, {}>("/x");
    // @ts-expect-error nor one about the result
    const claimed: Promise<Result<User>> = safeFetch("/x");
    void claimed;
    // @ts-expect-error a boolean says nothing about the type
    void safeFetch("/x", { schema: (value: unknown): boolean => value !== null });
  });
});

test("nothing can be read before ok is checked", async () => {
  typeOnly(async () => {
    const user = await safeFetch("/x", { schema: User });
    // @ts-expect-error it may have failed
    void user.data;
    // @ts-expect-error it may have worked
    void user.error;
    if (user.ok) {
      assertType<Equal<typeof user.data, User>>(true);
      assertType<Equal<typeof user.status, SuccessStatus | "other">>(true);
      // @ts-expect-error it worked
      void user.error;
      // @ts-expect-error results are for reading
      user.data = { id: 1, name: "" };
      // @ts-expect-error 404 isn't a success
      if (user.status === 404) return;
      // @ts-expect-error headers are for reading
      user.headers.set("a", "b");
    }
    // @ts-expect-error what a server sends isn't a result
    const forged: Result<User> = { ok: true, data: { id: 1, name: "" }, status: 200, code: 200, headers: new Headers() };
    void forged;
  });
});

test("a status has only what comes with it", () => {
  typeOnly(async () => {
    const request = safeFetch("/x", { errors: { 422: Invalid, 429: Invalid } });
    const error = null as unknown as ErrorOf<typeof request>;
    if (error.kind !== "http") return;
    if (error.status === 422) {
      assertType<Equal<typeof error.data, Invalid>>(true);
      assertType<Equal<typeof error.name, "Unprocessable Content">>(true);
      assertType<Equal<typeof error.class, "4xx">>(true);
      assertType<Equal<typeof error.code, 422>>(true);
    }
    if (error.status === 429) {
      assertType<Equal<typeof error.data, Invalid>>(true);
      assertType<Equal<typeof error.retryAfter, number | undefined>>(true);
    }
    if (error.status === "other") assertType<Equal<typeof error.code, number>>(true);
    if (error.class === "5xx" && error.status !== "other") assertType<Equal<Extract<typeof error.status, 404>, never>>(true);
    // @ts-expect-error nothing was declared for 409
    if (error.status === 409) void error.data;
    const inline = safeFetch("/x", { schema: User, errors: { 409: (value) => typeof value === "string" } });
    const conflict = null as unknown as ErrorOf<typeof inline>;
    if (conflict.kind === "http" && conflict.status === 409) assertType<Equal<typeof conflict.data, string>>(true);
    // @ts-expect-error a 404 doesn't say when to try again
    if (error.status === 404) void error.retryAfter;
    // @ts-expect-error a 403 doesn't say how to authenticate
    if (error.status === 403) void error.challenges;
    if (error.status === 405) void error.allow;
    if (error.status === 401) for (const one of error.challenges ?? []) {
      if (one.scheme === "Bearer") void one.scope;
      // @ts-expect-error Basic has no scope
      if (one.scheme === "Basic") void one.scope;
      // @ts-expect-error there is no such scheme
      if (one.scheme === "Baerer") return;
    }
    // @ts-expect-error nobody uses 441
    if (error.status === 441) return;
    // @ts-expect-error 200 isn't a failure
    if (error.status === 200) return;

    // @ts-expect-error nobody uses 441
    void safeFetch("/x", { errors: { 441: Invalid } });
    // @ts-expect-error also next to one that exists
    void safeFetch("/x", { errors: { 422: Invalid, 200: Invalid } });
    // @ts-expect-error a type isn't a check
    void safeFetch("/x", { errors: { 422: {} as Invalid } });
  });
});

test("options that don't go together don't compile", () => {
  typeOnly(() => {
    void safeFetch("/x", { method: "POST", json: { a: 1 } });
    void safeFetch("/x", { method: "DELETE", body: "a" });
    void safeFetch("/x", { method: "QUERY", json: { a: 1 } });
    void safeFetch("/x", { method: "PROPFIND" });
    void safeFetch(new URL("https://example.com"), { credentials: "include", keepalive: true });

    // @ts-expect-error a GET has no body
    void safeFetch("/x", { json: {} });
    // @ts-expect-error a GET has no body
    void safeFetch("/x", { method: "GET", body: "a" });
    // @ts-expect-error neither has HEAD
    void safeFetch("/x", { method: "HEAD", json: {} });
    // @ts-expect-error this one may be a GET
    void safeFetch("/x", { method: "GET" as "GET" | "POST", json: {} });
    // @ts-expect-error QUERY asks with its body
    void safeFetch("/x", { method: "QUERY" });
    // @ts-expect-error one or the other
    void safeFetch("/x", { method: "POST", json: {}, body: "a" });
    // @ts-expect-error a schema is for JSON
    void safeFetch("/x", { schema: User, as: "text" });
    // @ts-expect-error HEAD has nothing to check
    void safeFetch("/x", { method: "HEAD", schema: User });
    // @ts-expect-error servers know PATCH, not patch
    void safeFetch("/x", { method: "patch" });
    // @ts-expect-error fetch() refuses TRACE
    void safeFetch("/x", { method: "TRACE" });
    // @ts-expect-error a misspelled option
    void safeFetch("/x", { metod: "POST" });
    // @ts-expect-error the answer would say nothing
    void safeFetch("/x", { mode: "no-cors" });
    // @ts-expect-error a number doesn't say its unit
    void safeFetch("/x", { timeout: 30 });
    // @ts-expect-error neither does text
    void safeFetch("/x", { timeout: "30" });
    // @ts-expect-error no time at all
    void safeFetch("/x", { timeout: "0s" });
    // @ts-expect-error less than none
    void safeFetch("/x", { timeout: "-5s" });
  });
});

interface Tree { readonly name: string; readonly children: readonly Tree[] }

test("json holds only what JSON keeps", () => {
  typeOnly(() => {
    const post = "POST";
    void safeFetch("/x", { method: post, json: { a: [1, "b", true, null], when: new Date(), at: new URL("https://a.b") } });
    void safeFetch("/x", { method: post, json: {} as { name?: string } });
    void safeFetch("/x", { method: post, json: {} as Tree });
    void safeFetch("/x", { method: post, json: {} as User });
    void safeFetch("/x", { method: post, json: "text" });

    // @ts-expect-error dropped without a word
    void safeFetch("/x", { method: post, json: { name: undefined } });
    // @ts-expect-error may be dropped without a word
    void safeFetch("/x", { method: post, json: {} as { name: string | undefined } });
    // @ts-expect-error null in an array
    void safeFetch("/x", { method: post, json: [undefined] });
    // @ts-expect-error a function is dropped
    void safeFetch("/x", { method: post, json: { deep: { onClick: () => {} } } });
    // @ts-expect-error a BigInt throws
    void safeFetch("/x", { method: post, json: { id: 1n } });
    // @ts-expect-error a Map is {}
    void safeFetch("/x", { method: post, json: { all: new Map([["a", 1]]) } });
    // @ts-expect-error who knows
    void safeFetch("/x", { method: post, json: {} as unknown });
  });
});

test("headers are ones a client can send", () => {
  typeOnly(() => {
    void safeFetch("/x", { headers: { Accept: "text/csv", "content-type": "application/json", "X-Trace": "1", "If-None-Match": '"a"', "Idempotency-Key": "k" } });
    void safeFetch("/x", { headers: { Authorization: "" as string } });
    // @ts-expect-error misspelled
    void safeFetch("/x", { headers: { "If-Non-Match": "a" } });
    // @ts-expect-error servers send it
    void safeFetch("/x", { headers: { ETag: "a" } });
    // @ts-expect-error servers send it, X- or not
    void safeFetch("/x", { headers: { "X-Frame-Options": "DENY" } });
    // @ts-expect-error browsers drop it
    void safeFetch("/x", { headers: { cookie: "a" } });
    // @ts-expect-error browsers drop all of these
    void safeFetch("/x", { headers: { "Sec-Anything": "a" } });
    // @ts-expect-error a header of the attacker's own
    void safeFetch("/x", { headers: { "X-Name": "a\r\nX-Admin: 1" } });
  });
});

test("a wrapper passes the types through", () => {
  typeOnly(async () => {
    const UserId = brand(number, "UserId");
    const load = (signalled?: AbortSignal) => safeFetch("/x", { schema: object({ id: UserId, nick: optional(string) }), signal: signalled });
    const loaded = await load();
    if (loaded.ok) {
      const id: Infer<typeof UserId> = loaded.data.id;
      assertType<Equal<typeof loaded.data.nick, string | undefined>>(true);
      void id;
      // @ts-expect-error a plain number isn't a UserId
      const wrong: Infer<typeof UserId> = 1;
      void wrong;
    }
    // A function that takes any failure takes this one
    const explain = (result: Extract<Result<unknown>, { ok: false }>): string => result.match({ _: (e) => e.message });
    if (!loaded.ok) explain(loaded);
    assertType<Equal<KindOf<ReturnType<typeof load>>, Exclude<FailureKind, "auth">>>(true);

    // Options nobody can check are refused
    const loose = {} as RequestOptions;
    // @ts-expect-error json or body, or both: who knows
    void safeFetch("/x", loose);
  });
});
