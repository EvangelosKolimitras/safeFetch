import type { AuthReason } from "./auth.ts";
import type { Challenge } from "./challenge.ts";
import type { FailureClass, FailureStatus, StatusClass, StatusName } from "./status.ts";
import type { HttpMethod } from "./method.ts";
import type { HeaderName } from "./tables/headers.ts";
import type { Transport } from "./transport.ts";
import type { Wrong } from "./wrong.ts";

/** What was sent, safe to log: the values in the URL's query are taken out. */
export interface SentRequest {
  readonly method: HttpMethod;
  readonly url: string;
}

/** What every failure has. */
export interface FailureInfo {
  /** What happened, for a log. Not for the people who use your app: write those yourself. */
  readonly message: string;
  /** What was sent, safe to log. */
  readonly request: SentRequest;
  /** How many times the request was sent; 0 when it couldn't be, or a cached answer was used. */
  readonly attempts: number;
}

/** Why a request can't be sent as written. */
export type InvalidReason =
  /** The URL isn't one, or not one `fetch()` can open. */
  | "invalid-url"
  /** A user name or password in the URL, which ends up in logs. */
  | "credentials-in-url"
  /** `http://` to somewhere other than this machine or the page's own origin, without `insecure: true`. */
  | "insecure-url"
  /** A client was given a URL outside its `baseUrl` and `origins`: a server could be made to ask its own network for things. */
  | "origin-not-allowed"
  /** A parameter of the path is missing, empty, or not in the path. */
  | "invalid-param"
  /** A `.` or `..` that would lead to another path than the one you wrote. */
  | "path-traversal"
  /** The URL has a `?` already, next to `search`: both could set the same key. */
  | "duplicate-search"
  /** A line break in a header's value: whoever wrote it could add headers of their own. */
  | "header-injection"
  /** A header name or value HTTP doesn't allow. */
  | "invalid-header"
  /** `json` can't be written as JSON: a circular object, a `BigInt`. */
  | "unserializable-json"
  /** `timeout`, `totalTimeout`, `idleTimeout` or `cacheFor` isn't a duration such as `"30s"`, or is longer than a timer can be. */
  | "invalid-timeout"
  /** `fetch()` refuses another option, or a pair of them. */
  | "invalid-option";

/** The request can't be sent as written: nothing left your app. */
export interface InvalidRequest extends FailureInfo {
  readonly kind: "invalid-request";
  /** What is wrong with it. */
  readonly reason: InvalidReason;
  /** What was thrown, if anything was and it holds no secret. */
  readonly cause: unknown;
}

/**
 * No answer, or one that broke off: no connection, an unknown host, a bad
 * certificate, CORS, a content security policy, an ad blocker. Browsers
 * don't say which, so safeFetch can't either.
 */
export interface NetworkFailure extends FailureInfo {
  readonly kind: "network";
  /** The browser says there is no connection at all. `false` doesn't mean that there is one. */
  readonly offline: boolean;
  /** What was thrown. */
  readonly cause: unknown;
}

/** The time ran out. */
export interface TimeoutFailure extends FailureInfo {
  readonly kind: "timeout";
  /**
   * Which limit it was: `timeout`, `totalTimeout`, a `signal` from
   * `AbortSignal.timeout()`, or `"idle"`: nothing came for a stream's
   * `idleTimeout`, or an upload stood still.
   */
  readonly limit: "attempt" | "total" | "idle" | "signal";
}

/** Your `signal` was aborted. */
export interface AbortedFailure extends FailureInfo {
  readonly kind: "aborted";
  /** What `abort(reason)` was called with; a `DOMException` when it was nothing. */
  readonly reason: unknown;
}

/** The answer should be JSON and isn't: often a proxy's or a login's HTML page. */
export interface ParseFailure extends FailureInfo {
  readonly kind: "parse";
  /** The answer's status code. */
  readonly code: number;
  readonly contentType: string | null;
  /** The text that isn't JSON. */
  readonly text: string;
}

/** There were no credentials to send, or no new ones after the server refused the old: ask for a login. */
export interface AuthFailure extends FailureInfo {
  readonly kind: "auth";
  /** What went wrong with the credentials. */
  readonly reason: AuthReason;
  /** What was thrown, or the failure `refresh()` gave. */
  readonly cause: unknown;
}

/** One thing wrong with a value, and where in it: `["address", "city"]`. */
export interface Issue {
  readonly message: string;
  /** The keys that lead to it, empty for the value itself. */
  readonly path: readonly PropertyKey[];
}

/** The answer is JSON, and not what the schema says it is. */
export interface InvalidData extends FailureInfo {
  readonly kind: "invalid-data";
  /** The answer's status code. */
  readonly code: number;
  /** What is wrong with it. */
  readonly issues: readonly Issue[];
  /** The JSON as it came. */
  readonly value: unknown;
}

interface HttpInfo extends FailureInfo {
  readonly kind: "http";
  /** The answer's headers. Another origin has to expose most of them. */
  readonly headers: ReadonlyHeaders;
  /**
   * The version of HTTP it came with, such as `"h3"`. Only browsers say it,
   * and of another origin only if it sends `Timing-Allow-Origin`; otherwise,
   * and for an answer from a cache, it is `undefined`.
   */
  readonly transport: Transport | undefined;
  /** The answer's text; empty if it broke off. */
  readonly body: string;
}

/** The server answered with a status that isn't a success. */
export interface HttpFailure<S extends FailureStatus = FailureStatus> extends HttpInfo {
  readonly status: S;
  /** The status as a plain number. */
  readonly code: S;
  readonly class: StatusClass<S>;
  readonly name: StatusName<S>;
}

/** A status nobody is known to use. Its class still says whose fault it is. */
export interface OtherHttpFailure<C extends FailureClass = FailureClass> extends HttpInfo {
  readonly status: "other";
  /** The status as a plain number. */
  readonly code: number;
  readonly class: C;
  readonly name: undefined;
}

/** A 413, 429 or 503, which may say when to try again. */
export interface RetryInfo {
  /** Milliseconds to wait, from `Retry-After`. */
  readonly retryAfter: number | undefined;
}
/** A 405, which says what is allowed. */
export interface AllowInfo {
  /** From `Allow`. */
  readonly allow: readonly (HttpMethod | (string & {}))[] | undefined;
}
/** A 401, which says how to authenticate. */
export interface ChallengeInfo {
  /** From `WWW-Authenticate`: every way the server accepts. */
  readonly challenges: readonly Challenge[] | undefined;
}

/** Headers to read, not to change. */
export interface ReadonlyHeaders extends Pick<Headers, "has" | "forEach" | "entries" | "keys" | "values"> {
  /**
   * A header's value; `null` when it isn't there, or when another origin
   * doesn't expose it.
   */
  get<const Name extends string>(name: (Name & (Lowercase<Name> extends "set-cookie" ? Wrong<"browsers hide Set-Cookie: on a server, use as: \"response\" and headers.getSetCookie()"> : unknown)) | HeaderName): string | null;
}
