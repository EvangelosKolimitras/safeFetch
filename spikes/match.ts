import type { StatusNames } from "./status";
export type HttpStatus = keyof StatusNames;
type Digit<S extends number> = `${S}` extends `${infer D}${string}` ? D : never;
export type ClassOf<S extends HttpStatus> = Digit<S> extends infer D extends "2" | "3" | "4" | "5" ? `${D}xx` : "other";
type Unreachable = 444 | 100 | 101 | 102 | 103 | 104;
export type FailureStatus = { [S in HttpStatus]: ClassOf<S> extends "2xx" ? never : S extends Unreachable ? never : S }[HttpStatus];
export interface Base { readonly message: string; readonly attempts: number }
export interface HttpFailure<S extends FailureStatus> extends Base {
  readonly kind: "http"; readonly status: S; readonly class: ClassOf<S>; readonly name: StatusNames[S]; readonly code: number; readonly body: string;
}
export interface OtherFailure extends Base { readonly kind: "http"; readonly status: "other"; readonly class: "other"; readonly name: undefined; readonly code: number; readonly body: string }
export interface Retryable { readonly retryAfter: number | undefined }
export interface Allows { readonly allow: readonly string[] | undefined }
type Plain<S extends FailureStatus> = S extends 413 | 429 | 503 ? HttpFailure<S> & Retryable : S extends 405 ? HttpFailure<S> & Allows : HttpFailure<S>;
/** Every failure once, by status: looked up, never filtered. */
type Table = { readonly [S in FailureStatus]: Plain<S> } & { readonly other: OtherFailure };
type AllStatus = FailureStatus | "other";
type ByClass = { readonly [C in "3xx" | "4xx" | "5xx"]: { [S in FailureStatus]: ClassOf<S> extends C ? S : never }[FailureStatus] };
type ClassKey = keyof ByClass;
type Declared<Errors, S> = S extends keyof Errors ? S extends FailureStatus ? Table[S] & { readonly data: Errors[S] } : never : never;
export type HttpOf<Errors, S> = [Without<S, keyof Errors>, S & keyof Errors] extends [infer U extends keyof Table, infer D] ? Table[U] | Declared<Errors, D> : never;

export interface Network extends Base { readonly kind: "network"; readonly offline: boolean }
export interface Timeout extends Base { readonly kind: "timeout"; readonly limit: "attempt" | "total" }
export interface Aborted extends Base { readonly kind: "aborted"; readonly reason: unknown }
export interface Parse extends Base { readonly kind: "parse"; readonly text: string }
interface Others { readonly network: Network; readonly timeout: Timeout; readonly aborted: Aborted; readonly parse: Parse }
export type Kind = keyof Others | "http";
export type FetchError<Errors, Ks extends Kind> = ("http" extends Ks ? HttpOf<Errors, AllStatus> : never) | Others[Exclude<Ks, "http">];

type Num<K> = K extends number ? K : K extends `${infer N extends number}` ? N : never;
type Without<All, Taken> = [Taken] extends [infer T] ? Exclude<All, T> : never;
type Rest<K> = Without<AllStatus, Num<K> | ByClass[K & ClassKey]>;
type Key<Ks> = Ks | ("http" extends Ks ? FailureStatus | ClassKey : never) | "_";
type Param<Errors, Ks extends Kind, P, K> =
  P extends "_" ? Others[Exclude<Ks, K | "http">] | ("http" extends Exclude<Ks, K> ? HttpOf<Errors, Rest<K>> : never)
  : P extends "http" ? HttpOf<Errors, Rest<K>>
  : P extends ClassKey ? HttpOf<Errors, Without<ByClass[P], Num<K>>>
  : P extends keyof Others ? Others[P]
  : Num<P> extends infer S extends FailureStatus ? HttpOf<Errors, S> : never;
type Handler<Errors, Ks extends Kind, P, K> = P extends Key<Ks> | `${number}` ? (e: Param<Errors, Ks, P, K>) => unknown : "this can't happen here, or isn't a failure";
type Complete<Errors, Ks extends Kind, K> = "_" extends K
  ? ([Exclude<Ks, K>] extends [never] ? { readonly _: "nothing is left for _ to catch" } : unknown)
  : { readonly [P in Exclude<Ks, K>]: (e: Param<Errors, Ks, P, K>) => unknown };
/** Only for autocomplete: every key that could be a handler here. */
type Suggest<Ks extends Kind> = { readonly [P in Key<Ks>]?: unknown };
export interface Failed2<Errors, Ks extends Kind> {
  readonly ok: false; readonly error: FetchError<Errors, Ks>;
  match<K extends PropertyKey, M>(handlers: { [P in K]: Handler<Errors, Ks, P, K> } & { [P in keyof M]: (e: never) => M[P] } & Complete<Errors, Ks, K> & Suggest<Ks>): M[keyof M];
}
