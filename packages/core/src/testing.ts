/**
 * Answers for tests, without a network. Each way a request can fail is one
 * line to set up, so each branch of a `match()` can be tested.
 *
 * @example
 * ```ts
 * import { createClient } from "@osofos/safefetch";
 * import { mockFetch } from "@osofos/safefetch/testing";
 *
 * const mock = mockFetch();
 * const api = createClient({ baseUrl: "/api", fetch: mock });
 *
 * mock.on("GET /users/:id").reply(200, { id: 1, name: "Ada" });
 * mock.on("POST /users").reply(422, { fields: ["name"] });
 * mock.on("GET /reports").fail("network");
 * mock.on("GET /flaky").reply(503).reply(200, "fine at last");
 * ```
 *
 * @module
 */
import type { Mock, MockControl } from "./hooks.ts";
import type { Route } from "./method.ts";
import { responseOf } from "./response.ts";
import type { HttpStatus } from "./status.ts";

export type { Route };

/** A request the mock got. */
export interface MockCall {
  readonly method: string;
  readonly url: string;
  /** What each `:name` of the route was. */
  readonly params: Readonly<Record<string, string>>;
  readonly search: URLSearchParams;
  readonly headers: Headers;
  /** The body as text. */
  readonly body: string;
}

/** One server-sent event of a mock. */
export interface MockEvent {
  readonly data: unknown;
  /** `"message"` when left out. */
  readonly event?: string;
  readonly id?: string;
}

/** What a route answers. More than one: in this order, and the last one from then on. */
export interface Answers {
  /** Answer with a status and, as JSON, this data. */
  reply(status: HttpStatus, data?: unknown, headers?: Readonly<Record<string, string>>): Answers;
  /** Answer with whatever this makes of the request. */
  reply(answer: (call: MockCall) => Response | Promise<Response>): Answers;
  /**
   * Answer with server-sent events, then end the connection; with `cut`, as
   * if it broke off. `data` that isn't text is sent as JSON. When a stream
   * connects again after the last of its answers, the server says that there
   * is no more, so a test comes to its end.
   */
  events(events: readonly MockEvent[], options?: { readonly cut?: boolean }): Answers;
  /** Answer with these values as JSON, one on each line; with `cut`, as if the connection broke off after them. */
  lines(values: readonly unknown[], options?: { readonly cut?: boolean }): Answers;
  /** Fail as if there were no connection, or the time had run out: without waiting for it. */
  fail(kind: "network" | "timeout"): Answers;
}

/** What {@link mockFetch} makes: give it to a client or a request as `fetch`. */
export interface MockFetch extends Mock {
  /** Set up answers. The route set up last wins. */
  on(route: Route): Answers;
  /** Every request so far. */
  readonly calls: readonly MockCall[];
  /** Forget all answers and calls. */
  reset(): void;
}

type Answer = (call: MockCall, control: MockControl) => Response | Promise<Response>;
interface Entry {
  readonly route: string;
  readonly matches: (method: string, url: URL, basePath: string) => Record<string, string> | undefined;
  readonly answers: Answer[];
  used: number;
  /** Its last answer is a stream, which comes once. */
  once: boolean;
}

/**
 * A `fetch()` for tests. A request nobody set up makes the test fail with a
 * message, and retries don't wait.
 *
 * @example
 * ```ts
 * const mock = mockFetch();
 * const api = createClient({ baseUrl: "/api", fetch: mock });
 * mock.on("GET /users/:id").reply(404);
 * ```
 *
 * @param options - `origin`: where relative URLs belong when the test has no page; `"http://localhost"` when left out
 */
export function mockFetch(options: { readonly origin?: string } = {}): MockFetch {
  const entries: Entry[] = [];
  const calls: MockCall[] = [];
  return {
    origin: options.origin ?? "http://localhost",
    calls,
    reset() {
      entries.length = 0;
      calls.length = 0;
    },
    on(route) {
      const entry: Entry = { route, matches: matcher(route), answers: [], used: 0, once: false };
      entries.unshift(entry);
      const add = (answer: Answer, once: boolean = false): Answers => {
        entry.answers.push(answer);
        entry.once = once;
        return answers;
      };
      const answers: Answers = {
        reply(first: HttpStatus | ((call: MockCall) => Response | Promise<Response>), data?: unknown, headers?: Readonly<Record<string, string>>) {
          return add(typeof first === "function" ? first : () => respond(first, data, headers));
        },
        events: (events, how) => add(() => streamed("text/event-stream", events.map(asEvent), how), true),
        lines: (values, how) => add(() => streamed("application/x-ndjson", values.map((value) => `${JSON.stringify(value)}\n`), how)),
        fail(kind) {
          return add((_, control) => {
            if (kind === "timeout") control.expire();
            throw new TypeError(`mockFetch: ${kind}`);
          });
        },
      };
      return answers;
    },
    async answer(request, control) {
      const url = new URL(request.url);
      const body = await request.text();
      for (const entry of entries) {
        const params = entry.matches(request.method, url, control.basePath);
        const answer = entry.answers[Math.min(entry.used, entry.answers.length - 1)];
        if (params === undefined || answer === undefined) continue;
        entry.used++;
        const call: MockCall = { method: request.method, url: request.url, params, search: url.searchParams, headers: request.headers, body };
        calls.push(call);
        request.signal.throwIfAborted();
        return entry.once && entry.used > entry.answers.length ? new Response(null, { status: 204 }) : answer(call, control);
      }
      const known = entries.map((entry) => entry.route).join(", ") || "nothing";
      const error = new Error(`mockFetch has no answer for ${request.method} ${url.pathname}. It has: ${known}`);
      control.bug(error);
      throw error;
    },
  };
}

/** Whether a request is for a route, and its parameters. */
function matcher(route: string): Entry["matches"] {
  const space = route.indexOf(" ");
  const method = route.slice(0, space), path = route.slice(space + 1);
  const absolute = !path.startsWith("/");
  const segments = path.split("/");
  return (sent, url, basePath) => {
    if (sent !== method) return undefined;
    const found = (absolute ? url.origin + url.pathname : url.pathname.slice(basePath.length) || "/").split("/");
    if (found.length !== segments.length) return undefined;
    const params: Record<string, string> = {};
    for (const [i, segment] of segments.entries()) {
      const got = found[i] ?? "";
      if (segment.startsWith(":")) params[segment.slice(1)] = decodeURIComponent(got);
      else if (segment !== got && encodeURI(segment) !== got) return undefined;
    }
    return params;
  };
}

const asEvent = ({ data, event, id }: MockEvent): string => [
  ...(event === undefined ? [] : [`event: ${event}`]),
  ...(id === undefined ? [] : [`id: ${id}`]),
  ...(typeof data === "string" ? data : JSON.stringify(data)).split("\n").map((line) => `data: ${line}`),
].join("\n") + "\n\n";

function streamed(contentType: string, parts: readonly string[], { cut = false }: { readonly cut?: boolean } = {}): Response {
  let next = 0;
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    pull(controller) {
      const part = parts[next++];
      if (part !== undefined) controller.enqueue(encoder.encode(part));
      else if (cut) controller.error(new TypeError("mockFetch: the connection broke off"));
      else controller.close();
    },
  }), { headers: { "Content-Type": contentType } });
}

function respond(status: HttpStatus, data: unknown, headers: Readonly<Record<string, string>> = {}): Response {
  const body = data === undefined ? null : JSON.stringify(data);
  return responseOf(status, { ...(body !== null && { "Content-Type": "application/json" }), ...headers }, body);
}
