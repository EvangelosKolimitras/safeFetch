import type { Hooks } from "./hooks.ts";
import type { HttpMethod } from "./method.ts";
import type { AnswerOptions, Checked, CheckedUrl, ErrorSchemas, GivenOptions, IsFallback, MethodFault, RequestOptions, ResultOf, SendOptions } from "./options.ts";
import type { CheckedStream, EventSchemas, GivenNdjson, GivenSse, NdjsonOptions, SseOptions, StreamFault, StreamOf, StreamOptions } from "./stream-options.ts";
import { openStream } from "./stream.ts";
import type { ParamNames, ParamsOf, PathFault, UrlFault } from "./path.ts";
import type { HeadersOf } from "./headers.ts";
import type { Schema } from "./schema.ts";
import { send, type FullRequest } from "./send.ts";
import { ANY, Shared } from "./share.ts";
import { resolveUrl, type ParamValue } from "./url.ts";
import type { Wrong } from "./wrong.ts";

/** What a client sends with every request, and what holds for all of them. */
interface ClientDefaults extends Omit<SendOptions, "method" | "json" | "body" | "as" | "params" | "search" | "signal" | "idempotencyKey" | "onDownload">, Hooks {
  /** What every path is added to: `"/api"` or `"https://api.example.com/v1"`. */
  readonly baseUrl: string;
  /** Other servers this client may send requests to, by their full URL. Its `headers` and `auth` don't go there. */
  readonly origins?: readonly string[];
  /** Names of headers of your own that don't start with `X-`. */
  readonly customHeaders?: readonly string[];
}

/** What {@link createClient} infers its options as. */
export type GivenClient = ClientDefaults & { readonly errors?: unknown };

/** What {@link createClient} takes. */
export interface ClientOptions extends ClientDefaults {
  /** What the API says with a status, for every request. One a request declares itself wins. */
  readonly errors?: ErrorSchemas;
}

type InsecureOf<D> = D extends { readonly insecure: infer I } ? I : false;

/** The client's options as given, with a message in place of each one that is wrong. */
export type CheckedClient<D> = {
  readonly [K in keyof D]:
    K extends "customHeaders" ? unknown
    : K extends "errors" ? Checked<D>[K]
    : K extends "baseUrl" ? D[K] extends string
      ? string extends D[K] ? D[K]
      : [UrlFault<D[K], InsecureOf<D>, true>] extends [never] ? D[K] extends `${"/" | "http://" | "https://"}${string}` ? D[K] : Wrong<"a baseUrl starts with / or https://"> : UrlFault<D[K], InsecureOf<D>, true>
      : D[K]
    : K extends "auth" ? D extends { readonly headers: infer H } ? "authorization" extends Lowercase<keyof H & string> ? Wrong<"auth sends Authorization: leave it out of headers"> : D[K] : D[K]
    : K extends "headers" ? HeadersOf<D[K], D extends { readonly customHeaders: readonly (infer Name extends string)[] } ? Name : never, D extends { readonly runtime: infer R } ? R : "browser">
    : K extends "retry" ? D[K]
    : K extends keyof ClientOptions ? K extends keyof Checked<D> ? K extends keyof SendOptions ? Checked<D>[K] : D[K] : never
    : Wrong<"there is no such option">;
};

type ErrorsIn<O> = O extends { readonly errors: infer E } ? E : {};
/** The keys of `errors`, `422` and `"422"` alike. */
type CodesOf<E> = keyof E | (keyof E extends infer K ? K extends number ? `${K}` : K extends `${infer N extends number}` ? N : never : never);
type Flat<T> = { [K in keyof T]: T[K] };

/** A request's options with the client's: the request's win, and `errors` are put together. */
export type Merged<D, O, M> = Flat<
  & { readonly [K in Exclude<keyof D, keyof O | "errors" | keyof Hooks>]: D[K] }
  & { readonly [K in Exclude<keyof O, "errors" | "method">]: O[K] }
  & { readonly method: M }
  & ("errors" extends keyof D | keyof O ? { readonly errors: Flat<{ readonly [K in Exclude<keyof ErrorsIn<D>, CodesOf<ErrorsIn<O>>>]: ErrorsIn<D>[K] } & ErrorsIn<O>> } : {})
>;

/** Where a client sends requests. */
export type Homes<D> = D extends { readonly baseUrl: infer B extends string } ? B | (D extends { readonly origins: readonly (infer Other extends string)[] } ? Other : never) : string;
/** The path as given, or what is wrong with it. What is wrong with the method is said here too: there is no option to say it at. */
type CheckedPath<Path extends string, D, O, M, Given = GivenOptions> =
  IsFallback<O, Given> extends true ? Path
  : [MethodFault<Merged<Omit<D, "errors">, O, M>>] extends [never]
    ? [PathFault<Path, Homes<D>>] extends [never] ? CheckedUrl<Path, Merged<D, O, M>> : PathFault<Path, Homes<D>>
    : MethodFault<Merged<Omit<D, "errors">, O, M>>;
