import { Clock } from "./clock.ts";
import { toMilliseconds, type Duration } from "./duration.ts";
import { success, type Failure, type Success } from "./result.ts";
import { delayOf } from "./retry.ts";
import { discard, fail, lost, readJson, READS, send, type FullRequest, type Reason, type Trip } from "./send.ts";
import type { EventSchemas, SseMessage } from "./stream-options.ts";

/** How many times in a row a stream connects again when nobody says: for about two minutes. */
const RECONNECTS = 10;
/** Of a server's `retry:`. A timer set for longer than it can hold would fire at once. */
const LONGEST_WAIT = 2 ** 30;

/** A stream's request, with what only streams have. */
export interface FullStream extends FullRequest {
  readonly reconnect?: boolean;
  readonly until?: string;
  readonly events?: EventSchemas;
}

type Item = Success<unknown> | SseMessage<unknown> | Failure;

/** One message or line, as text. */
export interface Part {
  readonly data: string;
  readonly event?: string;
  readonly id?: string;
}

/** Takes text apart into lines as it comes. */
export class Lines {
  readonly #end: RegExp;
  readonly #decoder = new TextDecoder();
  #open = "";
  #afterReturn = false;

  constructor(end: RegExp) {
    this.#end = end;
  }

  /** The lines that end in this piece. */
  push(bytes: Uint8Array): readonly string[] {
    return this.#take(this.#decoder.decode(bytes, { stream: true }));
  }

  /** What came after the last end of a line. */
  rest(): string {
    return this.#open + this.#decoder.decode();
  }

  #take(text: string): readonly string[] {
    // Only what is new is searched: a long line comes in many pieces
    const lines = (this.#afterReturn && text.startsWith("\n") ? text.slice(1) : text).split(this.#end);
    if (text !== "") this.#afterReturn = text.endsWith("\r");
    lines[0] = this.#open + (lines[0] ?? "");
    this.#open = lines.pop() ?? "";
    return lines;
  }
}

/** Reads one connection's bytes. */
interface Parser {
  readonly push: (bytes: Uint8Array) => readonly Part[];
  /** What is left at the end: a last line, or a message that broke off. */
  readonly rest: () => Part | "broken" | undefined;
}

function ndjsonParser(): Parser {
  const lines = new Lines(/\n/);
  const isLine = (data: string): boolean => data.trim() !== "";
  return {
    push: (bytes) => lines.push(bytes).filter(isLine).map((data) => ({ data })),
    rest() {
      const data = lines.rest();
      return isLine(data) ? { data } : undefined;
    },
  };
}

/** What stays from one connection to the next. */
export interface SseMemory {
  id: string;
  wait: number;
}

/** [Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation), as `EventSource` reads them. */
export function sseParser(memory: SseMemory): Parser {
  const lines = new Lines(/\r\n|\n|\r/);
  let data: string[] = [], event = "", { id } = memory;
  const take = (line: string): Part | undefined => {
    if (line === "") {
      memory.id = id;
      const part = data.length === 0 ? undefined : { data: data.join("\n"), event: event || "message", id };
      data = [];
      event = "";
      return part;
    }
    const [, field, value = ""] = /^([^:]*)(?:: ?(.*))?$/s.exec(line) ?? [];
    if (field === "data") data.push(value);
    else if (field === "event") event = value;
    else if (field === "id" && !value.includes("\0")) id = value;
    else if (field === "retry" && /^\d+$/.test(value)) memory.wait = Math.min(Number(value), LONGEST_WAIT);
    return undefined;
  };
  return {
    push: (bytes) => lines.push(bytes).map(take).filter((part) => part !== undefined),
    rest: () => (data.length > 0 || lines.rest() !== "" ? "broken" : undefined),
  };
}

/** A header's value may only hold bytes. */
const asBytes = (text: string): string => String.fromCharCode(...new TextEncoder().encode(text));

/** Each time it is read, a request of its own. */
export function openStream(path: string, options: FullStream, kind: "sse" | "ndjson"): AsyncIterable<Item> {
  return { [Symbol.asyncIterator]: () => read(path, options, kind) };
}

/** `undefined` for what isn't a duration too: `send()` says so. */
const milliseconds = (duration: Duration | false | undefined): number | undefined => (duration === undefined || duration === false ? undefined : toMilliseconds(duration));

