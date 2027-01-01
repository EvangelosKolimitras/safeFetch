/** Runs the library on a page and says what it did. The tests in Bun go deeper: this is for what depends on the browser. */
import { array, number, object, string } from "../../src/check.ts";
import { bearer, createClient, safeFetch, type Result } from "../../src/index.ts";
import { upload } from "../../src/upload.ts";
import type { Finding } from "./serve.ts";

const asked = new URLSearchParams(location.search);
const protocol = asked.get("protocol") ?? "";
/** What comes when an answer breaks off. An engine that doesn't notice leaves it to the time limit. */
const broken = (limit: string): unknown[] => (asked.has("deaf") ? ["timeout", limit] : ["network"]);
/** The same server, which for the browser is another origin. */
const other = `${location.protocol}//127.0.0.1:${location.port}`;
const findings: Finding[] = [];
const User = object({ id: number, name: string });
const here = { protocol, over: protocol === "h3" ? "quic" : "tcp", encrypted: location.protocol === "https:" };
const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

/** The data, or what went wrong in short. */
function brief(result: Result<unknown>): unknown {
  if (result.ok) return result.data;
  const { error } = result;
  return [error.kind, ...("code" in error ? [error.code] : []), ...("limit" in error ? [error.limit] : []), ...("reason" in error ? [error.reason] : [])];
}
/** How it came; if it failed, why. */
const via = (result: Result<unknown>): unknown => (result.ok ? result.transport : brief(result));
async function collect(stream: AsyncIterable<Result<unknown>>, most = Infinity): Promise<unknown[]> {
  const got: unknown[] = [];
  for await (const item of stream) if (got.push(brief(item)) >= most) break;
  return got;
}
async function check(name: string, want: unknown, run: () => Promise<unknown>): Promise<void> {
  let got: unknown;
  try {
    got = await Promise.race([run(), wait(8000).then(() => "no end after 8 s")]);
  } catch (error) {
    got = `threw ${String(error)}`;
  }
  findings.push({ name, got, want });
}

const api = createClient({ baseUrl: "/", timeout: "5s", retry: 0 });
const countOf = async (of: string): Promise<unknown> => brief(await api.get("/count", { search: { of } }));
const big = new Blob([new Uint8Array(2_000_000)], { type: "image/png" });

/** An upload, and whether its progress makes sense: it starts at nothing, and only grows. */
async function uploaded(url: string, options: { readonly method?: "PUT"; readonly signal?: AbortSignal; readonly timeout?: "300ms" | "2s" } = {}): Promise<unknown[]> {
  const seen: number[] = [];
  const sent = await upload(url as "/echo", { body: big, ...options, onUpload: ({ loaded, total }) => void seen.push(total === big.size ? loaded : Number.NaN) });
  return [brief(sent), seen[0], seen.every((one, i) => one >= (seen[i - 1] ?? 0)), sent.ok ? seen.at(-1) : undefined];
}

