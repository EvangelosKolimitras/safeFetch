import type { Auth } from "./auth.ts";
import type { Duration } from "./duration.ts";
import type { HeadersOf } from "./headers.ts";
import type { Fetcher, Progress } from "./hooks.ts";
import type { JsonOf } from "./json.ts";
import type { BodylessMethod, HttpMethod, IdempotentMethod } from "./method.ts";
import type { CheckedParams, ParamsOf, UrlFault } from "./path.ts";
import type { Result } from "./result.ts";
import type { IdempotencyKey } from "./retry.ts";
import type { Schema, SchemaData } from "./schema.ts";
import type { FailureStatus } from "./status.ts";
import type { RequestHeader } from "./tables/headers.ts";
import type { ParamValue, SearchValue } from "./url.ts";
import type { Wrong } from "./wrong.ts";

/** How to read an answer that isn't JSON. */
export type ReadAs = "text" | "blob" | "response" | "none";

/** Statuses that `errors` can name together. */
export type ErrorClass = "4xx" | "5xx";
/**
 * What the server says with a status, by status. `"4xx"` and `"5xx"` are for
 * those you don't list: their `data` is `undefined` when the answer is
 * something else, such as a proxy's own error page.
 */
export type ErrorSchemas = { readonly [S in FailureStatus | ErrorClass]?: Schema<unknown> };

/** Every option but the two that say what an answer is. */
export interface SendOptions extends Pick<RequestInit, "cache" | "credentials" | "integrity" | "keepalive" | "priority" | "referrer" | "referrerPolicy"> {
  /** `"GET"` when left out. */
  readonly method?: HttpMethod;
  /** Sent as JSON. */
  readonly json?: unknown;
  /** Sent as it is: text, a form, a file, a stream. */
  readonly body?: BodyInit;
  /** Read the answer as something other than JSON; `"none"` when you don't need it. */
  readonly as?: ReadAs;
  /** What each `:name` in the path is. It is encoded, so it can't become another path. */
  readonly params?: Readonly<Record<string, ParamValue>>;
  /** What comes after the `?`. A list repeats its key, and `undefined` leaves one out. */
  readonly search?: Readonly<Record<string, SearchValue>>;
  /** A name HTTP doesn't know, one only servers send and one browsers drop don't compile. Your own start with `X-`, or are in the client's `customHeaders`. */
  readonly headers?: { readonly [Name in RequestHeader]?: string } | Readonly<Record<string, string>>;
  /** Aborts the request. For a time limit use `timeout`. */
  readonly signal?: AbortSignal | null | undefined;
  /** The longest one try may take, body and all: `"30s"` when left out, `false` for no limit. */
  readonly timeout?: Duration | false;
  /** The longest all tries and the time between them may take. No limit when left out. */
  readonly totalTimeout?: Duration | false;
  /**
   * How many times to send the request again when no answer comes, or a 408,
   * 429, 502, 503 or 504. 2 when left out, and never for a method that could
   * do its work twice: `POST` and `PATCH` need an `idempotencyKey` for it.
   */
  readonly retry?: number | false;
  /** Sent as `Idempotency-Key`, so a server that gets the request twice does it once. From `idempotencyKey()`. */
  readonly idempotencyKey?: IdempotencyKey;
  /**
   * Who sends the request: from `bearer()`, `basic()` or `custom()`. A
   * client's goes only to its `baseUrl`; `false` sends a request without it.
   */
  readonly auth?: Auth | false;
  /**
   * Called as the answer arrives, once with nothing and then with each part of
   * it. Only for an answer that is a success. One that is asked for with this
   * is never shared or cached. For uploads there is `@osofos/safefetch/upload`.
   */
  readonly onDownload?: (progress: Progress) => void;
  /** Send a `GET` or `QUERY` once when several are the same at the same time, headers and all. For a client and its requests. */
  readonly dedupe?: boolean;
  /**
   * Answer a `GET` or `QUERY` from memory when the same one, headers and all,
   * was answered no longer ago than this. It shares requests too, as `dedupe`
   * does. For a client and its requests.
   */
  readonly cacheFor?: Duration | false;
  /** Let `http://` go to other machines, where anyone on the way can read and change it. */
  readonly insecure?: boolean;
  /** `"server"` lets you send what browsers drop, such as `Cookie`. */
  readonly runtime?: "browser" | "server";
  /** What sends the request: `fetch()` when left out. For a framework's own, or a test's `mockFetch()`. */
  readonly fetch?: Fetcher;
  /** `"same-origin"` makes a request to another origin fail. `"no-cors"` isn't here: nobody could read its answer. */
  readonly mode?: "cors" | "same-origin";
  /** `"error"` makes the request fail when the server sends it elsewhere. */
  readonly redirect?: "follow" | "error";
}

/**
 * What `safeFetch` infers the options as. The two that say what an answer is
 * are only named here: with their types, TypeScript would take
 * `(value) => typeof value === "string"` for a function of `any`; without
 * their names, it would take `{ schema }` for no options at all.
 */
export type GivenOptions = SendOptions & { readonly schema?: unknown; readonly errors?: unknown };

