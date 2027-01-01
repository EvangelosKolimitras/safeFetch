import type {
  AbortedFailure, AllowInfo, AuthFailure, ChallengeInfo, HttpFailure, InvalidData, InvalidRequest, NetworkFailure, OtherHttpFailure, ParseFailure, ReadonlyHeaders,
  RetryInfo, TimeoutFailure,
} from "./errors.ts";
import type { FailureClass, FailureStatus, StatusClass, SuccessStatus } from "./status.ts";
import type { Trace, Transport } from "./transport.ts";

// Failures by kind and status

interface ByKind {
  readonly "invalid-request": InvalidRequest;
  readonly network: NetworkFailure;
  readonly timeout: TimeoutFailure;
  readonly aborted: AbortedFailure;
  readonly auth: AuthFailure;
  readonly parse: ParseFailure;
  readonly "invalid-data": InvalidData;
}

/** Every way a request can fail. */
export type FailureKind = keyof ByKind | "http";

/** What a server says with a status, by status: `{ 422: InvalidFields }`. */
export type ErrorData = { readonly [S in FailureStatus | "4xx" | "5xx"]?: unknown };

type Extras<S> = S extends 413 | 429 | 503 ? RetryInfo : S extends 405 ? AllowInfo : S extends 401 ? ChallengeInfo : unknown;

/** A status that isn't known, by its class. */
type OtherTag = `other ${FailureClass}`;

/** Every HTTP failure once, by status: looked up and never filtered, or each `match()` would take tens of milliseconds to check. */
type Table =
  & { readonly [S in FailureStatus]: Extras<S> extends infer E ? unknown extends E ? HttpFailure<S> : HttpFailure<S> & E : never }
  & { readonly [C in FailureClass as `other ${C}`]: OtherHttpFailure<C> };

type Tag = FailureStatus | OtherTag;
/** The classes a handler can be for: `"other"` is left to `http` and `_`. */
type ClassKey = Exclude<FailureClass, "other">;
type ByClass = { readonly [C in ClassKey]: `other ${C}` | { [S in FailureStatus]: StatusClass<S> extends C ? S : never }[FailureStatus] };

/** Wait: a big union must not be taken apart while the other side is still being inferred. */
type Without<All, Taken> = [Taken] extends [infer T] ? Exclude<All, T> : never;

type Declared<Errors, S> = S extends keyof Errors & FailureStatus ? Table[S] & { /** What the server sent, checked. */ readonly data: Errors[S] } : never;
type HttpOf<Errors, S> = [Without<S, keyof Errors>, S & keyof Errors] extends [infer Plain extends keyof Table, infer D] ? Undeclared<Errors, Plain> | Declared<Errors, D> : never;
/** Those without a shape of their own may have their class's. */
type Undeclared<Errors, S extends keyof Table> =
  [keyof Errors & ClassKey] extends [never] ? Table[S]
  : Table[Without<S, ByClass[keyof Errors & ClassKey]> & keyof Table] | { [C in keyof Errors & ClassKey]: Table[S & ByClass[C]] & { /** What the server sent, if it is what was declared for this class. */ readonly data: Errors[C] | undefined } }[keyof Errors & ClassKey];

/**
 * Why a request failed, told apart by `kind`, then by `status` or `class`.
 * `Errors` holds what the server says with a status, and `Kinds` what can
 * happen to the request.
 */
export type RequestError<Errors = {}, Kinds extends FailureKind = FailureKind> = Failures<Errors>[Kinds];

/** Looked up, not decided: so TypeScript knows that a failure of fewer kinds is one of more. */
interface Failures<Errors> extends ByKind {
  readonly http: HttpOf<Errors, Tag>;
}

// match()

/** `404` and `"404"` name the same handler. */
type Num<K> = K extends number ? K : K extends `${infer N extends number}` ? N : never;
type Rest<K> = Without<Tag, Num<K> | ByClass[K & ClassKey]>;
type HandlerKey<Kinds> = Kinds | ("http" extends Kinds ? FailureStatus | ClassKey : never) | "_";

/** What the handler for `P` gets, next to handlers for `K`. */
type Param<Errors, Kinds extends FailureKind, P, K> =
  P extends "_" ? ByKind[Exclude<Kinds, K | "http">] | ("http" extends Exclude<Kinds, K> ? HttpOf<Errors, Rest<K>> : never)
  : P extends "http" ? HttpOf<Errors, Rest<K>>
  : P extends ClassKey ? HttpOf<Errors, Without<ByClass[P], Num<K>>>
  : P extends keyof ByKind ? ByKind[P]
  : Num<P> extends infer S extends FailureStatus ? HttpOf<Errors, S> : never;

type Handler<Errors, Kinds extends FailureKind, P, K> = P extends HandlerKey<Kinds> | `${FailureStatus}`
  ? (error: Param<Errors, Kinds, P, K>) => unknown
  : "this can't happen to this request, or isn't a failure";