await Promise.all([
  // Answers
  check("JSON", { id: 1, name: "Ada" }, async () => brief(await api.get("/user", { schema: User }))),
  check("text", "hello", async () => brief(await api.get("/text", { as: "text" }))),
  check("a blob", ["image/png", 3_000_000], async () => { const got = await api.get("/big", { as: "blob" }); return got.ok && [got.data.type, got.data.size]; }),
  check("HEAD", [200, null], async () => { const got = await api.head("/user"); return got.ok && [got.code, got.data ?? null]; }),
  check("QUERY", { method: "QUERY", path: "/echo", type: "application/json", size: 7 }, async () => brief(await api.query("/echo", { json: { a: 1 } }))),
  check("a parameter is encoded", "/echo/a%2Fb%20%C3%A9", async () => { const got = await api.get("/echo/:name", { params: { name: "a/b é" }, schema: object({ path: string }) }); return got.ok && got.data.path; }),
  check("headers of another origin", [200, "2", null], async () => { const got = await safeFetch(`${other}/user` as "/user"); return got.ok && [got.code, got.headers.get("X-Shown"), got.headers.get("X-Hidden")]; }),

  // Failures
  check("a 422", [["name"]], async () => { const got = await api.get("/status/422", { errors: { 422: object({ fields: array(string) }) } }); return got.ok || got.match({ 422: (e) => [e.data.fields], _: (e) => e.message }); }),
  check("a 401", ["Bearer", "api"], async () => { const got = await api.get("/status/401"); return got.ok || got.match({ 401: (e) => [e.challenges?.[0]?.scheme, e.challenges?.[0]?.realm], _: (e) => e.message }); }),
  check("a 503", 7000, async () => { const got = await api.get("/status/503"); return got.ok || got.match({ 503: (e) => e.retryAfter, _: (e) => e.message }); }),
  check("HTML", ["parse", 200], async () => brief(await api.get("/html"))),
  check("other JSON", ["invalid-data", 200], async () => brief(await api.get("/user", { schema: string }))),
  check("nobody there", ["network"], async () => brief(await safeFetch(`${location.protocol}//localhost:9` as "/", { retry: 0 }))),
  check("no CORS", ["network"], async () => brief(await safeFetch(`${other}/user?closed-off` as "/user", { retry: 0 }))),
  check("a body that breaks off", broken("attempt"), async () => brief(await api.get("/cut", { timeout: "2s" }))),
  check("sent elsewhere, refused", ["network"], async () => brief(await api.get("/moved", { redirect: "error" }))),
  check("aborted before", ["aborted", "left"], async () => brief(await api.get("/user", { signal: AbortSignal.abort("left") }))),
  check("aborted on its way", ["aborted", "left"], async () => { const own = new AbortController(); setTimeout(() => { own.abort("left"); }, 100); return brief(await api.get("/slow", { signal: own.signal })); }),
  check("aborted in its body", ["aborted", "left"], async () => { const own = new AbortController(); setTimeout(() => { own.abort("left"); }, 300); return brief(await api.get("/slow-body", { signal: own.signal })); }),
  check("AbortSignal.timeout()", ["timeout", "signal"], async () => brief(await api.get("/slow", { signal: AbortSignal.timeout(100) }))),
  check("timeout", ["timeout", "attempt"], async () => brief(await api.get("/slow", { timeout: "100ms" }))),
  check("timeout in its body", ["timeout", "attempt"], async () => brief(await api.get("/slow-body?id=timeout", { timeout: "300ms" }))),
  check("totalTimeout", ["timeout", "total"], async () => brief(await api.get("/slow", { totalTimeout: "100ms" }))),

  // What a client does
  check("tried again", "at last", async () => brief(await api.get("/flaky", { retry: 2 }))),
  check("one refresh for all", [[1, 2, 3], 1], async () => {
    const auth = bearer({ token: "old", refresh: async () => { const got = await api.get("/refresh", { schema: string }); return got.ok ? got.data : got; } });
    const all = await Promise.all([1, 2, 3].map(() => api.get("/token", { auth, schema: number })));
    return [all.map(brief).toSorted((a, b) => Number(a) - Number(b)), await countOf("/refresh")];
  }),
  check("sent once, also when one leaves", [["aborted", "left"], 1, 1], async () => {
    const own = new AbortController();
    const two = [api.get("/counted?once", { dedupe: true, signal: own.signal }), api.get("/counted?once", { dedupe: true })] as const;
    own.abort("left");
    return [brief(await two[0]), brief(await two[1]), await countOf("/counted?once")];
  }),
  check("cached", 1, async () => { for (let i = 0; i < 2; i++) await api.get("/counted?kept", { cacheFor: "1m", as: "none" }); return countOf("/counted?kept"); }),

  // Streams
  check("events until the end", [1, 2], () => collect(api.sse("/sse/until", { until: "[DONE]" }))),
  check("events go on", ["null", "1", "2"], () => collect(api.sse("/sse/again", { retry: 3 }), 3)),
  check("events cut off", [1, broken("idle")], () => collect(api.sse("/sse/cut", { reconnect: false, idleTimeout: "2s" }))),
  check("events stand still", [1, ["timeout", "idle"]], () => collect(api.sse("/sse/quiet", { reconnect: false, idleTimeout: "300ms" }))),
  check("events of another origin", [1, 2], () => collect(createClient({ baseUrl: other as "https://a.b" }).sse("/sse/until", { until: "[DONE]" }))),
  check("a loop left early closes its connection", [[1], true], async () => {
    const got = await collect(api.sse("/sse/quiet?id=left"), 1);
    for (let i = 0; i < 120; i++) { if (brief(await api.get("/closed/left")) === true) break; await wait(50); }
    return [got, brief(await api.get("/closed/left"))];
  }),
  check("lines", [{ a: 1 }, { a: 2 }, 3], () => collect(api.ndjson("/lines"))),
  check("lines cut off", [{ a: 1 }, { a: 2 }, broken("idle")], () => collect(api.ndjson("/lines/cut", { idleTimeout: "2s" }))),

  // Progress
  check("a download", [{ loaded: 0, total: 3_000_000 }, { loaded: 3_000_000, total: 3_000_000 }], async () => { const seen: unknown[] = []; await api.get("/big", { as: "blob", onDownload: (now) => void seen.push(now) }); return [seen[0], seen.at(-1)]; }),
  check("a packed download", { loaded: 100_000 }, async () => { let last: unknown; await api.get("/zip", { as: "blob", onDownload: (now) => { last = now; } }); return last; }),
  check("an upload", [{ method: "PUT", path: "/echo", type: "image/png", size: big.size }, 0, true, big.size], () => uploaded("/echo", { method: "PUT" })),
  check("an upload to another origin", [{ method: "POST", path: "/echo", type: "image/png", size: big.size }, 0, true, big.size], () => uploaded(`${other}/echo`)),
  check("an upload refused", ["http", 413], async () => (await uploaded("/refused"))[0]),
  // Safari may say that the connection broke, and over HTTP/3 a browser may get stuck. What counts is that it ends, and how
  check("an upload refused before it is read", true, async () => { const [got] = await uploaded("/early", { timeout: "2s" }); return [["http", 413], ["network"], ["timeout", "attempt"]].some((one) => String(one) === String(got)) || got; }),
  check("an upload without CORS", ["network"], async () => (await uploaded(`${other}/echo?closed-off`))[0]),
  check("an upload aborted", ["timeout", "signal"], async () => (await uploaded("/slow", { signal: AbortSignal.timeout(100) }))[0]),
  check("an upload with a timeout", ["timeout", "attempt"], async () => (await uploaded("/slow", { timeout: "300ms" }))[0]),
  check("a form with progress", "multipart/form-data", async () => { const form = new FormData(); form.set("file", big, "a.png"); const got = await upload("/echo", { body: form, onUpload: () => {}, schema: object({ type: string }) }); return got.ok && got.data.type; }),

  // How it came
  check("transport: an answer", here, async () => via(await api.get("/user?t=1", { schema: User }))),
  check("transport: a blob", here, async () => via(await api.get("/big?t=1", { as: "blob" }))),
  check("transport: no body", here, async () => via(await api.head("/user?t=2"))),
  check("transport: a 204", here, async () => via(await api.get("/empty", { as: "none" }))),
  check("transport: a 204, read", here, async () => via(await api.get("/empty?t=1", { as: "text" }))),
  check("transport: a failure without a body", here, async () => { const got = await api.head("/status/404"); return got.ok || got.match({ http: (e) => e.transport, _: (e) => e.message }); }),
  check("transport: a failure", here, async () => { const got = await api.get("/status/404"); return got.ok || got.match({ http: (e) => e.transport, _: (e) => e.message }); }),
  check("transport: a URL with a #", here, async () => via(await safeFetch("/user?t=3#part"))),
  check("transport: sent elsewhere", here, async () => via(await api.get("/moved?t=1"))),
  check("transport: an upload", here, async () => via(await upload("/echo?t=1", { body: "a", onUpload: () => {} }))),
  check("transport: a shared answer", [here, here], async () => (await Promise.all([1, 2].map(() => api.get("/counted?t=1", { dedupe: true })))).map(via)),
  check("transport: the same twice at once", [here, here], async () => (await Promise.all([1, 2].map(() => api.get("/counted?t=2")))).map(via)),
  check("transport: from the client's cache", [here, undefined], async () => [via(await api.get("/counted?t=3", { cacheFor: "1m" })), via(await api.get("/counted?t=3", { cacheFor: "1m" }))]),
  check("transport: another origin", undefined, async () => via(await safeFetch(`${other}/user?t=4` as "/user"))),
  check("transport: another origin that allows it", protocol === "h3" ? { ...here, protocol: "h2", over: "tcp" } : here, async () => { return via(await safeFetch(`${other}/user?timing&t=5` as "/user")); }),
  check("transport: a Response, once it is read", here, async () => { const got = await api.get("/big?t=2", { as: "response" }); if (!got.ok) return brief(got); await got.data.blob(); await wait(50); return got.transport; }),
]);
// By itself, since it changes the page
await check("transport: on a page with a full list", [here, here], async () => {
  performance.setResourceTimingBufferSize(1);
  const got = [];
  for (const t of [6, 7]) got.push(via(await api.get(`/user?t=${t}` as "/user")));
  return got;
});

// oxlint-disable-next-line safefetch/no-raw-fetch -- what checks the library doesn't rest on it
await fetch("/done", { method: "POST", body: JSON.stringify(findings) });
