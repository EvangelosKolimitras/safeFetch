/**
 * Requests described once and sent from anywhere: what each takes, what it
 * answers, and what its errors look like. `@osofos/safefetch-openapi` writes them
 * from an OpenAPI document, and you can write them by hand.
 *
 * @example
 * ```ts
 * import { createClient } from "@osofos/safefetch";
 * import { array, number, object, string } from "@osofos/safefetch/check";
 * import { endpoint, inputOf } from "@osofos/safefetch/endpoint";
 *
 * const User = object({ id: number, name: string });
 * const getUser = endpoint("GET /users/:id", { schema: User });
 * const createUser = endpoint("POST /users", {
 *   input: inputOf<{ readonly json: { readonly name: string } }>(),
 *   schema: User,
 *   errors: { 422: object({ fields: array(string) }) },
 * });
 *
 * const api = createClient({ baseUrl: "/api" });
 * const user = await getUser(api, { params: { id: 1 } });
 * const made = await createUser(api, { json: { name: "Ada" }, timeout: "5s" });
 * ```
 *
 * @module
 */
import type { Auth } from "./auth.ts";
import type { Client, GivenClient, Homes, Merged } from "./client.ts";
import type { Duration } from "./duration.ts";
import type { HeadersOf } from "./headers.ts";
import type { Progress } from "./hooks.ts";
import type { HttpMethod, Route } from "./method.ts";
import type { AnswerOptions, CheckedErrors, CustomOf, DownloadFault, ErrorSchemas, Or, ReadAs, ResultOf, RetryFault, RuntimeOf, SendOptions, ShareFault, TimeoutFault } from "./options.ts";
import type { ParamsOf, PathFault } from "./path.ts";
import type { IdempotencyKey } from "./retry.ts";
import type { Schema } from "./schema.ts";
import type { ParamValue, SearchValue } from "./url.ts";
import type { Wrong } from "./wrong.ts";

/** What a request can take: the parts of it that differ from call to call. */
export interface EndpointInput {
  readonly params?: Readonly<Record<string, ParamValue>>;
  /** Values that aren't plain or a list need a {@link SearchStyle}. */
  readonly search?: object;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  /** Sent as JSON. */
  readonly json?: unknown;
  /** Sent as it is. */
  readonly body?: BodyInit;
  /** Sent as a form, the way {@link EndpointSpec.form} says. */
  readonly form?: object;
  /** For work that must be done once. */
  readonly idempotencyKey?: IdempotencyKey;
}

declare const INPUT: unique symbol;
/** Says what an endpoint takes. There is nothing in it at run time: from {@link inputOf}. */
export interface InputOf<I extends EndpointInput> {
  readonly [INPUT]: I;
}

/**
 * What an endpoint takes, for its `input`: `inputOf<{ readonly json: NewUser
 * }>()`.
 *
 * @example
 * ```ts
 * const createUser = endpoint("POST /users", {
 *   input: inputOf<{ readonly json: { readonly name: string } }>(),
 *   schema: User,
 * });
 * ```
 */
export function inputOf<const I extends EndpointInput>(): InputOf<I> {
  return {} as InputOf<I>;
}

/**
 * How a value of `search` is written that isn't simply `key=value`, or a
 * list that repeats its key: a list as one text, an object as JSON, or
 * either in brackets, `key[name]=value` and `key[0]=value`.
 */
export type SearchStyle = "comma" | "space" | "pipe" | "json" | "brackets";

/** How a form is sent; with `"brackets"`, URL-encoded with lists and objects in brackets. */
export type FormStyle = "multipart" | "urlencoded" | "brackets";

/** What holds for every call of an endpoint. */
export interface EndpointSpec {
  /** What it takes, from {@link inputOf}. Left out, only the path's parameters. */
  readonly input?: InputOf<EndpointInput>;
  /** What the answer has to be. */
  readonly schema?: unknown;
  /** What the server says with a status. */
  readonly errors?: unknown;
  /** Read the answer as something other than JSON. */
  readonly as?: ReadAs;
  /** Sent each time. */
  readonly headers?: Readonly<Record<string, string>>;
  /** How to write each value of `search` that isn't plain. */
  readonly search?: Readonly<Record<string, SearchStyle>>;
  /** How to send a `form`: `"multipart"` when left out. */
  readonly form?: FormStyle;
}

