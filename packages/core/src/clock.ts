/** Why a request ended before its answer was there. */
export type Ended =
  | { readonly kind: "timeout"; readonly limit: "attempt" | "total" | "signal"; readonly why: string }
  | { readonly kind: "aborted"; readonly reason: unknown; readonly why: string };

/** What a {@link Clock} aborts with, so it can tell its own reason from any other. */
class Expired {
  readonly limit: "attempt" | "total";
  constructor(limit: "attempt" | "total") {
    this.limit = limit;
  }
}

/** A time limit and the signal it belongs to, in one. */
export class Clock {
  readonly signal: AbortSignal;
  readonly #own = new AbortController();
  readonly #limit: "attempt" | "total";
  readonly #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(limit: "attempt" | "total", ms: number | undefined, signal: AbortSignal | undefined) {
    this.#limit = limit;
    this.signal = signal === undefined ? this.#own.signal : AbortSignal.any([signal, this.#own.signal]);
    if (ms !== undefined) this.#timer = setTimeout(() => this.expire(), ms);
  }

  /** The time is up. */
  expire(): void {
    this.#own.abort(new Expired(this.#limit));
  }

  /** Why the request ended early. Asked of the signal, never of what was thrown: that can be anything. */
  why(): Ended | undefined {
    if (!this.signal.aborted) return undefined;
    const reason: unknown = this.signal.reason;
    if (reason instanceof Expired) return { kind: "timeout", limit: reason.limit, why: `no complete answer in time (${reason.limit === "total" ? "totalTimeout" : "timeout"})` };
    const timedOut = typeof reason === "object" && reason !== null && "name" in reason && reason.name === "TimeoutError";
    return timedOut ? { kind: "timeout", limit: "signal", why: "its signal ran out of time" } : { kind: "aborted", reason, why: "aborted" };
  }

  /** What this gives, unless the request ends early: then it rejects. */
  race<T>(work: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const end = (): void => reject(new Error("ended"));
      if (this.signal.aborted) end();
      else this.signal.addEventListener("abort", end, { once: true });
      work.then(resolve, reject).finally(() => this.signal.removeEventListener("abort", end));
    });
  }

  /** Wait, or stop waiting when the request ends early. */
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.signal.aborted) return resolve();
      const done = (): void => {
        clearTimeout(timer);
        this.signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.signal.addEventListener("abort", done);
    });
  }

  stop(): void {
    clearTimeout(this.#timer);
  }
}
