import type { Auth } from "./auth.ts";
import { parseChallenges } from "./challenge.ts";
import { Clock } from "./clock.ts";
import { toMilliseconds } from "./duration.ts";
import type { InvalidReason, SentRequest } from "./errors.ts";
import type { Hooks } from "./hooks.ts";
import type { ReadAs, RequestOptions } from "./options.ts";
import { failure, success, type AnyError, type Failure, type Success } from "./result.ts";
import { delayOf, isPassing, retriesOf } from "./retry.ts";
import { validate, type Schema } from "./schema.ts";
import type { Flight, FlightState, Shared } from "./share.ts";
import { failureClass, isFailureStatus, isSuccess, statusName } from "./status.ts";
import { resolveUrl, type UrlParts } from "./url.ts";

/** A request with everything a client adds to it. */
export interface FullRequest extends Omit<RequestOptions, "params" | "search" | "insecure">, UrlParts, Hooks {
  /** A client's own headers: they go nowhere but to its `baseUrl`. */
  readonly clientHeaders?: Readonly<Record<string, string | undefined>> | undefined;
  /** The same for who sends it. */
  readonly clientAuth?: Auth | false | undefined;
  /** The answers a client shares between its requests. */
  readonly shared?: Shared;
}

/** An error without what {@link send} adds to each. */
type Reason = AnyError extends infer E ? E extends AnyError ? Omit<E, "message" | "request" | "attempts"> & { readonly why: string } : never : never;

/** Why a try failed, and whether another may help. */
interface Failed {
  readonly reason: Reason;
  readonly again: boolean;
  readonly retryAfter?: number | undefined;
  /** {@link FlightState.jitter} */
  readonly jitter?: number;
}
/** What one try gave. */
type Outcome =
  | { readonly result: Success<unknown> }
  | Failed
  /** The server refused the credentials, and there may be others. */
  | "renew";

/** What changes nothing, so what is cached stays true. */
const READS: readonly string[] = ["GET", "HEAD", "QUERY", "OPTIONS"];

