import type { Fields, Forbidden, ResponseOnly } from "./headers";
type Can = Exclude<keyof Fields, Forbidden | ResponseOnly>;
type CanLow = Lowercase<Can>; type ForbidLow = Lowercase<Forbidden>; type RespLow = Lowercase<ResponseOnly>;
type Bad<V> = V extends `${string}${"\r" | "\n" | "\0"}${string}` ? "a line break here would inject a header" : V;
type Fault<K, V> = K extends string ? Lowercase<K> extends CanLow | `x-${string}`
  ? (V extends `${string}${"\r" | "\n" | "\0"}${string}` ? "a line break here would inject a header" : never)
  : Lowercase<K> extends ForbidLow | `sec-${string}` | `proxy-${string}` ? "browsers drop this header silently" : Lowercase<K> extends RespLow ? "servers send this header, not clients" : "no such header: declare it in customHeaders" : never;
export type HeadersIn<H> = { readonly [K in keyof H]: [Fault<K, H[K]>] extends [never] ? H[K] : Fault<K, H[K]> };
export declare function send<const H extends { readonly [K in Can]?: string } | Readonly<Record<string, string>>>(url: string, o: { headers: HeadersIn<H> & { readonly [K in Can]?: unknown } }): void;