type MethodIn<R> = R extends `${infer M extends HttpMethod} ${string}` ? M : never;
type PathIn<R> = R extends `${string} ${infer Path}` ? Path : never;
type InputIn<R, S> = S extends { readonly input: InputOf<infer I> } ? I : ParamsOf<PathIn<R>> extends { readonly params: infer P } ? { readonly params: P } : {};
type AnswerIn<S> = { readonly [K in keyof S & ("schema" | "errors" | "as")]: S[K] };

/** The settings that were given: one that wasn't is inferred as `never`. */
type Given<All> = { readonly [K in keyof All as [All[K]] extends [never] ? never : K]: All[K] };

/**
 * How to send one request. Each setting that decides how the request can fail
 * has a type of its own, and `input` none: so TypeScript finds a misspelled
 * key deep in `json`, which it doesn't in what it infers.
 */
interface Settings<Full, Signal, Timeout, Total, Retry, Key, Credentials, Headers, Custom extends string>
  extends Pick<SendOptions, "cache" | "credentials" | "fetch" | "insecure" | "integrity" | "keepalive" | "mode" | "priority" | "redirect" | "referrer" | "referrerPolicy"> {
  /** Aborts the request. For a time limit use `timeout`. */
  readonly signal?: Signal;
  /** The longest one try may take, body and all: `"30s"` when left out, `false` for no limit. */
  readonly timeout?: Timeout & Or<TimeoutFault<Timeout>, unknown>;
  /** The longest all tries and the time between them may take. No limit when left out. */
  readonly totalTimeout?: Total & Or<TimeoutFault<Total>, unknown>;
  /** How many times to send the request again. What could do its work twice needs an `idempotencyKey` for it. */
  readonly retry?: Retry & Or<RetryFault<Full, Retry>, unknown>;
  /** Sent as `Idempotency-Key`, so a server that gets the request twice does it once. From `idempotencyKey()`. */
  readonly idempotencyKey?: Key;
  /** Who sends the request; `false` sends it without the client's. */
  readonly auth?: Credentials;
  /** More headers. */
  readonly headers?: Headers & HeadersOf<Headers, Custom | CustomOf<Full>, RuntimeOf<Full>>;
  /** Called as the answer arrives. */
  readonly onDownload?: ((progress: Progress) => void) & Or<DownloadFault<{}, Full>, unknown>;
  /** Send it once when several are the same at the same time. */
  readonly dedupe?: boolean & Or<ShareFault<Full, true>, unknown>;
  /** Answer from memory when the same one was answered no longer ago than this. */
  readonly cacheFor?: (Duration | false) & Or<ShareFault<Full, true>, unknown>;
}

type Elsewhere<R, D> = [PathFault<PathIn<R>, Homes<D>>] extends [never] ? unknown : PathFault<PathIn<R>, Homes<D>>;
type HeaderNames<I> = I extends { readonly headers?: infer H } ? keyof H & string : never;

/** A request that is described, from {@link endpoint}: call it with a client and what it takes. */
export interface Endpoint<R extends Route, I, A> {
  /** Its method and path, such as for a mock: `mock.on(getUser.route)`. */
  readonly route: R;
  <
    const D extends GivenClient,
    const Signal extends AbortSignal | null | undefined = never, const Timeout extends Duration | false = never, const Total extends Duration | false = never,
    const Retry extends number | false = never, const Key extends IdempotencyKey = never, const Credentials extends Auth | false = never,
    const Headers extends SendOptions["headers"] = {},
  >(
    api: Client<D> & Elsewhere<R, D>,
    ...options: Options<I, Settings<Asked<R, I, A, D, Signal, Timeout, Total, Key, Credentials>, Signal, Timeout, Total, Retry, Key, Credentials, Headers, HeaderNames<I>>>
  ): Promise<ResultOf<Asked<R, I, A, D, Signal, Timeout, Total, Key, Credentials>>>;
}
type Options<I, S> = {} extends I ? [options?: I & S] : [options: I & S];
type Asked<R, I, A, D, Signal, Timeout, Total, Key, Credentials> =
  Merged<D, A & Pick<I, keyof I & "body"> & Given<{ signal: Signal; timeout: Timeout; totalTimeout: Total; idempotencyKey: Key; auth: Credentials }>, MethodIn<R>>;