type BarePath<Path extends string, D, M> =
  ParamsOf<Path> extends { readonly params: unknown } ? Wrong<"this path has parameters: add params"> : CheckedPath<Path, D, {}, M>;

/** A request with a method of its own: the path, and options where they are needed. */
export interface Send<D, M extends HttpMethod> {
  <const Path extends string>(path: Path & BarePath<Path, D, M>): Promise<ResultOf<Merged<D, {}, M>>>;
  <const Path extends string, const O extends Omit<GivenOptions, "method">, const S extends Schema<unknown>, const E extends ErrorSchemas>(
    path: Path & CheckedPath<Path, D, O, M>,
    options: O & AnswerOptions<S, E> & ParamsOf<Path> & Checked<O, Path, Merged<D, O, M>> & { readonly method?: Wrong<"the function you call says the method"> },
  ): Promise<ResultOf<Merged<D, O, M>>>;
}

/** The same for a stream, with what is wrong between `schema` and `events`: neither can say it itself. */
type CheckedSource<Path extends string, D, O, M, Given> = [StreamFault<O>] extends [never] ? CheckedPath<Path, D, O, M, Given> : IsFallback<O, Given> extends true ? Path : StreamFault<O>;

/** Opens a stream: the path, and options where they are needed. */
export interface OpenStream<D, Kind extends "sse" | "ndjson", Given extends StreamOptions> {
  <const Path extends string>(path: Path & BarePath<Path, D, "GET">): AsyncIterable<StreamOf<Merged<D, {}, "GET">, Kind>>;
  <const Path extends string, const O extends Given, const S extends Schema<unknown>, const E extends ErrorSchemas, const V extends EventSchemas>(
    path: Path & CheckedSource<Path, D, Omit<O, "method">, MethodIn<O>, Omit<Given, "method">>,
    options: O & AnswerOptions<S, E> & (Kind extends "sse" ? { readonly events?: V } : {}) & ParamsOf<Path> & CheckedStream<O, Path, Merged<D, O, MethodIn<O>>, Kind, Given>,
  ): AsyncIterable<StreamOf<Merged<D, O, MethodIn<O>>, Kind>>;
}

type MethodIn<O> = O extends { readonly method: infer M } ? M : "GET";

/** Requests to one API, from {@link createClient}. */
export interface Client<D = ClientOptions> {
  /** Read something. */
  readonly get: Send<D, "GET">;
  /** Ask whether something is there, and for its headers. */
  readonly head: Send<D, "HEAD">;
  /** Make something, or have something done. */
  readonly post: Send<D, "POST">;
  /** Put something in place, whole. */
  readonly put: Send<D, "PUT">;
  /** Change a part of something. */
  readonly patch: Send<D, "PATCH">;
  /** Take something away. */
  readonly delete: Send<D, "DELETE">;
  /** Read something with a question too long for a URL, sent as the body ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008)). */
  readonly query: Send<D, "QUERY">;
  /** Ask what can be done here. */
  readonly options: Send<D, "OPTIONS">;
  /** Any other registered method, such as WebDAV's `PROPFIND`. */
  request<const Path extends string, const O extends GivenOptions & { readonly method: HttpMethod }, const S extends Schema<unknown>, const E extends ErrorSchemas>(
    path: Path & CheckedPath<Path, D, Omit<O, "method">, MethodIn<O>>,
    options: O & AnswerOptions<S, E> & ParamsOf<Path> & Checked<O, Path, Merged<D, O, MethodIn<O>>>,
  ): Promise<ResultOf<Merged<D, O, MethodIn<O>>>>;
  /**
   * Read messages as the server sends them (server-sent events). Each is a
   * result, and a failure is always the last. A `GET` or `QUERY` connects
   * again when the connection ends, and says what it had last; `break` ends
   * it, and so does a server that answers 204. Nothing is sent before you
   * read, and each loop opens a stream of its own.
   *
   * @example
   * ```ts
   * for await (const message of api.sse("/prices", { events: { price: Price, halt: Halt } })) {
   *   if (!message.ok) return message.match({ network: () => showOffline(), _: (e) => report(e.message) });
   *   if (message.event === "price") show(message.data.amount);
   *   else showHalted(message.data.reason);
   * }
   * ```
   */
  readonly sse: OpenStream<D, "sse", GivenSse>;
  /**
   * Read an answer that is one JSON value on each line, as the lines come.
   * Each is a result, and a failure is always the last. Nothing is sent
   * before you read, and each loop sends a request of its own.
   *
   * @example
   * ```ts
   * for await (const row of api.ndjson("/export", { schema: Row })) {
   *   if (!row.ok) return row.match({ 404: () => "Nothing to export", _: (e) => e.message });
   *   add(row.data);
   * }
   * ```
   */
  readonly ndjson: OpenStream<D, "ndjson", GivenNdjson>;
  /**
   * Forget the cached answers at a path and beneath it, or all of them. A
   * parameter without a value stands for any. What a `POST`, `PUT`, `PATCH`
   * or `DELETE` of this client is sent to is forgotten without asking.
   *
   * @example
   * ```ts
   * api.invalidate("/users");                  // the list, each user, and what is beneath them
   * api.invalidate("/users/:id", { id: 1 });   // one user
   * api.invalidate();                          // everything, such as after a logout
   * ```
   */
  invalidate<const Path extends string>(path?: Path & CachedPath<Path, D>, ...params: ParamsToForget<Path>): void;
}