/** The options that say what an answer is. */
export interface AnswerOptions<S extends Schema<unknown> = Schema<unknown>, E extends ErrorSchemas = ErrorSchemas> {
  /** What the answer has to be. Its type is the type of `data`; without one, `data` is `unknown`. */
  readonly schema?: S;
  /** What the server says with a status, or with any `"4xx"` or `"5xx"`: that failure then has it as `data`, checked. */
  readonly errors?: E;
}

/** What `safeFetch` takes. {@link Checked} holds the rules between them. */
export interface RequestOptions extends SendOptions, AnswerOptions {}

// What the options say

/**
 * Whether an option is certainly there, certainly not, or either. One of type
 * `unknown` is only {@link GivenOptions} naming it: while you type, that is
 * all TypeScript knows, and a message then would hide its suggestions.
 * `any` can be anything, so it may be there.
 */
export type Presence<O, K extends PropertyKey> =
  K extends keyof O
    ? unknown extends O[K] ? (0 extends 1 & O[K] ? "maybe" : "no") : [O[K]] extends [null | undefined] ? "no" : {} extends Pick<O, K> ? "maybe" : undefined extends O[K] ? "maybe" : null extends O[K] ? "maybe" : "yes"
    : "no";

/** The methods the request may have. */
type MethodOf<O> = O extends { readonly method?: infer M } ? Exclude<M, undefined> | (Presence<O, "method"> extends "yes" ? never : "GET") : "GET";
type MayBe<O, M> = [Extract<MethodOf<O>, M>] extends [never] ? false : true;
export type Is<O, M> = [MethodOf<O>] extends [M] ? true : false;

/** Whether errors have a declared shape. The answer to HEAD has no body to have one. */
type Declares<O> = Is<O, "HEAD"> extends true ? "no" : Presence<O, "errors">;
/** What is declared for a class is taken only if it fits, so it can't fail. */
type OnlyClasses<O> = O extends { readonly errors: infer E } ? [Exclude<keyof E, ErrorClass>] extends [never] ? true : false : false;

/** The statuses whose answer has a declared shape, and that shape's type. */
export type ErrorsOf<O> =
  Declares<O> extends "yes"
    ? O extends { readonly errors: infer E } ? { readonly [K in keyof E as {} extends Pick<E, K> ? never : K extends `${infer N extends number}` ? N : K]: SchemaData<E[K]> } : {}
    : {};

interface ReadTypes { readonly text: string; readonly blob: Blob; readonly response: UnreadResponse; readonly none: undefined }

/** The type of `data`. A request that may be a HEAD may have none. */
export type DataOf<O> = Is<O, "HEAD"> extends true ? undefined : BodyOf<O> | (MayBe<O, "HEAD"> extends true ? undefined : never);
type BodyOf<O> =
  O extends { readonly schema: infer S } ? (Presence<O, "schema"> extends "yes" ? SchemaData<S> : unknown)
  : O extends { readonly as: infer As extends ReadAs } ? ReadTypes[As]
  : unknown;

type ReadsJson<O> = Is<O, "HEAD"> extends true ? false : Presence<O, "as"> extends "yes" ? false : true;

/** What can happen to the request. An option that is only maybe there counts as there. */
export type KindsOf<O> =
  | "invalid-request" | "network" | "http"
  | (Presence<O, "signal"> extends "no" ? never : "aborted" | "timeout")
  | (O extends { readonly timeout: false } ? never : "timeout")
  | (O extends { readonly totalTimeout: false } ? never : Presence<O, "totalTimeout"> extends "no" ? never : "timeout")
  | (Presence<O, "auth"> extends "no" ? never : O extends { readonly auth: false } ? never : "auth")
  | (ReadsJson<O> extends true ? "parse" : never)
  | (Declares<O> extends "no" ? never : OnlyClasses<O> extends true ? never : "parse" | "invalid-data")
  | (Presence<O, "schema"> extends "no" ? never : "invalid-data");

/** What a request with these options gives. */
export type ResultOf<O> = Result<DataOf<O>, ErrorsOf<O>, KindsOf<O>>;

// What the options may not say

/** What is wrong with the method, given the other options. */
export type MethodFault<O> =
  // Any method at all: what goes with it is checked at json and body
  [HttpMethod] extends [MethodOf<O>] ? never
  : MayBe<O, "HEAD"> extends true
    ? Presence<O, "schema"> | Presence<O, "as"> | Presence<O, "errors"> extends "no" ? never : Wrong<"the answer to HEAD has no body: leave out schema, as and errors">
    : MayBe<O, "QUERY"> extends true
      ? Presence<O, "json"> | Presence<O, "body"> extends "no" ? Wrong<"QUERY asks with a body: add json or body"> : never
      : never;
type BodyFault<O, Other extends "json" | "body"> =
  MayBe<O, BodylessMethod> extends true ? Wrong<"GET and HEAD have no body: set another method">
  : Presence<O, Other> extends "no" ? never : Wrong<"send json or body, not both">;
