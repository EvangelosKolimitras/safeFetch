/**
 * Answers for tests, without a network. Each way a request can fail is one
 * line to set up, so each branch of a `match()` can be tested.
 *
 * @example
 * ```ts
 * import { createClient } from "safefetch";
 * import { mockFetch } from "safefetch/testing";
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
import type { HttpMethod } from "./method.ts";
import type { HttpStatus } from "./status.ts";

/** Which requests an answer is for: a method and the path as the client gets it, parameters and all. */
export type Route = `${HttpMethod} ${"/" | "http://" | "https://"}${string}`;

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

/** What a route answers. More than one: in this order, and the last one from then on. */
export interface Answers {
  /** Answer with a status and, as JSON, this data. */
  reply(status: HttpStatus, data?: unknown, headers?: Readonly<Record<string, string>>): Answers;
  /** Answer with whatever this makes of the request. */
  reply(answer: (call: MockCall) => Response | Promise<Response>): Answers;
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
}

/**
 * A `fetch()` for tests. A request nobody set up makes the test fail with a
 * message, and retries don't wait.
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
      const entry: Entry = { route, matches: matcher(route), answers: [], used: 0 };
      entries.unshift(entry);
      const answers: Answers = {
        reply(first: HttpStatus | ((call: MockCall) => Response | Promise<Response>), data?: unknown, headers?: Readonly<Record<string, string>>) {
          entry.answers.push(typeof first === "function" ? first : () => respond(first, data, headers));
          return answers;
        },
        fail(kind) {
          entry.answers.push((_, control) => {
            if (kind === "timeout") control.expire();
            throw new TypeError(`mockFetch: ${kind}`);
          });
          return answers;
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
        return answer(call, control);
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

function respond(status: HttpStatus, data: unknown, headers: Readonly<Record<string, string>> = {}): Response {
  const body = data === undefined || status === 204 || status === 205 || status === 304 ? null : JSON.stringify(data);
  const init = { headers: { ...(body !== null && { "Content-Type": "application/json" }), ...headers } };
  if (status >= 200 && status <= 599) return new Response(body, { ...init, status });
  // Servers send these, and `new Response()` refuses them
  return Object.defineProperties(new Response(body, init), { status: { value: status }, ok: { value: false } });
}
