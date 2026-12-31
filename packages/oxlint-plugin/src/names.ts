/** The package whose results have to be handled. */
export const PACKAGE = "safefetch";

/** A client's functions whose result comes once. */
export const METHODS: ReadonlySet<string> = new Set(["get", "head", "post", "put", "patch", "delete", "query", "options", "request", "sse", "ndjson"]);
/** Those that give one result after another. */
export const STREAMS: ReadonlySet<string> = new Set(["sse", "ndjson"]);

/**
 * What a value is to these rules: a client, something that sends a request
 * when it is called, `createClient` itself, or everything safeFetch exports.
 */
export type Origin = "client" | "request" | "stream" | "createClient" | "package";