async function* read(path: string, options: FullStream, kind: "sse" | "ndjson"): AsyncGenerator<Item, void, undefined> {
  const { schema, as, events, until, reconnect, retry, signal, headers, dedupe: _, cacheFor: __, ...rest } = options;
  const { method = "GET", onError, onRetry, shared } = rest;
  const isSse = kind === "sse";
  const isRead = method === "GET" || method === "QUERY";
  const most = retry === undefined ? RECONNECTS : retry || 0;
  const reconnects = isSse && most > 0 && (reconnect ?? isRead);
  const isMock = rest.fetch !== undefined && "answer" in rest.fetch;

  const total = new Clock("total", milliseconds(rest.totalTimeout), signal ?? undefined);
  const trip: Trip = { accept: isSse ? "text/event-stream" : "application/x-ndjson, */*;q=0.1", attempts: 0 };
  const memory: SseMemory = { id: "", wait: 0 };
  const end = (reason: Reason): Failure => fail(reason, trip.request ?? { method, url: "" }, trip.attempts, onError);
  /** How many times in a row the connection ended without a message. */
  let drops = 0;

  try {
    for (;;) {
      /** This connection's own: what comes next on it must not take longer than `idleTimeout`. */
      const idle = new Clock("idle", milliseconds(rest.idleTimeout), total.signal);
      idle.stop();
      const answer = await send(path, {
        // A stream a cache answers isn't one
        ...(isSse && { cache: "no-store" as const }), ...rest,
        as: "response", trip, signal: idle.signal,
        headers: memory.id === "" ? headers ?? {} : { ...headers, "Last-Event-ID": asBytes(memory.id) },
        ...(reconnects ? { retry: most - drops } : retry !== undefined && { retry }),
      });
      if (!answer.ok) return yield answer;
      const { data: response, status, code, headers: received } = answer as Success<Response>;
      // How a server says that there is no more
      if (code === 204) return;
      if (isSse && !/^text\/event-stream\b/i.test(received.get("Content-Type") ?? "")) return yield end(await notEvents(response, milliseconds(rest.timeout ?? "30s"), total));

      const parser = isSse ? sseParser(memory) : ndjsonParser();
      const reader = (response.body ?? new Blob().stream()).getReader();
      /** Why there is no more, if it isn't that all is there. */
      let reason: Reason | undefined;
      try {
        for (let done = false; !done;) {
          let parts: readonly Part[];
          try {
            // The time you take with a message doesn't count
            idle.restart();
            const piece = await idle.race(reader.read());
            done = piece.done;
            if (piece.done) {
              const last = parser.rest();
              if (last === "broken") reason = lost(undefined, "the stream ended in the middle of a message");
              parts = last === undefined || last === "broken" ? [] : [last];
            } else parts = parser.push(piece.value);
          } catch (cause) {
            reason = idle.why() ?? lost(cause, "the connection broke off");
            break;
          } finally {
            idle.stop();
          }
          for (const { data, event = "", id = "" } of parts) {
            drops = 0;
            if (data === until) return;
            const wanted = events === undefined ? schema : Object.hasOwn(events, event) ? events[event] : undefined;
            if (events !== undefined && wanted === undefined) continue;
            const checked = as === "text" ? { value: data } : await readJson(data, response, wanted, isSse ? `a message (${event})` : "a line");
            if ("kind" in checked) return yield end(checked);
            const item = success(checked.value, status, code, received);
            yield isSse ? { ...item, event, id } : item;
          }
        }
      } finally {
        reader.cancel().catch(() => {});
        // Firefox keeps the connection of a reader that is only cancelled
        idle.expire();
      }

      const isOver = reason !== undefined && reason.kind !== "network" && !(reason.kind === "timeout" && reason.limit === "idle");
      if (reason === undefined && until !== undefined) reason = lost(undefined, `the stream ended before ${JSON.stringify(until)}`);
      if (!reconnects && reason === undefined) return;
      if (isOver || !reconnects || ++drops > most) return yield end(reason ?? lost(undefined, "the stream ends again and again without a message"));
      const wait = memory.wait + (delayOf(Math.max(drops, 1), undefined, Math.random()) ?? 0);
      onRetry?.({ request: trip.request ?? { method, url: "" }, attempt: trip.attempts, ms: wait, why: reason?.why ?? "the stream ended" });
      // A test doesn't wait, but gets its turn
      await total.wait(isMock ? 0 : wait);
      const ended = total.why();
      if (ended !== undefined) return yield end(ended);
    }
  } finally {
    total.stop();
    // What it did, it may have done after the answer began
    if (trip.attempts > 0 && !READS.includes(method)) shared?.forget(trip.url);
  }
}

/** Something else came: often a login page. */
async function notEvents(response: Response, ms: number | undefined, total: Clock): Promise<Reason> {
  const clock = new Clock("attempt", ms, total.signal);
  const contentType = response.headers.get("Content-Type");
  try {
    const text = await clock.race(response.text());
    return { kind: "parse", code: response.status, contentType, text, why: `the answer (${response.status}) isn't an event stream but ${contentType ?? "of no known type"}` };
  } catch (cause) {
    discard(response);
    return clock.why() ?? lost(cause, "the answer broke off");
  } finally {
    clock.stop();
  }
}
