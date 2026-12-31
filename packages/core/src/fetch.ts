import { parseChallenges } from "./challenge.ts";
import { toMilliseconds } from "./duration.ts";
import type { InvalidReason, SentRequest } from "./errors.ts";
import type { AnswerOptions, Checked, ErrorSchemas, GivenOptions, ReadAs, RequestOptions, ResultOf } from "./options.ts";
import { failure, success, type AnyError, type Failure, type Success } from "./result.ts";
import { validate, type Schema } from "./schema.ts";
import { failureClass, isFailureStatus, isSuccess, statusName } from "./status.ts";

/**
 * `fetch()` where every way to fail is a value: the promise gives a result to
 * check, and never rejects because of the request. Only a bug in your own
 * schema makes it reject.
 *
 * @example
 * ```ts
 * import { safeFetch } from "safefetch";
 * import { number, object, string } from "safefetch/check";
 *
 * const User = object({ id: number, name: string });
 *
 * const user = await safeFetch("/api/users/1", { schema: User });
 * if (user.ok) console.log(user.data.name);
 * else console.error(user.match({ 404: () => "No such user", _: (e) => e.message }));
 * ```
 *
 * @param url - Where to send the request
 * @param options - What to send, how to read the answer, and what the server says when it fails
 */
export function safeFetch(url: string | URL): Promise<ResultOf<{}>>;
export function safeFetch<const O extends GivenOptions, const S extends Schema<unknown>, const E extends ErrorSchemas>(
  url: string | URL,
  options: O & AnswerOptions<S, E> & Checked<O>,
): Promise<ResultOf<O>>;
export function safeFetch(url: string | URL, options: RequestOptions = {}): Promise<Success<unknown> | Failure> {
  return send(url, options);
}

/** An error without what {@link send} adds to each. */
type Reason = AnyError extends infer E ? E extends AnyError ? Omit<E, "message" | "request" | "attempts"> & { readonly why: string } : never : never;

const PROTOCOLS = new Set(["http:", "https:", "blob:", "data:"]);

async function send(url: string | URL, options: RequestOptions): Promise<Success<unknown> | Failure> {
  const { method = "GET", json, body, schema, as, errors, headers = {}, signal, timeout = "30s", ...rest } = options;
  const target = parseUrl(url);
  const sent: SentRequest = { method, url: target === undefined ? redactText(String(url)) : redact(target) };
  let attempts = 0;
  const fail = ({ why, ...reason }: Reason): Failure =>
    failure({ ...reason, message: `${method} ${sent.url}: ${why}`, request: sent, attempts } as AnyError);
  const invalid = (reason: InvalidReason, why: string, cause?: unknown): Failure => fail({ kind: "invalid-request", reason, cause, why });

  // Before anything is thrown: what fetch() throws has the URL in it, secrets and all
  if (target === undefined) return invalid("invalid-url", "not a URL that can be requested");
  if (target.username !== "" || target.password !== "") return invalid("credentials-in-url", "a user name or password in a URL ends up in logs: send them in a header");

  const prepared = prepareHeaders(headers);
  if ("reason" in prepared) return invalid(prepared.reason, prepared.why);
  const limit = timeout === false ? undefined : toMilliseconds(timeout);
  if (limit === undefined && timeout !== false) return invalid("invalid-timeout", `the timeout "${timeout}" isn't a duration such as "30s"`);

  // Bun only says so once the request is on its way
  if ((method === "GET" || method === "HEAD") && (body !== undefined || "json" in options)) return invalid("invalid-option", `${method} has no body`);

  if (body !== undefined && "json" in options) return invalid("invalid-option", "send json or body, not both");

  let content = body;
  if ("json" in options) {
    try {
      const text: string | undefined = JSON.stringify(json);
      if (text === undefined) return invalid("unserializable-json", `${typeof json} can't be written as JSON`);
      content = text;
    } catch (cause) {
      return invalid("unserializable-json", "json can't be written as JSON", cause);
    }
    if (!prepared.headers.has("Content-Type")) prepared.headers.set("Content-Type", "application/json");
  }
  if (as === undefined && method !== "HEAD" && !prepared.headers.has("Accept")) prepared.headers.set("Accept", "application/json");

  const clock = new Clock(signal ?? undefined, limit);
  try {
    let request: Request;
    try {
      const streams = content instanceof ReadableStream && { duplex: "half" as const };
      request = new Request(target, { ...rest, ...streams, method, headers: prepared.headers, signal: clock.signal, ...(content !== undefined && { body: content }) });
    } catch (cause) {
      return invalid("invalid-option", "fetch() refuses these options", cause);
    }

    const broken = (cause: unknown): Failure => fail(clock.why() ?? {
      kind: "network", offline: typeof navigator === "object" && navigator.onLine === false, cause,
      why: "no answer: no connection, an unknown host, a bad certificate, or blocked by CORS, a security policy or an ad blocker",
    });

    let response: Response;
    attempts = 1;
    try {
      response = await fetch(request);
    } catch (cause) {
      return broken(cause);
    }

    if (!response.ok) return await refused(response, isFailureStatus(response.status) ? errors?.[response.status] : undefined, fail, broken, clock);

    const { status: code, headers: received } = response;
    const status = isSuccess(code) ? code : "other";
    let data: unknown;
    if (as === "response") data = response;
    else if (as === "none" || method === "HEAD") discard(response);
    else {
      try {
        data = await read(response, as);
      } catch (cause) {
        return broken(cause);
      }
      if (as === undefined) {
        const checked = await readJson(typeof data === "string" ? data : "", response, schema);
        if ("kind" in checked) return fail(checked);
        data = checked.value;
      }
    }
    return success(data, status, code, received);
  } finally {
    clock.stop();
  }
}

