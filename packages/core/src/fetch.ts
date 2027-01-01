import type { Send } from "./client.ts";
import type { HttpMethod } from "./method.ts";
import type { AnswerOptions, BareUrl, Checked, CheckedUrl, ErrorSchemas, GivenOptions, RequestOptions, ResultOf } from "./options.ts";
import type { ParamsOf } from "./path.ts";
import type { Failure, Success } from "./result.ts";
import type { Schema } from "./schema.ts";
import { send } from "./send.ts";

function fetchOnce<const Url extends string>(url: (Url & BareUrl<Url, {}>) | URL): Promise<ResultOf<{}>>;
function fetchOnce<const Url extends string, const O extends GivenOptions, const S extends Schema<unknown>, const E extends ErrorSchemas>(
  url: (Url & CheckedUrl<Url, O>) | URL,
  options: O & AnswerOptions<S, E> & ParamsOf<Url> & Checked<O, Url>,
): Promise<ResultOf<O>>;
function fetchOnce(url: string | URL, options: RequestOptions = {}): Promise<Success<unknown> | Failure> {
  return send(url, options);
}

/** The same request with one method. The types are the client's: each method has the options it can take. */
function shortcut<M extends HttpMethod>(method: M): Send<{}, M> {
  // One function behind the overloads of Send, which say what each method's options may be
  return ((url: string | URL, options: RequestOptions = {}) => send(url, { ...options, method })) as Send<{}, M>;
}

/** What `safeFetch` has besides the call: one function for each method, typed as the client's are. */
interface Shortcuts {
  /**
   * Read something: the same as `safeFetch(url, { method: "GET", ... })`.
   *
   * @example
   * ```ts
   * const user = await safeFetch.get("/api/users/:id", { params: { id: 1 }, schema: User });
   * ```
   */
  readonly get: Send<{}, "GET">;
  /**
   * Ask whether something is there, and for its headers: the same as `safeFetch(url, { method: "HEAD", ... })`.
   *
   * @example
   * ```ts
   * const there = await safeFetch.head("/api/users/:id", { params: { id: 1 } });
   * ```
   */
  readonly head: Send<{}, "HEAD">;
  /**
   * Make something: the same as `safeFetch(url, { method: "POST", ... })`.
   *
   * @example
   * ```ts
   * const made = await safeFetch.post("/api/users", { json: { name: "Ada" }, schema: User });
   * ```
   */
  readonly post: Send<{}, "POST">;
  /**
   * Put something in place, whole: the same as `safeFetch(url, { method: "PUT", ... })`.
   *
   * @example
   * ```ts
   * const whole = await safeFetch.put("/api/users/:id", { params: { id: 1 }, json: user, schema: User });
   * ```
   */
  readonly put: Send<{}, "PUT">;
  /**
   * Change a part of something: the same as `safeFetch(url, { method: "PATCH", ... })`.
   *
   * @example
   * ```ts
   * const part = await safeFetch.patch("/api/users/:id", { params: { id: 1 }, json: { name: "Grace" } });
   * ```
   */
  readonly patch: Send<{}, "PATCH">;
  /**
   * Take something away: the same as `safeFetch(url, { method: "DELETE", ... })`.
   *
   * @example
   * ```ts
   * const gone = await safeFetch.delete("/api/users/:id", { params: { id: 1 }, as: "none" });
   * ```
   */
  readonly delete: Send<{}, "DELETE">;
  /**
   * Read something with a question too long for a URL, sent as the body: the same as `safeFetch(url, { method: "QUERY", ... })`.
   *
   * @example
   * ```ts
   * const found = await safeFetch.query("/api/users", { json: { where: { name: "Ada" } }, schema: array(User) });
   * ```
   */
  readonly query: Send<{}, "QUERY">;
}

/**
 * `fetch()` where every way to fail is a value: the promise gives a result to
 * check, and never rejects because of the request. Only a bug in your own
 * schema makes it reject.
 *
 * Each method has a shortcut: `safeFetch.get`, `safeFetch.head`, `safeFetch.post`,
 * `safeFetch.put`, `safeFetch.patch`, `safeFetch.delete` and `safeFetch.query`.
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
 *
 * const made = await safeFetch.post("/api/users", { json: { name: "Ada" }, schema: User });
 * if (!made.ok) console.error(made.error.message);
 * ```
 *
 * @param url - Where to send the request
 * @param options - What to send, how to read the answer, and what the server says when it fails
 */
export const safeFetch: typeof fetchOnce & Shortcuts = /*#__PURE__*/ Object.assign(fetchOnce, {
  get: shortcut("GET"),
  head: shortcut("HEAD"),
  post: shortcut("POST"),
  put: shortcut("PUT"),
  patch: shortcut("PATCH"),
  delete: shortcut("DELETE"),
  query: shortcut("QUERY"),
});