export type TimeoutFault<T> = T extends `-${string}` | "0ms" | "0s" | "0m" ? Wrong<"a time limit is longer than zero"> : never;
export type RetryFault<O, Retry> =
  [Retry] extends [false | 0] ? never
  : `${Retry & number}` extends `-${string}` | `${string}.${string}` ? Wrong<"retry is how many times to send the request again">
  : [Exclude<MethodOf<O>, IdempotentMethod>] extends [never] ? O extends { readonly body: ReadableStream } ? Wrong<"a stream can't be sent again: it is gone"> : never
  : Presence<O, "idempotencyKey"> extends "yes" ? O extends { readonly body: ReadableStream } ? Wrong<"a stream can't be sent again: it is gone"> : never
  : Wrong<"sent twice, this could do its work twice: add an idempotencyKey">;
export type ShareFault<O, Wanted> =
  [Wanted] extends [false] ? never
  : Presence<O, "baseUrl"> extends "no" ? Wrong<"only a client can share answers: make one with createClient()">
  : [MethodOf<O>] extends ["GET" | "QUERY"]
    ? O extends { readonly as: "response" } ? Wrong<"a Response can be read only once, so it can't be shared: read it as something else"> : TimeoutFault<Wanted>
    : Wrong<"only GET and QUERY can be shared: anything else may do its work each time">;
export type DownloadFault<O, Full> =
  Is<Full, "HEAD"> extends true ? Wrong<"the answer to HEAD has no body to download">
  : Full extends { readonly as: "response" | "none" } ? Wrong<"the answer isn't read here, so nobody knows how far it is: read it as text or blob">
  : O extends { readonly dedupe: true } | { readonly cacheFor: Duration } ? Wrong<"an answer that is shared can't say how far it is: leave out dedupe and cacheFor">
  : never;
export type CustomOf<O> = O extends { readonly customHeaders: readonly (infer Name extends string)[] } ? Name : never;
export type RuntimeOf<O> = O extends { readonly runtime: infer R } ? R : "browser";

export type Or<Fault, Fine> = [Fault] extends [never] ? Fine : Fault;

/**
 * Whether these aren't the options but all TypeScript has left when one of
 * them has the wrong type. It says so at that option: a message at another
 * one, about options nobody wrote, would only hide it.
 */
export type IsFallback<O, Given = GivenOptions> = "integrity" extends keyof O ? ([Omit<Given, "method">] extends [O] ? true : false) : false;

/** `errors` as given, with a message at a status no request fails with. */
export type CheckedErrors<E> = { readonly [S in keyof E]: S extends FailureStatus | `${FailureStatus}` | ErrorClass ? unknown : Wrong<"no request fails with this status"> };

/**
 * The options as given, with a message in place of each one that is wrong or
 * doesn't go with the others. `Full` has a client's own options in it too.
 *
 * `schema` and the shapes in `errors` stay `unknown` here, and what is wrong
 * with them is said at `as` or `method`: a type that depends on `O` would keep
 * TypeScript from inferring `(value) => typeof value === "string"`.
 */
export type Checked<O, Path extends string = string, Full = O, Given = GivenOptions> = IsFallback<O, Given> extends true ? O : {
  readonly [K in keyof O]:
    K extends "schema" ? unknown
    : K extends "errors" ? CheckedErrors<O[K]>
    : K extends "params" ? CheckedParams<Path, O[K]>
    : K extends "method" ? Or<MethodFault<Full>, O[K]>
    : K extends "as" ? Presence<Full, "schema"> extends "no" ? O[K] : Wrong<"a schema is for JSON: leave out schema or as">
    : K extends "json" ? Or<BodyFault<Full, "body">, JsonOf<O[K]>>
    : K extends "body" ? Or<BodyFault<Full, "json">, O[K]>
    : K extends "headers" ? HeadersOf<O[K], CustomOf<Full>, RuntimeOf<Full>>
    : K extends "timeout" | "totalTimeout" ? Or<TimeoutFault<O[K]>, O[K]>
    : K extends "dedupe" | "cacheFor" ? Or<ShareFault<Full, O[K]>, O[K]>
    : K extends "onDownload" ? Or<DownloadFault<O, Full>, O[K]>
    : K extends "retry" ? Or<RetryFault<Full, O[K]>, O[K]>
    : K extends keyof RequestOptions ? O[K]
    : Wrong<"there is no such option">;
};

/** The URL as given, or what is wrong with it. */
export type CheckedUrl<Url extends string, O> =
  Or<UrlFault<Url, O extends { readonly insecure: infer I } ? I : false, Presence<O, "search"> extends "no" ? false : true>, Url>;

/** A URL without options: it can't have parameters. */
export type BareUrl<Url extends string, O> = ParamsOf<Url> extends { readonly params: unknown } ? Wrong<"this path has parameters: add params"> : CheckedUrl<Url, O>;

/** A `Response` nobody has read yet. Its `json()` is `unknown`, not `any`. */
export interface UnreadResponse extends Response {
  /** The body as JSON. Nothing has checked it. */
  json(): Promise<unknown>;
  /** Another one, to read it twice. */
  clone(): UnreadResponse;
}
