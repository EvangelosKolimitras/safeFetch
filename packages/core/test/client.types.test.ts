/** What a client's requests give, and which don't compile. `tsc` is the gate. */
import { expect, test } from "bun:test";
import { array, number, object, string, type Infer } from "../src/check.ts";
import { createClient, idempotencyKey, safeFetch, type Client, type Result } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";
import { assertType, typeOnly, type Equal } from "./helpers.ts";

const User = object({ id: number, name: string });
type User = Infer<typeof User>;
const Invalid = object({ fields: array(string) });
type Invalid = Infer<typeof Invalid>;
declare const text: string;

const api = createClient({ baseUrl: "https://api.test", errors: { 422: Invalid, 409: (value) => typeof value === "string" }, customHeaders: ["Tenant-Id"], origins: ["https://files.test"] });

type KindOf<P> = P extends Promise<Result<unknown, infer _E, infer K>> ? K : never;
type DataOf<P> = P extends Promise<infer R> ? Extract<R, { readonly ok: true }> extends { readonly data: infer D } ? D : never : never;
type Always = "invalid-request" | "network" | "http";

test("what the client declares reaches match()", () => {
  typeOnly(async () => {
    const user = await api.get("/users/:id", { params: { id: 1 }, schema: User });
    if (user.ok) return assertType<Equal<typeof user.data, User>>(true);
    user.match({
      422: (e) => assertType<Equal<typeof e.data, Invalid>>(true),
      409: (e) => assertType<Equal<typeof e.data, string>>(true),
      // @ts-expect-error nobody declared 404
      404: (e) => e.data,
      _: () => {},
    });
    const bare = await api.get("/users");
    if (!bare.ok) bare.match({ 422: (e) => e.data.fields, _: () => {} });
    const own = await api.post("/users", { json: { name: "Ada" }, errors: { 422: (value) => typeof value === "number", 404: Invalid }, schema: (value) => typeof value === "string" });
    if (own.ok) return assertType<Equal<typeof own.data, string>>(true);
    return own.match({
      422: (e) => assertType<Equal<typeof e.data, number>>(true),
      404: (e) => assertType<Equal<typeof e.data, Invalid>>(true),
      409: (e) => assertType<Equal<typeof e.data, string>>(true),
      _: () => {},
    });
  });
  expect(typeof api.get).toBe("function");
});

test("only the failures that can happen, also through a client", () => {
  typeOnly(() => {
    const bare = createClient({ baseUrl: "/api", timeout: false });
    const got = bare.get("/x", { as: "text" });
    assertType<Equal<KindOf<typeof got>, Always>>(true);
    const checked = bare.get("/x", { schema: User });
    assertType<Equal<KindOf<typeof checked>, Always | "parse" | "invalid-data">>(true);
    const limited = bare.get("/x", { as: "text", timeout: "5s" });
    assertType<Equal<KindOf<typeof limited>, Always | "timeout">>(true);
    const total = bare.get("/x", { as: "text", totalTimeout: "5s" });
    assertType<Equal<KindOf<typeof total>, Always | "timeout">>(true);
    const head = api.head("/x");
    assertType<Equal<KindOf<typeof head>, Always | "timeout">>(true);
    assertType<Equal<DataOf<typeof head>, undefined>>(true);
    const other = api.request("/x", { method: "PROPFIND", as: "text" });
    assertType<Equal<DataOf<typeof other>, string>>(true);
  });
});

test("a path has exactly its parameters", () => {
  typeOnly(() => {
    void api.get("/a/:b/c/:d", { params: { b: "x", d: 2 } });
    void api.get(text, { params: { any: 1 } });
    void api.get("/a/:b?x=:y#:z", { params: { b: 1 } });
    void safeFetch("https://a.test:8080/x/:id", { params: { id: 1 } });
    // @ts-expect-error no params at all
    void api.get("/a/:b");
    // @ts-expect-error nor in the options
    void api.get("/a/:b", { as: "text" });
    // @ts-expect-error one is missing
    void api.get("/a/:b/:c", { params: { b: 1 } });
    // @ts-expect-error one too many
    void api.get("/a/:b", { params: { b: 1, c: 2 } });
    // @ts-expect-error there are none
    void api.get("/a", { params: { b: 1 } });
    // @ts-expect-error it may be missing
    void api.get("/a/:b", { params: { b: {} as string | undefined } });
    // @ts-expect-error also without a client
    void safeFetch("/a/:b");
  });
});