const read = (response: Response, as: Exclude<ReadAs, "response" | "none"> | undefined): Promise<unknown> => (as === "blob" ? response.blob() : response.text());

/** Give the connection back. */
function discard(response: Response): void {
  response.body?.cancel().catch(() => {});
}

/** An answer whose status isn't a success. */
async function refused(response: Response, schema: Schema<unknown> | undefined, fail: (reason: Reason) => Failure, broken: (cause: unknown) => Failure, clock: Clock): Promise<Failure> {
  const { status: code, headers } = response;
  let body = "";
  try {
    body = await response.text();
  } catch (cause) {
    // The status says more than a body that broke off, unless the body was what you asked for
    if (clock.why() !== undefined || schema !== undefined) return broken(cause);
  }
  let declared = {};
  if (schema !== undefined) {
    const checked = await readJson(body, response, schema);
    if ("kind" in checked) return fail(checked);
    declared = { data: checked.value };
  }
  const known = isFailureStatus(code);
  const name = known ? statusName(code) : undefined;
  return fail({
    kind: "http", status: known ? code : "other", code, class: failureClass(code), name, headers, body, ...declared, ...extras(code, headers),
    why: `the server answered ${code}${name === undefined ? "" : ` ${name}`}`,
  } as Reason);
}

/** What some statuses say in their headers. */
function extras(code: number, headers: Headers): object {
  switch (code) {
    case 401: {
      const header = headers.get("WWW-Authenticate");
      return { challenges: header === null ? undefined : parseChallenges(header) };
    }
    case 405: return { allow: headers.get("Allow")?.split(",").map((method) => method.trim()).filter((method) => method !== "") };
    case 413: case 429: case 503: return { retryAfter: retryAfter(headers) };
    default: return {};
  }
}

/** `Retry-After` in milliseconds: it is a number of seconds, or a date. */
function retryAfter(headers: Headers): number | undefined {
  const header = headers.get("Retry-After")?.trim() ?? "";
  if (/^\d+$/.test(header)) return Number(header) * 1000;
  // A date starts with its weekday. Date.parse() makes one of "-1" and "1.5" too
  const wait = /^[A-Z][a-z]{2}/.test(header) ? Date.parse(header) - Date.now() : Number.NaN;
  return Number.isNaN(wait) ? undefined : Math.max(0, wait);
}

