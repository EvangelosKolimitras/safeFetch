import type { Clock } from "./clock.ts";
import { responseOf } from "./response.ts";
import type { Trace } from "./transport.ts";

/** A client keeps no more answers than this: the oldest go first. */
const MOST = 500;
/** Stands for any value of a parameter in a path given to `invalidate()`. */
export const ANY = "\0";

/** One request on its way. */
export interface Flight {
  readonly answer: Promise<Response>;
  readonly state: FlightState;
}
/** What everyone who waits for a {@link Flight} has to know of it. */
export interface FlightState {
  /** Something threw that isn't the network: a hook, or a mock nobody set up. */
  bug?: { readonly error: unknown };
  /** A mock says its time is up. */
  expired?: boolean;
  /** The random part of the wait before the next try. Those who failed together try again together, and share that too. */
  readonly jitter: number;
  /** How its answer came. A mock's came from nowhere. */
  readonly trace: Trace | undefined;
}

/** An answer read to its end, so any number of requests can have it. */
interface Answer {
  readonly code: number;
  readonly headers: Headers;
  readonly bytes: ArrayBuffer;
}
interface SharedFlight {
  readonly url: URL;
  readonly state: FlightState;
  readonly answer: Promise<Answer>;
  readonly controller: AbortController;
  waiting: number;
  done: boolean;
  /** Something changed on the server since it was sent: nobody else may have its answer. */
  stale: boolean;
}
interface Kept extends Answer {
  readonly url: URL;
  readonly at: number;
  readonly until: number;
}

/** The answers one client shares: those on their way, and those it keeps for a while. */
export class Shared {
  readonly #flights = new Map<string, SharedFlight>();
  readonly #kept = new Map<string, Kept>();

  /** An answer that isn't older than `ms`. */
  find(key: string, ms: number): Response | undefined {
    const kept = this.#kept.get(key);
    // Not performance.now(): it can stand still while the computer sleeps
    const age = Date.now() - (kept?.at ?? 0);
    return kept !== undefined && age >= 0 && age < ms ? copyOf(kept) : undefined;
  }

  /** Wait with the others for the same request if it is on its way, or start one. */
  join(key: string, url: URL, start: (signal: AbortSignal) => Flight, clock: Clock, keepFor: number | undefined): Flight {
    const flight = this.#flights.get(key) ?? this.#start(key, url, start);
    return { state: flight.state, answer: this.#wait(key, flight, clock, keepFor) };
  }

  #start(key: string, url: URL, start: (signal: AbortSignal) => Flight): SharedFlight {
    const controller = new AbortController();
    const { answer, state } = start(controller.signal);
    const flight: SharedFlight = {
      url, state, controller, waiting: 0, done: false, stale: false,
      answer: answer.then(readAll).finally(() => {
        flight.done = true;
        this.#leave(key, flight);
      }),
    };
    this.#flights.set(key, flight);
    return flight;
  }

  /** Wait for as long as the clock lets you. Once nobody waits, the request is aborted. */
  async #wait(key: string, flight: SharedFlight, clock: Clock, keepFor: number | undefined): Promise<Response> {
    flight.waiting++;
    try {
      const answer = await clock.race(flight.answer);
      if (keepFor !== undefined && !flight.stale && answer.code >= 200 && answer.code < 300) this.#keep(key, { ...answer, url: flight.url, at: Date.now(), until: Date.now() + keepFor });
      return copyOf(answer);
    } finally {
      if (--flight.waiting === 0 && !flight.done) {
        this.#leave(key, flight);
        flight.controller.abort();
      }
    }
  }

  /** Forget what is at this URL and beneath it, or everything. */
  forget(url?: URL): void {
    for (const [key, kept] of this.#kept) if (isUnder(url, kept.url)) this.#kept.delete(key);
    for (const [key, flight] of this.#flights) {
      if (!isUnder(url, flight.url)) continue;
      flight.stale = true;
      this.#flights.delete(key);
    }
  }

  #leave(key: string, flight: SharedFlight): void {
    if (this.#flights.get(key) === flight) this.#flights.delete(key);
  }

  #keep(key: string, answer: Kept): void {
    this.#kept.delete(key);
    this.#kept.set(key, answer);
    for (const [old, { until }] of this.#kept) if (until <= answer.at || this.#kept.size > MOST) this.#kept.delete(old);
  }
}

async function readAll(response: Response): Promise<Answer> {
  const { status: code, headers } = response;
  const bytes = await response.arrayBuffer().catch((error: unknown) => {
    // An error's status says more than a body that broke off
    if (response.ok) throw error;
    return new ArrayBuffer(0);
  });
  return { code, headers, bytes };
}

const copyOf = ({ code, headers, bytes }: Answer): Response => responseOf(code, headers, bytes);

function isUnder(pattern: URL | undefined, { origin, pathname }: URL): boolean {
  if (pattern === undefined) return true;
  const segments = pathname.split("/");
  return pattern.origin === origin && pattern.pathname.replace(/\/+$/, "").split("/").every((segment, i) => segment === segments[i] || (segment === encodeURIComponent(ANY) && segments[i] !== undefined));
}