test("a URL that would be refused doesn't compile", () => {
  typeOnly(() => {
    void safeFetch("http://localhost:3000/x");
    void safeFetch("http://127.0.0.1/x");
    void safeFetch("http://intranet/x", { insecure: true });
    void safeFetch("https://a.test/@user");
    void safeFetch({} as string | URL);
    void api.get("https://files.test/a.pdf", { as: "blob" });
    // @ts-expect-error anyone on the way can read it
    void safeFetch("http://a.test/x");
    // @ts-expect-error this isn't localhost
    void safeFetch("http://localhostess.test/x");
    // @ts-expect-error a password in a URL
    void safeFetch("https://user:pw@a.test/x");
    // @ts-expect-error a ? and search
    void safeFetch("https://a.test/?a=1", { search: { b: 1 } });
    // @ts-expect-error null isn't a value of a URL
    void safeFetch("https://a.test", { search: { b: null } });
    // @ts-expect-error a server this client doesn't know
    void api.get("https://evil.test/x");
    // @ts-expect-error a path starts with /
    void api.get("users");
    // @ts-expect-error neither / nor https://
    createClient({ baseUrl: "api.test" });
    // @ts-expect-error http
    createClient({ baseUrl: "http://api.test" });
    createClient({ baseUrl: "http://api.test", insecure: true });
    // @ts-expect-error a misspelled option
    createClient({ baseUrl: "/api", timeOut: "5s" });
    // @ts-expect-error nobody uses 441
    createClient({ baseUrl: "/api", errors: { 441: Invalid } });
  });
});

test("a client's requests follow the same rules", () => {
  typeOnly(() => {
    // @ts-expect-error a GET has no body
    void api.get("/x", { json: {} });
    // @ts-expect-error QUERY asks with its body
    void api.query("/x");
    // @ts-expect-error also with other options
    void api.query("/x", { as: "text" });
    // @ts-expect-error there is nothing to read
    void api.head("/x", { schema: User });
    // @ts-expect-error the function says the method
    void api.get("/x", { method: "POST" });
    // @ts-expect-error a schema is for JSON
    void api.get("/x", { schema: User, as: "text" });
    // @ts-expect-error lost in JSON
    void api.post("/x", { json: { a: () => {} } });
    // @ts-expect-error a misspelled option
    void api.get("/x", { shema: User });
  });
});

test("only what can be sent twice is", () => {
  typeOnly(() => {
    void api.get("/x", { retry: 3 });
    void api.put("/x", { json: 1, retry: 3 });
    void api.post("/x", { json: 1, retry: false });
    void api.post("/x", { json: 1, retry: 3, idempotencyKey: idempotencyKey("a") });
    // @ts-expect-error this could pay twice
    void api.post("/x", { json: 1, retry: 3 });
    // @ts-expect-error also without a client
    void safeFetch("/x", { method: "PATCH", json: 1, retry: 3 });
    // @ts-expect-error any text isn't a key somebody thought about
    void api.post("/x", { json: 1, retry: 3, idempotencyKey: "a" });
    // @ts-expect-error a stream is gone once it was sent
    void api.put("/x", { body: new ReadableStream(), retry: 3 });
    // @ts-expect-error half a try
    void api.get("/x", { retry: 1.5 });
  });
});

test("headers fit where they are sent from, and look right", () => {
  typeOnly(async () => {
    void api.get("/x", { headers: { "Tenant-Id": "a", "tenant-id": "b", Authorization: "Bearer a", "Cache-Control": "max-age=60, no-transform", Range: "bytes=0-9" } });
    const server = createClient({ baseUrl: "/api", runtime: "server", headers: { Cookie: "a=b" } });
    void server.get("/x", { headers: { Origin: "https://a.test", "Sec-Fetch-Site": "same-origin" } });
    void safeFetch("/x", { runtime: "server", headers: { Cookie: "a=b" } });
    // @ts-expect-error nobody declared it
    void safeFetch("/x", { headers: { "Tenant-Id": "a" } });
    // @ts-expect-error a browser drops it
    void api.get("/x", { headers: { Cookie: "a=b" } });
    // @ts-expect-error two servers could read one request as two
    void server.get("/x", { headers: { "Content-Length": "1" } });
    // @ts-expect-error nor this one
    void server.get("/x", { headers: { "Transfer-Encoding": "chunked" } });
    // @ts-expect-error servers send it
    void server.get("/x", { headers: { "Set-Cookie": "a=b" } });
    // @ts-expect-error the scheme is missing
    void api.get("/x", { headers: { Authorization: "abc123" } });
    // @ts-expect-error not a media type
    void api.get("/x", { headers: { Accept: "json" } });
    // @ts-expect-error the quotes are missing
    void api.get("/x", { headers: { "If-None-Match": "abc" } });
    // @ts-expect-error no such directive
    void api.get("/x", { headers: { "Cache-Control": "nocache" } });
    // @ts-expect-error in the client's own headers too
    createClient({ baseUrl: "/api", headers: { "Tenant-Id": "a" } });

    const got = await api.get("/x");
    if (got.ok) void got.headers.get("ETag");
    if (got.ok) {
      void got.headers.get("X-Anything");
      // @ts-expect-error browsers hide it
      void got.headers.get("set-cookie");
    }
  });
});

test("a mock fits where fetch does", () => {
  typeOnly(() => {
    const mock = mockFetch();
    createClient({ baseUrl: "/api", fetch: mock });
    createClient({ baseUrl: "/api", fetch: globalThis.fetch });
    void safeFetch("/x", { fetch: mock });
    // @ts-expect-error no such method
    mock.on("FETCH /x");
    // @ts-expect-error a path starts with /
    mock.on("GET x");
    // @ts-expect-error nobody uses 441
    mock.on("GET /x").reply(441);
    // A function that takes any client takes this one
    const useAny = (_client: Pick<Client, "get">): void => {};
    void useAny;
  });
});
