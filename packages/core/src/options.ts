import type { Duration } from "./duration.ts";
import type { HeadersOf } from "./headers.ts";
import type { JsonOf } from "./json.ts";
import type { BodylessMethod, HttpMethod } from "./method.ts";
import type { Result } from "./result.ts";
import type { Schema, SchemaData } from "./schema.ts";
import type { FailureStatus } from "./status.ts";
import type { RequestHeader } from "./tables/headers.ts";
import type { Wrong } from "./wrong.ts";

/** How to read an answer that isn't JSON. */
export type ReadAs = "text" | "blob" | "response" | "none";

/** What the server says with a status, by status. */
export type ErrorSchemas = { readonly [S in FailureStatus]?: Schema<unknown> };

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
  readonly headers?: { readonly [Name in RequestHeader]?: string } | Readonly<Record<string, string>>;
  /** Aborts the request. For a time limit use `timeout`. */
  readonly signal?: AbortSignal | null | undefined;
  /** The longest to wait for the answer and all of its body: `"30s"` when left out, `false` for no limit. */
  readonly timeout?: Duration | false;
  readonly mode?: "cors" | "same-origin";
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
  /** What the server says with a status: that failure then has it as `data`, checked. */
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
type Presence<O, K extends PropertyKey> =
  K extends keyof O
    ? unknown extends O[K] ? (0 extends 1 & O[K] ? "maybe" : "no") : [O[K]] extends [null | undefined] ? "no" : {} extends Pick<O, K> ? "maybe" : undefined extends O[K] ? "maybe" : null extends O[K] ? "maybe" : "yes"
    : "no";

/** The methods the request may have. */
type MethodOf<O> = O extends { readonly method?: infer M } ? Exclude<M, undefined> | (Presence<O, "method"> extends "yes" ? never : "GET") : "GET";
type MayBe<O, M> = [Extract<MethodOf<O>, M>] extends [never] ? false : true;
type Is<O, M> = [MethodOf<O>] extends [M] ? true : false;

/** The statuses whose answer has a declared shape, and that shape's type. */
export type ErrorsOf<O> =
  Presence<O, "errors"> extends "yes"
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
  | (ReadsJson<O> extends true ? "parse" : never)
  | (Presence<O, "errors"> extends "no" ? never : "parse" | "invalid-data")
  | (Presence<O, "schema"> extends "no" ? never : "invalid-data");

/** What a request with these options gives. */
export type ResultOf<O> = Result<DataOf<O>, ErrorsOf<O>, KindsOf<O>>;

// What the options may not say

type MethodFault<O> =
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
type TimeoutFault<T> = T extends `-${string}` | "0ms" | "0s" | "0m" ? Wrong<"a time limit is longer than zero"> : never;

type Or<Fault, Fine> = [Fault] extends [never] ? Fine : Fault;

/**
 * The options as given, with a message in place of each one that is wrong or
 * doesn't go with the others.
 *
 * `schema` and the shapes in `errors` stay `unknown` here, and what is wrong
 * with them is said at `as` or `method`: a type that depends on `O` would keep
 * TypeScript from inferring `(value) => typeof value === "string"`.
 */
export type Checked<O> = {
  readonly [K in keyof O]:
    K extends "schema" ? unknown
    : K extends "errors" ? { readonly [S in keyof O[K]]: S extends FailureStatus | `${FailureStatus}` ? unknown : Wrong<"no request fails with this status"> }
    : K extends "method" ? Or<MethodFault<O>, O[K]>
    : K extends "as" ? Presence<O, "schema"> extends "no" ? O[K] : Wrong<"a schema is for JSON: leave out schema or as">
    : K extends "json" ? Or<BodyFault<O, "body">, JsonOf<O[K]>>
    : K extends "body" ? Or<BodyFault<O, "json">, O[K]>
    : K extends "headers" ? HeadersOf<O[K]>
    : K extends "timeout" ? Or<TimeoutFault<O[K]>, O[K]>
    : K extends keyof RequestOptions ? O[K]
    : Wrong<"there is no such option">;
};

/** A `Response` nobody has read yet. Its `json()` is `unknown`, not `any`. */
export interface UnreadResponse extends Response {
  json(): Promise<unknown>;
  clone(): UnreadResponse;
}
