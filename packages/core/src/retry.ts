import type { HttpMethod } from "./method.ts";
import { NOT_IDEMPOTENT } from "./tables/methods.ts";

/** How often a request is sent again when nobody says. */
const RETRIES = 2;
/** What another try may change: too slow, too much, or something between here and the server. */
const STATUSES: readonly number[] = [408, 429, 502, 503, 504];
/** Nobody waits longer than this for a retry: the failure says when to come back. */
const LONGEST = 30_000;

/** Whether an answer with this status is worth asking for again. */
export const isPassing = (code: number): boolean => STATUSES.includes(code);

/** How many times a request may be sent again. Without a key, never one that could do its work twice. */
export function retriesOf(method: HttpMethod, retry: number | false | undefined, hasKey: boolean, streams: boolean): number {
  // A stream is gone once it was sent
  if (streams) return 0;
  if (NOT_IDEMPOTENT.includes(method)) return hasKey ? retry || 0 : 0;
  return retry === undefined ? RETRIES : retry || 0;
}

/**
 * How long to wait before the next try; `undefined` for too long. `jitter`, a
 * random part from 0 to 1, keeps everyone who failed together from coming back together.
 */
export function delayOf(attempt: number, retryAfter: number | undefined, jitter: number): number | undefined {
  if (retryAfter !== undefined) return retryAfter <= LONGEST ? retryAfter : undefined;
  return Math.min(LONGEST, 300 * 2 ** (attempt - 1)) * (0.5 + jitter / 2);
}

declare const KEY: unique symbol;

/** A name for one piece of work, so a server that gets it twice does it once. */
export type IdempotencyKey = string & { readonly [KEY]: true };

/**
 * A key to send a `POST` or `PATCH` again with. Make it once for each thing
 * a person does, such as one click on "Pay", not once for each request.
 * Without a value it is random.
 *
 * @example
 * ```ts
 * const key = idempotencyKey(`order-${order.id}`);
 * await api.post("/payments", { json: payment, retry: 3, idempotencyKey: key });
 * ```
 */
export function idempotencyKey(value?: string): IdempotencyKey {
  // Not randomUUID(): pages on http:// don't have it
  return (value ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")) as IdempotencyKey;
}
