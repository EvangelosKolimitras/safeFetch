import type { ForbiddenHeader, RequestHeader, ResponseOnlyHeader } from "./tables/headers.ts";
import type { Wrong } from "./wrong.ts";

type LineBreak = "\r" | "\n" | "\0";

type NameFault<Name extends string> =
  Name extends Lowercase<RequestHeader> ? never
  : Name extends Lowercase<ForbiddenHeader> | `sec-${string}` | `proxy-${string}` ? Wrong<"browsers drop this header without a word">
  : Name extends Lowercase<ResponseOnlyHeader> ? Wrong<"servers send this header, not clients">
  : Name extends `x-${string}` ? never
  : Wrong<"there is no such header: check the spelling, or start its name with X-">;

type HeaderFault<K, V> =
  K extends string
    ? [NameFault<Lowercase<K>>] extends [never] ? V extends `${string}${LineBreak}${string}` ? Wrong<"a line break would let this value add headers of its own"> : never : NameFault<Lowercase<K>>
    : Wrong<"a header's name is a string">;

/** Request headers, with a message in place of the value of one that can't be sent. */
export type HeadersOf<H> = { readonly [K in keyof H]: [HeaderFault<K, H[K]>] extends [never] ? H[K] : HeaderFault<K, H[K]> };
