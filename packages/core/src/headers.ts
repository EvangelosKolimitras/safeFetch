import type { AuthScheme } from "./tables/auth-schemes.ts";
import type { ForbiddenHeader, RequestHeader, ResponseOnlyHeader } from "./tables/headers.ts";
import type { Wrong } from "./wrong.ts";

/** Headers that say where one message ends and the next begins. Set by hand, they let two servers read one request as two. */
type FramingHeader = "Connection" | "Content-Length" | "Expect" | "Keep-Alive" | "TE" | "Trailer" | "Transfer-Encoding" | "Upgrade";
/** What a browser drops and a server may send. */
export type ServerHeader = Exclude<ForbiddenHeader, FramingHeader | "Set-Cookie">;

type LineBreak = "\r" | "\n" | "\0";

type NameFault<Name extends string, Custom extends string, Runtime> =
  Name extends Lowercase<RequestHeader> | Lowercase<Custom> ? never
  : Name extends Lowercase<FramingHeader> ? Wrong<"fetch() sets this header itself">
  : Name extends Lowercase<ForbiddenHeader> | `sec-${string}` | `proxy-${string}`
    ? Runtime extends "server" ? Name extends "set-cookie" ? Wrong<"servers send this header, not clients"> : never : Wrong<"browsers drop this header without a word: on a server, say runtime: \"server\"">
  : Name extends Lowercase<ResponseOnlyHeader> ? Wrong<"servers send this header, not clients">
  : Name extends `x-${string}` ? never
  : Wrong<"there is no such header: check the spelling, start its name with X-, or add it to the client's customHeaders">;

type MediaType = `${string}/${string}`;
type Tag = `"${string}"` | `W/"${string}"`;
type CacheDirective = "no-cache" | "no-store" | "no-transform" | "only-if-cached" | "max-stale" | `${"max-age" | "max-stale" | "min-fresh" | "stale-if-error"}=${number}`;

/** What the value of some headers has to look like. */
interface Values {
  readonly accept: MediaType;
  readonly "content-type": MediaType;
  readonly authorization: `${AuthScheme} ${string}`;
  readonly "cache-control": CacheDirective | `${CacheDirective},${string}`;
  readonly range: `${string}=${string}-${string}`;
  readonly "if-match": Tag | `${Tag},${string}` | "*";
  readonly "if-none-match": Tag | `${Tag},${string}` | "*";
}

/** A value known only at run time can't be judged. */
type ValueFault<Name extends string, Value> =
  string extends Value ? never
  : Value extends `${string}${LineBreak}${string}` ? Wrong<"a line break would let this value add headers of its own">
  : Name extends keyof Values ? Value extends Values[Name] ? never : Wrong<`the value of this header looks like ${Examples[Name]}`> : never;

interface Examples {
  readonly accept: "application/json";
  readonly "content-type": "application/json";
  readonly authorization: "Bearer <token>";
  readonly "cache-control": "no-store or max-age=60";
  readonly range: "bytes=0-99";
  readonly "if-match": "\"<etag>\", with its quotes";
  readonly "if-none-match": "\"<etag>\", with its quotes";
}

type HeaderFault<K, V, Custom extends string, Runtime> =
  K extends string
    ? [NameFault<Lowercase<K>, Custom, Runtime>] extends [never] ? ValueFault<Lowercase<K>, V> : NameFault<Lowercase<K>, Custom, Runtime>
    : Wrong<"a header's name is a string">;

/** Request headers, with a message in place of the value of one that can't be sent. */
export type HeadersOf<H, Custom extends string = never, Runtime = "browser"> = {
  readonly [K in keyof H]: [HeaderFault<K, H[K], Custom, Runtime>] extends [never] ? H[K] : HeaderFault<K, H[K], Custom, Runtime>;
};
