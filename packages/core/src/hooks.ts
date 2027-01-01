import type { ReadonlyHeaders, SentRequest } from "./errors.ts";
import type { HttpMethod } from "./method.ts";
import type { RequestError } from "./result.ts";

/** One try of a request. */
export interface AttemptInfo {
  /** What is sent, safe to log. */
  readonly request: SentRequest;
  /** 1 for the first try. */
  readonly attempt: number;
}

/**
 * Called as requests go on, for logs and measurements. They only watch: what
 * they return is ignored, and one that throws is a bug that makes the request
 * reject.
 */
export interface Hooks {
  /** Before each try. */
  readonly onRequest?: ((info: AttemptInfo) => void) | undefined;
  /** When an answer's status and headers are there, whatever they say. */
  readonly onResponse?: ((info: AttemptInfo & { readonly code: number; readonly headers: ReadonlyHeaders; /** How long it took. */ readonly ms: number }) => void) | undefined;
  /** Before waiting to try again. */
  readonly onRetry?: ((info: AttemptInfo & { readonly why: string; /** How long until the next try. */ readonly ms: number }) => void) | undefined;
  /** For every failure a request ends with, handled or not. */
  readonly onError?: ((error: RequestError) => void) | undefined;
}

/** What a mock may do besides answering. */
export interface MockControl {
  /** The path of the client's `baseUrl`. */
  readonly basePath: string;
  /** End the request as if its time had run out. */
  readonly expire: () => void;
  /** Say what is wrong with the test: the request then rejects with it. */
  readonly bug: (error: Error) => void;
}

/** What answers in place of `fetch()` in a test: `mockFetch()` from `@osofos/safefetch/testing` makes one. */
export interface Mock {
  /** Where relative URLs belong when there is no page. */
  readonly origin: string;
  /** @internal */
  readonly answer: (request: Request, control: MockControl) => Promise<Response>;
}

/** How far a body is, in bytes. */
export interface Progress {
  readonly loaded: number;
  /** How many there will be; `undefined` when nobody says. */
  readonly total: number | undefined;
}

/** What a {@link Carrier} sends. */
export interface Carried {
  readonly url: URL;
  readonly method: HttpMethod;
  readonly headers: Headers;
  readonly body: BodyInit | undefined;
  /** Aborts when the time runs out, or your own `signal` does. */
  readonly signal: AbortSignal;
  /** The options that only `fetch()` knows. */
  readonly options: object;
  /** Some of it is on its way: the time starts again. */
  readonly moved: () => void;
  /** Something of yours threw: the request then rejects with it. */
  readonly bug: (error: unknown) => void;
}

/** Sends a body and says how far it is, which `fetch()` can't: `withProgress()` from `@osofos/safefetch/upload` makes one. */
export interface Carrier {
  /** @internal */
  readonly carry: (sent: Carried) => Promise<Response>;
  /** @internal */
  readonly refuses: (sent: Pick<Carried, "body" | "options">) => string | undefined;
}

/** What sends the requests: `fetch()`, one like it, a {@link Mock} or a {@link Carrier}. */
export type Fetcher = ((request: Request) => Promise<Response>) | Mock | Carrier;
