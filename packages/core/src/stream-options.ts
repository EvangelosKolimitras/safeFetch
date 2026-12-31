import type { Duration } from "./duration.ts";
import type { Carrier, Fetcher } from "./hooks.ts";
import type { HttpMethod } from "./method.ts";
import type { AnswerOptions, Checked, DataOf, ErrorsOf, IsFallback, KindsOf, MethodFault, Or, Presence, RetryFault, SendOptions, TimeoutFault } from "./options.ts";
import type { Failure, Success } from "./result.ts";
import type { Schema, SchemaData } from "./schema.ts";
import type { Wrong } from "./wrong.ts";

/** What every stream takes. */
export interface StreamOptions extends Omit<SendOptions, "method" | "as" | "timeout" | "dedupe" | "cacheFor" | "onDownload" | "fetch"> {
  /** `"GET"` when left out. */
  readonly method?: Exclude<HttpMethod, "HEAD">;
  /** The longest the answer may take to start: `"30s"` when left out, `false` for no limit. */
  readonly timeout?: Duration | false;
  /** The longest nothing may come, not even a comment. No limit when left out: many streams are quiet for long. */
  readonly idleTimeout?: Duration | false;
  /** What sends the request: `fetch()` when left out. */
  readonly fetch?: Exclude<Fetcher, Carrier>;
}

/** What each event's data has to be, by the event's name. One without a name is a `message`. */
export type EventSchemas = Readonly<Record<string, Schema<unknown>>>;

/** What `api.ndjson()` takes. */
export interface NdjsonOptions extends StreamOptions, AnswerOptions {}

/** What only server-sent events have. */
interface SseOnly {
  /** Take each message's data as the text it is, not as JSON. */
  readonly as?: "text";
  /**
   * Connect again when the connection ends, up to `retry` times in a row (10
   * when left out). Yes when left out, for a `GET` or `QUERY`; never for a
   * `POST` or `PATCH` without an `idempotencyKey`.
   */
  readonly reconnect?: boolean;
  /**
   * The data of the message that says that all is sent, such as `"[DONE]"`.
   * That message ends the stream. One that ends without it is a failure, not
   * a short answer.
   */
  readonly until?: string;
}

/** What `api.sse()` takes. */
export interface SseOptions extends StreamOptions, SseOnly, AnswerOptions {
  /** The events you want, and what their data has to be. Others are left out. */
  readonly events?: EventSchemas;
}

/** What `api.ndjson()` infers its options as. */
export type GivenNdjson = StreamOptions & { readonly schema?: unknown; readonly errors?: unknown };
/** What `api.sse()` infers its options as. */
export type GivenSse = StreamOptions & SseOnly & { readonly schema?: unknown; readonly errors?: unknown; readonly events?: unknown };

/** A message of a stream of server-sent events. */
export interface SseMessage<Data, Event extends string = string> extends Success<Data> {
  /** What kind of message it is: `"message"` when the server doesn't say. */
  readonly event: Event;
  /** The last id the server gave, empty when it gave none. A stream that connects again says it, to go on from there. */
  readonly id: string;
}

type MessagesOf<O> =
  Presence<O, "events"> extends "no" ? SseMessage<DataOf<O>>
  : Presence<O, "events"> extends "yes"
    ? O extends { readonly events: infer V } ? { [K in keyof V & string]: SseMessage<SchemaData<V[K]>, K> }[keyof V & string] : never
    : SseMessage<unknown>;

/** What can end a stream. What comes may not be what was asked for, however it is read. */
type StreamKinds<O> =
  | KindsOf<O> | "parse"
  | (Presence<O, "events"> extends "no" ? never : "invalid-data")
  | (O extends { readonly idleTimeout: false } ? never : Presence<O, "idleTimeout"> extends "no" ? never : "timeout");

/** Each item of a stream with these options. */
export type StreamOf<O, Kind extends "sse" | "ndjson"> = (Kind extends "sse" ? MessagesOf<O> : Success<DataOf<O>>) | Failure<ErrorsOf<O>, StreamKinds<O>>;

/** What is wrong between `schema` and `events`. */
export type StreamFault<O> =
  Presence<O, "events"> extends "no" ? never : Presence<O, "schema"> extends "no" ? never : Wrong<"events says what each message is: leave out schema">;

type ReconnectFault<O, Wanted> = [Wanted] extends [false] ? never : RetryFault<O, 1>;

/** A stream's options as given, with a message in place of each one that is wrong. */
export type CheckedStream<O, Path extends string, Full, Kind, Given> = IsFallback<O, Given> extends true ? O : {
  readonly [K in keyof O]:
    K extends "idleTimeout" ? Or<TimeoutFault<O[K]>, O[K]>
    : K extends "dedupe" | "cacheFor" ? Wrong<"a stream is never shared: every loop opens one of its own">
    : K extends "onDownload" ? Wrong<"a stream has no end to be on the way to: count what comes">
    : K extends "method" ? Or<MethodFault<Full>, O[K]>
    : K extends keyof (SseOnly & { events: unknown }) ? Kind extends "sse"
      ? K extends "events" ? unknown
        : K extends "reconnect" ? Or<ReconnectFault<Full, O[K]>, O[K]>
        : K extends "as" ? Presence<Full, "schema"> | Presence<Full, "events"> extends "no" ? O[K] : Wrong<"a schema is for JSON: leave out schema or as">
        : O[K]
      : Wrong<"this is for server-sent events: use api.sse()">
    : Checked<O, Path, Full, Given>[K];
};
