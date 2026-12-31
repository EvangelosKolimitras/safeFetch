import type { Wrong } from "./wrong.ts";

/**
 * `T` when `JSON.stringify` keeps all of it, and where it doesn't, a message
 * in place of the part that would get lost.
 */
export type JsonOf<T> =
  unknown extends T ? Wrong<"unknown may not be JSON: check it first">
  : T extends string | number | boolean | null ? T
  : T extends { toJSON(): unknown } ? T
  : T extends undefined ? Wrong<"undefined isn't JSON: leave the key out, or send null">
  : T extends bigint ? Wrong<"JSON.stringify throws on a bigint: send a string">
  : T extends symbol ? Wrong<"a symbol isn't JSON">
  : T extends (...args: never) => unknown ? Wrong<"a function isn't JSON">
  : T extends ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> ? Wrong<"JSON.stringify makes {} of a Map or a Set: send an array">
  : { readonly [K in keyof T]: K extends symbol ? Wrong<"JSON.stringify drops a symbol key"> : {} extends Pick<T, K> ? JsonOf<Exclude<T[K], undefined>> | Extract<T[K], undefined> : JsonOf<T[K]> };
