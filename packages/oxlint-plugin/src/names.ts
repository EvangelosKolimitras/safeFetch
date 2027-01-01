/** The package whose results have to be handled. */
export const PACKAGE = "@osofos/safefetch";
/** Uploads and endpoints have entries of their own. */
export const isPackage = (source: string): boolean => source === PACKAGE || source === `${PACKAGE}/upload` || source === `${PACKAGE}/endpoint`;

/** A client's functions whose result comes once. */
export const METHODS: ReadonlySet<string> = new Set(["get", "head", "post", "put", "patch", "delete", "query", "options", "request", "sse", "ndjson"]);
/** Those that give one result after another. */
export const STREAMS: ReadonlySet<string> = new Set(["sse", "ndjson"]);
/** `safeFetch.get()` and the other shortcuts: a request with its method filled in. */
export const SHORTCUTS: ReadonlySet<string> = new Set(["get", "head", "post", "put", "patch", "delete", "query"]);

/**
 * What a value is to these rules: a client, something that sends a request
 * when it is called, `createClient` or `endpoint` itself, or everything
 * safeFetch exports.
 */
export type Origin = "client" | "request" | "stream" | "createClient" | "endpoint" | "package";