type Complete<Errors, Kinds extends FailureKind, K> = "_" extends K
  ? [Exclude<Kinds, K>] extends [never] ? { readonly _: "nothing is left for _ to catch" } : unknown
  : { readonly [P in Exclude<Kinds, K>]: (error: Param<Errors, Kinds, P, K>) => unknown };

/** For autocomplete: every handler there could be. */
type Suggest<Kinds extends FailureKind> = { readonly [P in HandlerKey<Kinds>]?: unknown };

/** The handlers of {@link Failure.match}. */
export type Handlers<Errors, Kinds extends FailureKind, K extends PropertyKey, Returns> =
  & { [P in K]: Handler<Errors, Kinds, P, K> }
  & { [P in keyof Returns]: (error: never) => Returns[P] }
  & Complete<Errors, Kinds, K>
  & Suggest<Kinds>;

// Results

/** Only safeFetch makes results: `{ ok: true }` from a server isn't one. */
declare const RESULT: unique symbol;

/** The request worked. */
export interface Success<Data> {
  readonly [RESULT]: true;
  readonly ok: true;
  readonly data: Data;
  /** The status, or `"other"` for a 2xx nobody is known to use. */
  readonly status: SuccessStatus | "other";
  /** The status as a plain number. */
  readonly code: number;
  /** The answer's headers. Another origin has to expose most of them. */
  readonly headers: ReadonlyHeaders;
  /**
   * The version of HTTP it came with, such as `"h3"`. Only browsers say it,
   * and of another origin only if it sends `Timing-Allow-Origin`; otherwise,
   * and for an answer from a cache, it is `undefined`. With
   * `as: "response"` it is there once you have read the body, and a stream's
   * messages don't have it.
   */
  readonly transport: Transport | undefined;
}

// TypeScript can't work out that `out` is true here, so it has to be told. The
// tests of what is assignable hold it to that. It has to be told in the
// published types too, and JSR puts the end of a comment on the next line, so
// what counts there is the first of these two, and the second everywhere else.
/** @ts-ignore */
/** The request failed. One that can fail in fewer ways, or whose errors have declared shapes, is still a `Failure`: a function that takes any takes it.
 * @ts-ignore */
export interface Failure<out Errors = {}, out Kinds extends FailureKind = FailureKind> {
  readonly [RESULT]: true;
  readonly ok: false;
  /** Why, told apart by `kind`. */
  readonly error: RequestError<Errors, Kinds>;
  /**
   * Handle every failure, and get what the handler returns. A handler is for
   * a status (`404`), a class (`"5xx"`), a kind (`network`, `http`), or `_`
   * for all the rest. The most specific one runs. Leaving a failure out
   * doesn't compile, and neither does a handler nothing can reach.
   *
   * @example
   * ```ts
   * const user = await safeFetch("/api/users/1", { schema: User });
   * if (!user.ok) {
   *   return user.match({
   *     404: () => "No such user",
   *     network: (e) => (e.offline ? "You are offline" : "Can't reach the server"),
   *     _: (e) => e.message,
   *   });
   * }
   * ```
   */
  match<K extends PropertyKey, Returns>(handlers: Handlers<Errors, Kinds, K, Returns>): Returns[keyof Returns];
}

/** What a request gives: a {@link Success} or a {@link Failure}, told apart by `ok`. */
export type Result<Data, Errors = {}, Kinds extends FailureKind = FailureKind> = Success<Data> | Failure<Errors, Kinds>;

/** Any failure's details, before the types narrow them. */
export type AnyError = RequestError & { readonly data?: unknown };

/** The runtime's part of {@link Success}. */
export function success(data: unknown, status: SuccessStatus | "other", code: number, headers: ReadonlyHeaders, trace?: Trace): Success<unknown> {
  // Looked up when asked for: a body nobody has read yet comes later
  return { ok: true, data, status, code, headers, get transport() { return trace?.transport; } } satisfies Omit<Success<unknown>, typeof RESULT> as Success<unknown>;
}

/** The runtime's part of {@link Failure}. */
export function failure(error: AnyError): Failure {
  const result: Omit<Failure, typeof RESULT | "match"> & { readonly match: (handlers: object) => unknown } = {
    ok: false,
    error,
    match: (handlers) => run(error, handlers),
  };
  return result as Failure;
}

function run(error: AnyError, handlers: object): unknown {
  const keys = error.kind === "http" ? [...(error.status === "other" ? [] : [error.status]), error.class, "http", "_"] : [error.kind, "_"];
  const key = keys.find((one) => Object.hasOwn(handlers, one) && one !== "other");
  const handler: unknown = key === undefined ? undefined : Reflect.get(handlers, key);
  if (typeof handler !== "function") throw new TypeError(`match() has no handler for this failure (${error.kind}): ${error.message}`);
  return handler(error);
}
