import type { Methods } from "./tables/methods.ts";

/** Every registered method `fetch()` can send, WebDAV's included. */
export type HttpMethod = keyof Methods;

type With<Flag extends "safe" | "idempotent"> = { [M in HttpMethod]: Methods[M][Flag] extends true ? M : never }[HttpMethod];

/** The methods that change nothing on the server. */
export type SafeMethod = With<"safe">;
/** The methods that do the same when sent twice, so a lost answer can be asked for again. */
export type IdempotentMethod = With<"idempotent">;
/** The methods `fetch()` sends without a body. */
export type BodylessMethod = "GET" | "HEAD";

/** A method and the path as a client gets it, parameters and all: `"GET /users/:id"`. */
export type Route = `${HttpMethod} ${"/" | "http://" | "https://"}${string}`;