/** Send a request, again if that may help, and tell the hooks. */
export async function send(given: string | URL, options: FullRequest): Promise<Success<unknown> | Failure> {
  const {
    method = "GET", json, body, schema, as, errors, headers = {}, clientHeaders = {}, signal, timeout = "30s", totalTimeout, retry, idempotencyKey,
    params, search, insecure, baseUrl, origins, fetch: fetcher = globalThis.fetch, runtime: _,
    auth: ownAuth, clientAuth, dedupe, cacheFor, shared,
    onRequest, onResponse, onRetry, onError, ...rest
  } = options;
  const mock = "answer" in fetcher ? fetcher : undefined;
  const target = resolveUrl(given, { params, search, insecure, baseUrl, origins }, mock?.origin);
  const request: SentRequest = { method, url: target.shown };
  let attempt = 0;
  const fail = ({ why, ...reason }: Reason): Failure => {
    const failed = failure({ ...reason, message: `${method} ${request.url}: ${why}`, request, attempts: attempt } as AnyError);
    onError?.(failed.error);
    return failed;
  };
  const invalid = (reason: InvalidReason, why: string, cause?: unknown): Failure => fail({ kind: "invalid-request", reason, cause, why });

  if ("reason" in target) return invalid(target.reason, target.why);
  const prepared = prepareHeaders(target.home ? clientHeaders : {}, headers, idempotencyKey === undefined ? {} : { "Idempotency-Key": idempotencyKey });
  if ("reason" in prepared) return invalid(prepared.reason, prepared.why);
  const limits: (number | undefined)[] = [];
  for (const [name, duration] of Object.entries({ timeout, totalTimeout, cacheFor })) {
    const ms = duration === false || duration === undefined ? undefined : toMilliseconds(duration);
    if (ms === undefined && duration !== false && duration !== undefined) return invalid("invalid-timeout", `${name} is "${duration}", which isn't a duration such as "30s"`);
    limits.push(ms);
  }
  const [each, all, keepFor] = limits;
  if (typeof retry === "number" && !(Number.isInteger(retry) && retry >= 0)) return invalid("invalid-option", `retry is ${retry}: it is how many times to send the request again`);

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

  const streams = content instanceof ReadableStream;
  const retries = retriesOf(method, retry, idempotencyKey !== undefined, streams);
  const total = new Clock("total", all, signal ?? undefined);
  const start = performance.now();
  const auth = ownAuth ?? (target.home ? clientAuth : undefined);
  /** The credentials the server refused, once it did. */
  let refused: number | undefined;
  /** Tries that don't count as one: the server did nothing but ask for other credentials. */
  let free = 0;
  const isShared = (dedupe === true || keepFor !== undefined) && (method === "GET" || method === "QUERY") && as !== "response" && (content === undefined || typeof content === "string");

  /** Send it, and tell the hooks. */
  const launch = (sent: Request): Flight => {
    const info = { request, attempt: attempt + 1 };
    const state: FlightState = { jitter: Math.random() };
    const tell = <T>(hook: ((info: T) => void) | undefined, what: T): void => {
      try {
        hook?.(what);
      } catch (error) {
        state.bug = { error };
        throw error;
      }
    };
    const answer = async (): Promise<Response> => {
      tell(onRequest, info);
      const began = performance.now();
      const response = await ("answer" in fetcher
        ? fetcher.answer(sent, { basePath: target.basePath, expire: () => { state.expired = true; }, bug: (error) => { state.bug = { error }; } })
        : fetcher(sent));
      tell(onResponse, { ...info, code: response.status, headers: response.headers, ms: performance.now() - began });
      return response;
    };
    return { answer: answer(), state };
  };

  /** One try. */
  const once = async (): Promise<Outcome> => {
    const clock = new Clock("attempt", each, total.signal);
    const broken = (cause: unknown, state?: FlightState): Failed => {
      if (state?.bug !== undefined) throw state.bug.error;
      if (state?.expired === true) clock.expire();
      const ended = clock.why();
      if (ended !== undefined) return { reason: ended, again: ended.kind === "timeout" && ended.limit === "attempt", ...(state && { jitter: state.jitter }) };
      return { again: true, ...(state && { jitter: state.jitter }), reason: {
        // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare -- Node has a navigator without onLine
        kind: "network", offline: typeof navigator === "object" && navigator.onLine === false, cause,
        why: "no answer: no connection, an unknown host, a bad certificate, or blocked by CORS, a security policy or an ad blocker",
      } };
    };
    try {
      let { headers: sending } = prepared, round: number | undefined;
      if (auth) {
        let granted;
        try {
          granted = await clock.race(auth.authorize({ method, url: target.url.href, body: typeof content === "string" ? content : undefined }, refused));
        } catch (cause) {
          // Not again: this try hasn't been sent
          return { ...broken(cause), again: false };
        }
        if ("reason" in granted) return { again: false, reason: { kind: "auth", ...granted } };
        const added = prepareHeaders(granted.headers);
        if ("reason" in added) return { again: false, reason: { kind: "invalid-request", cause: undefined, ...added } };
        ({ round } = granted);
        const own = new Set(Object.keys(headers).map((name) => name.toLowerCase()));
        sending = new Headers(sending);
        for (const [name, value] of added.headers) if (!own.has(name)) sending.set(name, value);
      }

      // Aborted before it was sent, or while it waited for credentials
      if (clock.signal.aborted) return { ...broken(undefined), again: false };
      const key = shared !== undefined && isShared ? JSON.stringify([method, target.url.href, content, [...sending], rest]) : undefined;
      const kept = key === undefined || keepFor === undefined ? undefined : shared?.find(key, keepFor);
      let response: Response, state: FlightState | undefined;
      if (kept !== undefined) response = kept;
      else {
        const fly = (until: AbortSignal): Flight => launch(new Request(target.url, {
          ...rest, ...(streams && { duplex: "half" as const }), method, headers: sending, signal: until, ...(content !== undefined && { body: content }),
        }));
        let flight: Flight;
        try {
          flight = key === undefined || shared === undefined ? fly(clock.signal) : shared.join(key, target.url, fly, clock, keepFor);
        } catch (cause) {
          return { again: false, reason: { kind: "invalid-request", reason: "invalid-option", cause, why: "fetch() refuses these options" } };
        }
        ({ state } = flight);
        attempt++;
        try {
          response = await flight.answer;
        } catch (cause) {
          return broken(cause, state);
        }
      }
      const { status: code, headers: received } = response;
      // A stream is gone, and new credentials can't bring it back
      if (code === 401 && auth && auth.renews && refused === undefined && !streams) {
        refused = round;
        discard(response);
        return "renew";
      }

      if (!response.ok) return { ...await turnedDown(response, isFailureStatus(code) && method !== "HEAD" ? errors?.[code] : undefined, broken, clock), ...(state && { jitter: state.jitter }) };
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
          if ("kind" in checked) return { reason: checked, again: false };
          data = checked.value;
        }
      }
      return { result: success(data, isSuccess(code) ? code : "other", code, received) };
    } finally {
      clock.stop();
    }
  };

  try {
    for (;;) {
      const outcome = await once();
      if (outcome === "renew") {
        onRetry?.({ request, attempt, ms: 0, why: "the server answered 401: trying with new credentials" });
        free = 1;
        continue;
      }
      if ("result" in outcome) return outcome.result;
      const tries = attempt - free;
      const delay = outcome.again && tries <= retries ? delayOf(tries, outcome.retryAfter, outcome.jitter ?? Math.random()) : undefined;
      // Not worth waiting for a try that has no time left
      if (delay === undefined || (all !== undefined && performance.now() - start + delay >= all)) return fail(outcome.reason);
      onRetry?.({ request, attempt, ms: delay, why: outcome.reason.why });
      // With a mock at once, so that requests that share an answer always share the next one too
      if (mock === undefined) await total.wait(delay);
      const ended = total.why();
      if (ended !== undefined) return fail(ended);
    }
  } finally {
    total.stop();
    // Also when it failed: a lost answer doesn't mean that nothing was done
    if (attempt > 0 && !READS.includes(method)) shared?.forget(target.url);
  }
}

