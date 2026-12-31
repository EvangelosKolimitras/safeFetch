import { afterAll } from "bun:test";

/** A server that fails in every way one can, for the tests of one file. */
export function startServer(): string {
  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const [, route = "", detail = ""] = url.pathname.split("/");
      switch (route) {
        case "json": return Response.json({ id: 1, name: "Ada" });
        case "text": return new Response("hello", { headers: { "Content-Type": "text/plain" } });
        case "html": return new Response("<h1>Log in</h1>", { headers: { "Content-Type": "text/html" } });
        case "empty": return new Response("");
        case "status": return new Response(url.searchParams.get("body") ?? `status ${detail}`, { status: Number(detail), headers: Object.fromEntries(new URLSearchParams(url.searchParams.get("headers") ?? "")) });
        case "bodyless": return new Response(null, { status: Number(detail) });
        case "echo": return Response.json({ method: request.method, headers: Object.fromEntries(request.headers), body: await request.text() });
        case "form": return Response.json([
          request.headers.get("content-type")?.split(";")[0],
          ...await Promise.all(([...(await request.formData()).entries()] as [string, string | File][]).map(async ([key, value]) => [key, typeof value === "string" ? value : `${value.name}: ${await value.text()}`])),
        ]);
        case "slow": await Bun.sleep(1000); return Response.json(1);
        case "slow-body": return new Response(new ReadableStream({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode("[1,"));
            await Bun.sleep(1000);
            try { controller.enqueue(new TextEncoder().encode("2]")); controller.close(); } catch { /* the client left */ }
          },
        }), { status: Number(detail || 200) });
        default: return new Response("no such route", { status: 404 });
      }
    },
  });
  afterAll(() => void server.stop(true));
  return server.url.origin;
}

/** One answer, written byte for byte: `Bun.serve` only sends well-formed ones. */
export function startRaw(answer: string): string {
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data(socket) { socket.write(answer); socket.end(); } } });
  afterAll(() => server.stop(true));
  return `http://127.0.0.1:${server.port}`;
}
