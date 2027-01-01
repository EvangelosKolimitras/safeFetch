/** How an answer came. What browsers really say is checked in `browser/`: only they say it. */
import { beforeEach, expect, test } from "bun:test";
import { createClient, safeFetch, type Http1Transport, type Http3Transport, type HttpVersion, type Transport } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";
import { hear, Trace, type Entry } from "../src/transport.ts";
import { assertType, typeOnly, type Equal } from "./helpers.ts";
import { startServer } from "./server.ts";

const at = startServer();
let url = "", next = 0;
beforeEach(() => { url = `https://a.b/${next++}`; });

const entry = (nextHopProtocol: string, more: Partial<Entry> = {}): Entry => ({ name: url, startTime: performance.now(), initiatorType: "fetch", nextHopProtocol, ...more });
/** A request the browser said this about. */
function trace(...entries: readonly Entry[]): Transport | undefined {
  const one = new Trace(url);
  one.answered(new Response());
  hear(entries);
  return one.transport;
}

test("each version says what carries it, and whether it is encrypted", () => {
  expect(trace(entry("h3"))).toEqual({ protocol: "h3", over: "quic", encrypted: true });
  url += "/2";
  expect(trace(entry("h2"))).toEqual({ protocol: "h2", over: "tcp", encrypted: true });
  url += "/2c";
  expect(trace(entry("h2c"))).toEqual({ protocol: "h2c", over: "tcp", encrypted: false });
  url += "/1";
  expect(trace(entry("http/1.1"))).toEqual({ protocol: "http/1.1", over: "tcp", encrypted: true });
  url = "http://a.b/plain";
  expect(trace(entry("http/1.0"))).toEqual({ protocol: "http/1.0", over: "tcp", encrypted: false });
});

test("where it ended up says whether it is encrypted, not where it was sent", () => {
  const one = new Trace(url);
  one.answered(Object.defineProperty(new Response(), "url", { value: "http://a.b/elsewhere" }));
  hear([entry("http/1.1")]);
  expect(one.transport).toMatchObject({ encrypted: false });
});

test("nothing is guessed", () => {
  // Another origin, a name nobody knows, a cache
  for (const said of [entry(""), entry("h3-29"), entry("http/1.1\n"), entry("h2", { deliveryType: "cache" })]) {
    url += "/";
    expect(trace({ ...said, name: url })).toBeUndefined();
  }
  url += "/";
  expect(trace()).toBeUndefined();
  // An earlier request, another URL, an image
  url += "/";
  expect(trace(entry("h2", { startTime: performance.now() - 1000 }), entry("h2", { name: `${url}?a` }), entry("h2", { initiatorType: "img" }))).toBeUndefined();
});

test("the same request twice at once is told only if both came the same way", () => {
  expect(trace(entry("h2"), entry("h2"))).toMatchObject({ protocol: "h2" });
  url += "/";
  expect(trace(entry("h2"), entry("h3"))).toBeUndefined();
});

test("a fragment makes no difference, whether the browser keeps it or not", () => {
  const one = new Trace(`${url}#a`), two = new Trace(url);
  hear([entry("h2", { name: `${url}#b` })]);
  expect([one.transport?.protocol, two.transport?.protocol]).toEqual(["h2", "h2"]);
});

test("once it is known it stays, however many requests follow", () => {
  const one = new Trace(url);
  expect(one.transport).toBeUndefined();
  hear([entry("h2")]);
  expect(one.transport).toMatchObject({ protocol: "h2" });
  hear(Array.from({ length: 1000 }, () => entry("h3")));
  expect(one.transport).toMatchObject({ protocol: "h2" });
});

test("what comes a moment late is waited for", async () => {
  hear([entry("h2", { name: "https://a.b/other" })]);
  const one = new Trace(url);
  const { port1, port2 } = new MessageChannel();
  port1.addEventListener("message", () => { hear([entry("h2")]); port1.close(); });
  port1.start();
  port2.postMessage(0);
  await one.settle();
  expect(one.transport).toMatchObject({ protocol: "h2" });
});

test("without a body it is waited for longer, but not for long", async () => {
  hear([entry("h2", { name: "https://a.b/other" })]);
  const head = new Trace(url, "HEAD"), empty = new Trace(url), full = new Trace(url);
  empty.answered(new Response(null, { status: 204 }));
  full.answered(new Response("a"));
  await full.settle();
  // What others get doesn't end it
  setTimeout(() => { hear([entry("h2", { name: "https://a.b/other" })]); }, 10);
  setTimeout(() => { hear([entry("h2")]); }, 30);
  expect(full.transport).toBeUndefined();
  await Promise.all([head.settle(), empty.settle()]);
  expect([head.transport?.protocol, empty.transport?.protocol]).toEqual(["h2", "h2"]);

  const never = new Trace(`${url}/never`, "HEAD"), start = performance.now();
  await never.settle();
  expect(never.transport).toBeUndefined();
  expect(performance.now() - start).toBeLessThan(1000);
});

test("outside a browser, and with a mock, there is none", async () => {
  const user = await safeFetch(`${at}/json`), gone = await safeFetch(`${at}/status/404`);
  expect(user.ok && "transport" in user && user.transport).toBeUndefined();
  expect(!gone.ok && gone.error.kind === "http" && gone.error.transport).toBeUndefined();
  const mock = mockFetch();
  mock.on("GET /a").reply(200, 1);
  const got = await createClient({ baseUrl: "/", fetch: mock }).get("/a");
  expect(got.ok && got.transport).toBeUndefined();
});

test("its type", () => {
  typeOnly(async () => {
    const user = await safeFetch("/a");
    // @ts-expect-error it may have failed
    void user.transport;
    if (!user.ok) return void user.match({ http: (e) => assertType<Equal<typeof e.transport, Transport | undefined>>(true), _: (e) => e.message });
    // @ts-expect-error not every browser says it
    void user.transport.protocol;
    const { transport } = user;
    if (transport === undefined) return;
    assertType<Equal<typeof transport.protocol, HttpVersion>>(true);
    if (transport.protocol === "h3") assertType<Equal<typeof transport, Http3Transport>>(true);
    if (transport.over === "quic") assertType<Equal<typeof transport.encrypted, true>>(true);
    if (!transport.encrypted && transport.protocol !== "h2c") assertType<Equal<typeof transport, Http1Transport>>(true);
    // @ts-expect-error there is no such version
    if (transport.protocol === "http/2") return;
    // @ts-expect-error read-only
    user.transport = undefined;
  });
  expect(true).toBe(true);
});
