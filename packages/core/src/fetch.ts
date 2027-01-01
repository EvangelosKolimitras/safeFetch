import type { AnswerOptions, BareUrl, Checked, CheckedUrl, ErrorSchemas, GivenOptions, RequestOptions, ResultOf } from "./options.ts";
import type { ParamsOf } from "./path.ts";
import type { Failure, Success } from "./result.ts";
import type { Schema } from "./schema.ts";
import { send } from "./send.ts";

/**
 * `fetch()` where every way to fail is a value: the promise gives a result to
 * check, and never rejects because of the request. Only a bug in your own
 * schema makes it reject.
 *
 * @example
 * ```ts
 * import { safeFetch } from "@osofos/safefetch";
 * import { number, object, string } from "@osofos/safefetch/check";
 *
 * const User = object({ id: number, name: string });
 *
 * const user = await safeFetch("/api/users/:id", { params: { id: 1 }, schema: User });
 * if (user.ok) console.log(user.data.name);
 * else console.error(user.match({ 404: () => "No such user", _: (e) => e.message }));
 * ```
 *
 * @param url - Where to send the request
 * @param options - What to send, how to read the answer, and what the server says when it fails
 */
export function safeFetch<const Url extends string>(url: (Url & BareUrl<Url, {}>) | URL): Promise<ResultOf<{}>>;
export function safeFetch<const Url extends string, const O extends GivenOptions, const S extends Schema<unknown>, const E extends ErrorSchemas>(
  url: (Url & CheckedUrl<Url, O>) | URL,
  options: O & AnswerOptions<S, E> & ParamsOf<Url> & Checked<O, Url>,
): Promise<ResultOf<O>>;
export function safeFetch(url: string | URL, options: RequestOptions = {}): Promise<Success<unknown> | Failure> {
  return send(url, options);
}