type CachedPath<Path extends string, D> = [PathFault<Path, Homes<D>>] extends [never] ? Path : PathFault<Path, Homes<D>>;
type ParamsToForget<Path extends string> =
  string extends Path ? [params?: Readonly<Record<string, ParamValue>>]
  : [ParamNames<Path>] extends [never] ? [] : [params?: { readonly [Name in ParamNames<Path>]?: ParamValue }];

/**
 * A client for one API: where it is, what goes with every request, and what
 * its errors look like. Every request has the client's options, unless it
 * says something else.
 *
 * @example
 * ```ts
 * import { createClient } from "@osofos/safefetch";
 * import { array, number, object, string } from "@osofos/safefetch/check";
 *
 * const api = createClient({
 *   baseUrl: "https://api.example.com/v1",
 *   errors: { 422: object({ fields: array(string) }) },
 *   onError: (error) => console.error(error.message),
 * });
 *
 * const User = object({ id: number, name: string });
 * const user = await api.get("/users/:id", { params: { id: 1 }, schema: User });
 * ```
 */
export function createClient<const D extends GivenClient, const E extends ErrorSchemas>(defaults: D & { readonly errors?: E } & CheckedClient<D>): Client<D>;
export function createClient(defaults: ClientOptions): Client {
  const { headers: clientHeaders, auth: clientAuth, errors, customHeaders: _, ...rest } = defaults;
  const shared = new Shared();
  const fill = (options: RequestOptions | SseOptions | NdjsonOptions): FullRequest => {
    const { fetch: own = rest.fetch } = options;
    return {
      ...rest, ...options, clientHeaders, clientAuth, errors: { ...errors, ...options.errors }, shared,
      // What another `fetch` answers is its own
      mayShare: options.fetch === undefined,
      // An upload in a test is the mock's too
      ...(own !== undefined && { fetch: "carry" in own && rest.fetch !== undefined && "answer" in rest.fetch ? rest.fetch : own }),
    };
  };
  const request = (path: string, options: RequestOptions): Promise<unknown> => send(path, fill(options));
  const by = (method: HttpMethod) => (path: string, options: RequestOptions = {}): Promise<unknown> => request(path, { ...options, method });
  return {
    get: by("GET"), head: by("HEAD"), post: by("POST"), put: by("PUT"), patch: by("PATCH"), delete: by("DELETE"), query: by("QUERY"), options: by("OPTIONS"), request,
    sse: (path: string, options: SseOptions = {}) => openStream(path, fill(options), "sse"),
    ndjson: (path: string, options: NdjsonOptions = {}) => openStream(path, fill(options), "ndjson"),
    invalidate(path?: string, params: Readonly<Record<string, ParamValue | undefined>> = {}): void {
      if (path === undefined) return shared.forget();
      const names = [...(path.split(/[?#]/)[0] ?? "").matchAll(/\/:([^/]+)/g)].map(([, name = ""]) => name);
      const all = Object.fromEntries([...names, ...Object.keys(params)].map((name) => [name, params[name] ?? ANY]));
      const target = resolveUrl(path, { ...rest, params: all }, rest.fetch !== undefined && "answer" in rest.fetch ? rest.fetch.origin : undefined);
      // Not a request that failed but a mistake in the code: the old answers would stay
      if ("reason" in target) throw new TypeError(`invalidate(${JSON.stringify(path)}): ${target.why}`);
      shared.forget(target.url);
    },
  } as unknown as Client;
}
