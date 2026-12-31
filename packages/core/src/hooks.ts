import type { ReadonlyHeaders, SentRequest } from "./errors.ts";
import type { RequestError } from "./result.ts";

/** One try of a request. */
export interface AttemptInfo {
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

/** What answers in place of `fetch()` in a test: `mockFetch()` from `safefetch/testing` makes one. */
export interface Mock {
  /** Where relative URLs belong when there is no page. */
  readonly origin: string;
  /** @internal */
  readonly answer: (request: Request, control: MockControl) => Promise<Response>;
}

/** What sends the requests: `fetch()`, one like it, or a {@link Mock}. */
export type Fetcher = ((request: Request) => Promise<Response>) | Mock;