type CheckedSpec<R, S> = {
  readonly [K in keyof S]:
    K extends "input" | "schema" | "headers" | "search" | "form" ? unknown
    : K extends "errors" ? CheckedErrors<S[K]>
    : K extends "as" ? S extends { readonly schema: unknown } ? Wrong<"a schema is for JSON: leave out schema or as"> : MethodIn<R> extends "HEAD" ? Wrong<"the answer to HEAD has no body: leave out as"> : unknown
    : Wrong<"an endpoint has no such option: give it with each call">;
};

/**
 * Describe a request.
 *
 * @example
 * ```ts
 * const getUser = endpoint("GET /users/:id", { schema: User });
 *
 * const user = await getUser(api, { params: { id: 1 } });
 * ```
 */
export function endpoint<const R extends Route, const S extends EndpointSpec, const Of extends Schema<unknown>, const E extends ErrorSchemas>(
  route: R, spec?: S & AnswerOptions<Of, E> & CheckedSpec<R, S>,
): Endpoint<R, InputIn<R, S>, AnswerIn<S>>;
export function endpoint(route: Route, spec: EndpointSpec & AnswerOptions = {}): Endpoint<Route, EndpointInput, {}> {
  const space = route.indexOf(" ");
  const method = route.slice(0, space) as HttpMethod, path = route.slice(space + 1);
  const { input: _, headers: fixed, search: styles = {}, form: style = "multipart", ...answer } = spec;
  const call = (api: Client, { search, form, headers, ...options }: EndpointInput = {}): Promise<unknown> => {
    // Its types were checked at the call
    const { request } = api as unknown as { readonly request: (path: string, options: object) => Promise<unknown> };
    return request(path, {
      ...options, ...answer, method,
      ...((fixed ?? headers) !== undefined && { headers: { ...fixed, ...headers } }),
      ...(search !== undefined && { search: written(search, styles) }),
      ...(form !== undefined && { body: formOf(form, style) }),
    });
  };
  return Object.assign(call, { route }) as unknown as Endpoint<Route, EndpointInput, {}>;
}

const isPlain = (value: unknown): value is object => typeof value === "object" && value !== null && !(value instanceof Blob);
const SEPARATORS = { comma: ",", space: " ", pipe: "|" };

/** `search` as text, lists and nothing else. */
function written(search: object, styles: Readonly<Record<string, SearchStyle>>): Readonly<Record<string, SearchValue>> {
  return Object.fromEntries((Object.entries(search) as [string, unknown][]).flatMap(([key, value]): (readonly [string, SearchValue])[] => {
    const style = Object.hasOwn(styles, key) ? styles[key] : undefined;
    if (value === undefined) return [];
    if (style === "brackets") return [...bracketed(key, value)].map(([name, one]) => [name, textOf(one)]);
    if (style === "json") return [[key, JSON.stringify(value)]];
    return [[key, style !== undefined && Array.isArray(value) ? value.join(SEPARATORS[style]) : value as SearchValue]];
  }));
}

/** `{ a: { b: [1] } }` as `a[b][0]`, and what is there. */
function* bracketed(key: string, value: unknown): Generator<readonly [string, unknown]> {
  if (value === undefined) return;
  if (!isPlain(value)) return void (yield [key, value]);
  for (const [name, one] of Object.entries(value)) yield* bracketed(`${key}[${name}]`, one);
}

/** `null` as nothing, and what isn't text as JSON writes it. */
const textOf = (value: unknown): string => (typeof value === "string" ? value : value === null || value === undefined ? "" : JSON.stringify(value));

function formOf(form: object, style: FormStyle): FormData | URLSearchParams {
  const data = style === "multipart" ? new FormData() : new URLSearchParams();
  const add = (key: string, value: unknown): void => {
    if (value === undefined) return;
    if (data instanceof FormData && value instanceof Blob) return data.append(key, value);
    // As text: a part with a type of its own has a file name too, and servers take it for a file
    data.append(key, textOf(value));
  };
  for (const [key, value] of Object.entries(form) as [string, unknown][]) {
    if (style === "brackets") for (const [name, one] of bracketed(key, value)) add(name, one);
    else for (const one of Array.isArray(value) ? value as readonly unknown[] : [value]) add(key, one);
  }
  return data;
}
