/** The server the pages in `page.ts` talk to. It writes down what it got, so a page can ask. */
import type { Server } from "bun";

/** What one page found: each check with what it gave and what it should give. */
export interface Finding {
  readonly name: string;
  readonly got: unknown;
  readonly want: unknown;
}
export interface Served {
  /** The page's address, with the version of HTTP it should see, and whether the browser misses it when an answer breaks off. */
  url(protocol: string, deaf: boolean): string;
  stop(): void;
}

const encoder = new TextEncoder();

export function serve(js: string, done: (findings: readonly Finding[]) => void, tls?: { readonly key: string; readonly cert: string }, quic?: number): Served {
  const counts = new Map<string, number>();
  const closed = new Set<string>();
  /** How often this page came here. */
  const count = (url: URL): number => {
    const key = url.pathname + url.search, now = (counts.get(key) ?? 0) + 1;
    counts.set(key, now);
    return now;
  };
  /** A body in pieces; then it ends, breaks off, or nothing comes any more. */
  const pieces = (id: string, end: "close" | "cut" | "hang", ...texts: readonly string[]): ReadableStream => {
    let next = 0;
    return new ReadableStream({
      async pull(controller) {
        const text = texts[next++];
        if (text !== undefined) return controller.enqueue(encoder.encode(text));
        if (end === "close") return controller.close();
        if (end === "hang") return new Promise(() => {});
        // Let what was sent arrive and be read first, also on a slow machine: what breaks off takes the unread part with it
        await Bun.sleep(500);
        // Bun prints any other reason
        controller.error(undefined);
      },
      cancel: () => void closed.add(id),
    });
  };

  async function answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const [, route = "", detail = ""] = url.pathname.split("/");
    const id = url.searchParams.get("id") ?? "";
    const sse = { headers: { "Content-Type": "text/event-stream" } };
    switch (route) {
      case "": return new Response("<!doctype html><title>safeFetch</title><script type=module src=/js></script>", { headers: { "Content-Type": "text/html" } });
      case "js": return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      case "done": done(await request.json() as Finding[]); return new Response(null, { status: 204 });
      case "count": return Response.json(counts.get(url.searchParams.get("of") ?? "") ?? 0);
      case "closed": return Response.json(closed.has(detail));
      case "user": return Response.json({ id: 1, name: "Ada" }, { headers: { "X-Hidden": "1", "X-Shown": "2", "Access-Control-Expose-Headers": "X-Shown" } });
      case "counted": count(url); await Bun.sleep(100); return Response.json(1);
      case "cached": return Response.json(count(url), { headers: { "Cache-Control": "max-age=1000" } });
      case "text": return new Response("hello");
      case "html": return new Response("<h1>Log in</h1>", { headers: { "Content-Type": "text/html" } });
      case "status": return Response.json({ fields: ["name"] }, { status: Number(detail), headers: { "WWW-Authenticate": 'Bearer realm="api"', "Retry-After": "7" } });
      // As most servers do. One that answers before it has read the file is another matter: see "early"
      case "refused": await request.arrayBuffer(); return new Response("", { status: 413 });
      case "early": return new Response("", { status: 413 });
      case "empty": return new Response(null, { status: 204 });
      case "flaky": return count(url) < 3 ? new Response("", { status: 503 }) : Response.json("at last");
      case "echo": return Response.json({ method: request.method, path: url.pathname, type: request.headers.get("content-type")?.split(";")[0], size: (await request.arrayBuffer()).byteLength });
      case "slow": await Bun.sleep(3000); return Response.json(1);
      case "slow-body": return new Response(pieces(id, "hang", "[1,"));
      case "cut": return new Response(pieces(id, "cut", "[1,"));
      case "moved": return Response.redirect(detail === "" ? "/user" : `${url.protocol}//${decodeURIComponent(detail)}/user`, 302);
      case "token": return request.headers.get("authorization") === "Bearer new" ? Response.json(count(url)) : new Response("", { status: 401 });
      case "refresh": count(url); await Bun.sleep(50); return Response.json("new");
      case "big": return new Response(new Uint8Array(3_000_000), { headers: { "Content-Type": "image/png" } });
      case "zip": return new Response(Bun.gzipSync(new Uint8Array(100_000)), { headers: { "Content-Encoding": "gzip" } });
      case "lines": return new Response(pieces(id, detail === "cut" ? "cut" : "close", '{"a":1}\n{"a"', ":2}\n3"));
      case "sse": switch (detail) {
        case "again": return new Response(pieces(id, "close", `retry: 10\nid: ${Number(request.headers.get("last-event-id") ?? "0") + 1}\ndata: "${request.headers.get("last-event-id")}"\n\n`), sse);
        case "until": return new Response(pieces(id, "close", "data: 1\n\nda", "ta: 2\r\n\r\n", "data: [DONE]\n\n"), sse);
        case "cut": return new Response(pieces(id, "cut", "data: 1\n\n"), sse);
        default: return new Response(pieces(id, "hang", "data: 1\n\n"), sse);
      }
      default: return new Response("no such route", { status: 404 });
    }
  }

  const server: Server<undefined> = Bun.serve({
    port: quic ?? 0, idleTimeout: 0, ...(tls && { tls, http2: true, http3: quic !== undefined }),
    async fetch(request) {
      const url = new URL(request.url);
      const preflight = request.method === "OPTIONS" && request.headers.has("access-control-request-method");
      const response = preflight ? new Response(null, { status: 204 }) : await answer(request);
      if (url.searchParams.has("closed-off")) return response;
      const origin = request.headers.get("origin");
      if (origin !== null) response.headers.set("Access-Control-Allow-Origin", origin);
      response.headers.set("Access-Control-Allow-Headers", "authorization, content-type, last-event-id");
      response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, QUERY");
      if (url.searchParams.has("timing")) response.headers.set("Timing-Allow-Origin", "*");
      return response;
    },
  });
  return { url: (protocol, deaf) => `${tls === undefined ? "http" : "https"}://localhost:${server.port}/?${new URLSearchParams({ protocol, ...(deaf && { deaf: "" }) })}`, stop: () => void server.stop(true) };
}