const read = (response: Response, as: Exclude<ReadAs, "response" | "none"> | undefined): Promise<unknown> => (as === "blob" ? response.blob() : response.text());

/** Give the connection back. */
function discard(response: Response): void {
  response.body?.cancel().catch(() => {});
}

/** An answer whose status isn't a success. */
async function turnedDown(response: Response, schema: Schema<unknown> | undefined, broken: (cause: unknown) => Failed, clock: Clock): Promise<Failed> {
  const { status: code, headers } = response;
  let body = "";
  try {
    body = await response.text();
  } catch (cause) {
    // The status says more than a body that broke off, unless the body was what you asked for
    if (clock.why() !== undefined || schema !== undefined) return broken(cause);
  }
  const more = { again: isPassing(code), retryAfter: retryAfter(headers) };
  let declared = {};
  if (schema !== undefined) {
    const checked = await readJson(body, response, schema);
    if ("kind" in checked) return { reason: checked, ...more };
    declared = { data: checked.value };
  }
  const known = isFailureStatus(code);
  const name = known ? statusName(code) : undefined;
  return { ...more, reason: {
    kind: "http", status: known ? code : "other", code, class: failureClass(code), name, headers, body, ...declared, ...extras(code, headers),
    why: `the server answered ${code}${name === undefined ? "" : ` ${name}`}`,
  } as Reason };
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

type HeaderList = Readonly<Record<string, string | undefined>>;

/** Later ones win, whatever the case of their names. */
function prepareHeaders(...lists: readonly HeaderList[]): { readonly headers: Headers } | { readonly reason: InvalidReason; readonly why: string } {
  const headers = new Headers();
  for (const [name, value] of lists.flatMap((list) => Object.entries(list))) {
    if (value === undefined) continue;
    if (/[\r\n\0]/.test(value)) return { reason: "header-injection", why: `the value of the header ${JSON.stringify(name)} has a line break in it` };
    try {
      headers.set(name, value);
    } catch {
      // Without what was thrown: the value is in it, and may be a secret
      return { reason: "invalid-header", why: `the header ${JSON.stringify(name)} has a name or a value HTTP doesn't allow` };
    }
  }
  return { headers };
}