/** A body as checked JSON. A 204 or 205 has none: its data is `undefined`. */
async function readJson(text: string, { status: code, headers }: Response, schema: Schema<unknown> | undefined): Promise<{ readonly value: unknown } | Extract<Reason, { readonly kind: "parse" | "invalid-data" }>> {
  let value: unknown;
  if (code !== 204 && code !== 205) {
    try {
      value = JSON.parse(text);
    } catch {
      const contentType = headers.get("Content-Type");
      return { kind: "parse", code, contentType, text, why: `the answer (${code}) isn't JSON but ${contentType ?? "of no known type"}` };
    }
  }
  if (schema === undefined) return { value };
  const checked = await validate(value, schema);
  if (!("issues" in checked)) return checked;
  const [first] = checked.issues;
  const where = first === undefined || first.path.length === 0 ? "" : ` at ${first.path.map(String).join(".")}`;
  return { kind: "invalid-data", code, issues: checked.issues, value, why: `the answer (${code}) isn't what the schema says${where}: ${first?.message ?? "it was refused"}` };
}

/** The request's signal and its time limit in one, and which of them ended it. */
class Clock {
  readonly signal: AbortSignal;
  readonly #limit = new AbortController();
  readonly #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(signal: AbortSignal | undefined, ms: number | undefined) {
    this.signal = signal === undefined ? this.#limit.signal : AbortSignal.any([signal, this.#limit.signal]);
    if (ms !== undefined) this.#timer = setTimeout(() => this.#limit.abort(this), ms);
  }

  /** Why the request ended early. Asked of the signal, never of what was thrown: that can be anything. */
  why(): Extract<Reason, { readonly kind: "timeout" | "aborted" }> | undefined {
    if (!this.signal.aborted) return undefined;
    const reason: unknown = this.signal.reason;
    if (reason === this) return { kind: "timeout", limit: "attempt", why: "no complete answer in time" };
    const timedOut = typeof reason === "object" && reason !== null && "name" in reason && reason.name === "TimeoutError";
    return timedOut ? { kind: "timeout", limit: "signal", why: "its signal ran out of time" } : { kind: "aborted", reason, why: "aborted" };
  }

  stop(): void {
    clearTimeout(this.#timer);
  }
}

function prepareHeaders(given: Readonly<Record<string, string | undefined>>): { readonly headers: Headers } | { readonly reason: InvalidReason; readonly why: string } {
  const headers = new Headers();
  for (const [name, value] of Object.entries(given)) {
    if (value === undefined) continue;
    if (/[\r\n\0]/.test(value)) return { reason: "header-injection", why: `the value of the header ${JSON.stringify(name)} has a line break in it` };
    try {
      headers.append(name, value);
    } catch {
      // Without what was thrown: the value is in it, and may be a secret
      return { reason: "invalid-header", why: `the header ${JSON.stringify(name)} has a name or a value HTTP doesn't allow` };
    }
  }
  return { headers };
}

function parseUrl(url: string | URL): URL | undefined {
  const base = typeof document === "object" ? document.baseURI : globalThis.location?.href;
  try {
    const parsed = new URL(url, base);
    return PROTOCOLS.has(parsed.protocol) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** A URL without the values in its query, or anything after `#`. */
function redact(url: URL): string {
  if (url.protocol === "data:") return "data:…";
  const keys = [...url.searchParams.keys()].map((key) => `${encodeURIComponent(key)}=…`);
  return `${url.origin === "null" ? `${url.protocol}//${url.host}` : url.origin}${url.pathname}${keys.length === 0 ? "" : `?${keys.join("&")}`}`;
}

/** The same for what isn't a URL. */
const redactText = (text: string): string => text.replace(/[?#].*$/s, "?…").replace(/\/\/[^/]*@/, "//…@").slice(0, 200);

