/** The versions of HTTP, by the names browsers report them with. */
export type HttpVersion = "http/0.9" | "http/1.0" | "http/1.1" | "h2" | "h2c" | "h3";

/** HTTP/3, which goes over QUIC and is always encrypted. */
export interface Http3Transport {
  /** The version of HTTP. */
  readonly protocol: "h3";
  /** What carries it. QUIC goes over UDP. */
  readonly over: "quic";
  /** Whether the connection is, as far as the server or a proxy in front of it. */
  readonly encrypted: true;
}
/** HTTP/2. */
export interface Http2Transport {
  /** The version of HTTP. */
  readonly protocol: "h2";
  /** What carries it. */
  readonly over: "tcp";
  /** Whether the connection is, as far as the server or a proxy in front of it. */
  readonly encrypted: true;
}
/** HTTP/2 without encryption. Browsers don't speak it. */
export interface ClearHttp2Transport {
  /** The version of HTTP. */
  readonly protocol: "h2c";
  /** What carries it. */
  readonly over: "tcp";
  /** Whether the connection is. */
  readonly encrypted: false;
}
/** HTTP/1.1, or older. */
export interface Http1Transport {
  /** The version of HTTP. */
  readonly protocol: "http/0.9" | "http/1.0" | "http/1.1";
  /** What carries it. */
  readonly over: "tcp";
  /** Whether the connection is, as far as the server or a proxy in front of it. */
  readonly encrypted: boolean;
}

/** How an answer came, told apart by `protocol`. */
export type Transport = Http3Transport | Http2Transport | ClearHttp2Transport | Http1Transport;

/** What a browser says about one request, once its answer is complete. */
export type Entry = Pick<PerformanceResourceTiming, "name" | "startTime" | "initiatorType" | "nextHopProtocol"> & { /** TypeScript doesn't know it yet, and neither does every browser. */ readonly deliveryType?: string };

/** An answer is looked up as soon as it is there, so older ones can go. */
const MOST = 250;
/** How long an answer without a body waits to hear how it came, in milliseconds. It is there sooner, unless something is wrong. */
const PATIENCE = 100;
let heard: readonly Entry[] = [];
/** Whether there is anything to hear: only browsers say the version. */
let speaks = false;
let observer: PerformanceObserver | undefined;
/** Those who wait for what comes next. */
let waiting: (() => void)[] = [];

/** Keep what was said. */
export function hear(entries: readonly object[]): void {
  // Node has entries too, without a version
  const told = (entries as readonly Entry[]).filter((entry) => typeof entry.nextHopProtocol === "string");
  speaks ||= told.length > 0;
  heard = [...heard, ...told.filter(({ initiatorType }) => /^(fetch|xml)/.test(initiatorType))].slice(-MOST);
  if (told.length === 0) return;
  const woken = waiting;
  waiting = [];
  for (const wake of woken) wake();
}

/** Safari keeps the `#fragment`, the others don't. */
const bare = (url: string): string => url.replace(/#.*/, "");

/** Whether an answer has no body, whatever its `body` says: Firefox gives an empty one. */
export const isBare = (status: number): boolean => status === 204 || status === 205 || status === 304;

/** Finds out how one try's answer came. */
export class Trace {
  readonly #url: string;
  // Clocks in a browser are rounded
  readonly #since: number = performance.now() - 1;
  /** Where the answer came from in the end. */
  #from = "";
  #entries: readonly Entry[] = [];
  /** Nothing follows the headers, so the answer is there before the browser is done with it. */
  #isBare: boolean;

  constructor(url: string, method = "GET") {
    this.#url = bare(url);
    this.#isBare = method === "HEAD";
    // An observer, since the list a page keeps by itself is full after 250 files
    if (observer === undefined && typeof PerformanceObserver === "function" && PerformanceObserver.supportedEntryTypes.includes("resource")) {
      observer = new PerformanceObserver((list) => hear(list.getEntries()));
      observer.observe({ type: "resource", buffered: true });
    }
  }

  /** The answer began. */
  answered({ url, status }: Response): void {
    this.#from = url || this.#url;
    this.#isBare ||= isBare(status);
  }

  /** Wait until the browser has said it: a moment without a body, and one task in Safari when its own list is full. */
  async settle(): Promise<void> {
    if (this.#find() || !speaks) return;
    await new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.addEventListener("message", resolve);
      port1.start();
      port2.postMessage(0);
    });
    const end = performance.now() + PATIENCE;
    for (let left = PATIENCE; this.#isBare && left > 0 && !this.#find(); left = end - performance.now()) {
      // oxlint-disable-next-line no-await-in-loop -- each waits for the next thing the browser says
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        waiting.push(() => { clearTimeout(timer); resolve(); });
      });
    }
  }

  #find(): Entry | undefined {
    if (this.#entries.length === 0) {
      hear(observer?.takeRecords() ?? []);
      this.#entries = heard.filter(({ name, startTime }) => startTime >= this.#since && bare(name) === this.#url);
    }
    return this.#entries[0];
  }

  /** How the answer came; `undefined` when the browser doesn't say, or not yet. */
  get transport(): Transport | undefined {
    const { nextHopProtocol: protocol = "", deliveryType } = this.#find() ?? {};
    // The same request twice at once can't be told apart, which matters only if they came in different ways
    if (!/^(http\/(0\.9|1\.[01])|h2c?|h3)$/.test(protocol) || deliveryType === "cache" || this.#entries.some((twin) => twin.nextHopProtocol !== protocol)) return undefined;
    return { protocol, over: protocol === "h3" ? "quic" : "tcp", encrypted: protocol.startsWith("http") ? this.#from.startsWith("https") : protocol !== "h2c" } as Transport;
  }
}
