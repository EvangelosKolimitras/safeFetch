/** What a call of an endpoint takes and gives, and which don't compile. `tsc` is the gate. */
import { expect, test } from "bun:test";
import { array, number, object, string, type Infer } from "../src/check.ts";
import { endpoint, inputOf } from "../src/endpoint.ts";
import { bearer, createClient, idempotencyKey, type Client, type Result } from "../src/index.ts";
import { assertType, typeOnly, type Equal } from "./helpers.ts";

const User = object({ id: number, name: string });
type User = Infer<typeof User>;
const Invalid = object({ fields: array(string) });
type Invalid = Infer<typeof Invalid>;
const Problem = object({ title: string });
type Problem = Infer<typeof Problem>;
interface NewUser { readonly name: string; readonly address?: { readonly city: string }; readonly tags?: readonly string[] }

const getUser = endpoint("GET /users/:id", { schema: User });
const listUsers = endpoint("GET /users", { input: inputOf<{ readonly search?: { readonly limit?: number } }>(), schema: array(User) });
const createUser = endpoint("POST /users", { input: inputOf<{ readonly json: NewUser }>(), schema: User, errors: { 422: Invalid, "4xx": Problem } });
const removeUser = endpoint("DELETE /users/:id", { as: "none" });
const isUp = endpoint("HEAD /up");
const tenant = endpoint("GET /tenant", { input: inputOf<{ readonly headers: { readonly "Tenant-Id": string } }>(), as: "text" });

const api = createClient({ baseUrl: "/api", timeout: false });
declare const maybe: AbortSignal | undefined;
declare const client: Client;

type KindOf<P> = P extends Promise<Result<unknown, infer _E, infer K>> ? K : never;
type DataOf<P> = P extends Promise<infer R> ? Extract<R, { readonly ok: true }> extends { readonly data: infer D } ? D : never : never;
type Always = "invalid-request" | "network" | "http";
type Checked = Always | "parse" | "invalid-data";

test("the answer is what the endpoint says, and the failures those of this call", () => {
  typeOnly(() => {
    const user = getUser(api, { params: { id: 1 } });
    assertType<Equal<DataOf<typeof user>, User>>(true);
    assertType<Equal<KindOf<typeof user>, Checked>>(true);
    const limited = getUser(api, { params: { id: 1 }, timeout: "5s" });
    assertType<Equal<KindOf<typeof limited>, Checked | "timeout">>(true);
    const stopped = getUser(api, { params: { id: 1 }, signal: maybe });
    assertType<Equal<KindOf<typeof stopped>, Checked | "timeout" | "aborted">>(true);
    const known = getUser(createClient({ baseUrl: "/api", timeout: false, auth: bearer({ token: "x" }) }), { params: { id: 1 } });
    assertType<Equal<KindOf<typeof known>, Checked | "auth">>(true);
    const stranger = getUser(createClient({ baseUrl: "/api", timeout: false, auth: bearer({ token: "x" }) }), { params: { id: 1 }, auth: false });
    assertType<Equal<KindOf<typeof stranger>, Checked>>(true);
    const gone = removeUser(api, { params: { id: "a" } });
    assertType<Equal<DataOf<typeof gone>, undefined>>(true);
    assertType<Equal<KindOf<typeof gone>, Always>>(true);
    const up = isUp(api);
    assertType<Equal<DataOf<typeof up>, undefined>>(true);
    const any = getUser(client, { params: { id: 1 } });
    assertType<Equal<DataOf<typeof any>, User>>(true);
    assertType<Equal<KindOf<typeof any>, Checked | "timeout" | "auth">>(true);
  });
  expect(getUser.route).toBe("GET /users/:id");
});

test("its errors have their shapes, the client's too", () => {
  typeOnly(async () => {
    const own = createClient({ baseUrl: "/api", errors: { 409: User, "5xx": Problem } });
    const made = await createUser(own, { json: { name: "Ada" } });
    if (made.ok) return;
    made.match({
      422: (e) => assertType<Equal<typeof e.data, Invalid>>(true),
      409: (e) => assertType<Equal<typeof e.data, User>>(true),
      404: (e) => assertType<Equal<typeof e.data, Problem | undefined>>(true),
      "4xx": (e) => assertType<Equal<typeof e.data, Problem | undefined>>(true),
      503: (e) => { assertType<Equal<typeof e.data, Problem | undefined>>(true); assertType<Equal<typeof e.retryAfter, number | undefined>>(true); },
      // @ts-expect-error nobody declared a redirect
      "3xx": (e) => e.data,
      _: () => {},
    });
  });
  expect(createUser.route).toBe("POST /users");
});

test("what a call can't be", () => {
  typeOnly(() => {
    // @ts-expect-error the path has a parameter
    void getUser(api);
    // @ts-expect-error another one
    void getUser(api, { params: { name: "Ada" } });
    // @ts-expect-error it takes a body
    void createUser(api);
    // @ts-expect-error a key is missing
    void createUser(api, { json: {} });
    // @ts-expect-error a key is misspelled
    void createUser(api, { json: { name: "Ada", tgas: ["a"] } });
    // @ts-expect-error and one inside
    void createUser(api, { json: { name: "Ada", address: { city: "London", zpi: 1 } } });
    // @ts-expect-error the endpoint says what the answer is
    void getUser(api, { params: { id: 1 }, schema: Problem });
    // @ts-expect-error the wrong type
    void listUsers(api, { search: { limit: "5" } });
    // @ts-expect-error no such key
    void listUsers(api, { search: { limti: 5 } });
    // @ts-expect-error this could do its work twice
    void createUser(api, { json: { name: "Ada" }, retry: 3 });
    // @ts-expect-error a time limit is longer than zero
    void listUsers(api, { timeout: "0s" });
    // @ts-expect-error a time limit is a duration
    void listUsers(api, { timeout: "5 seconds" });
    // @ts-expect-error only a read can be shared
    void createUser(api, { json: { name: "Ada" }, dedupe: true });
    // @ts-expect-error a server's header
    void listUsers(api, { headers: { "Set-Cookie": "a=b" } });
    // @ts-expect-error the header is missing
    void tenant(api);
    // @ts-expect-error there is nothing to download
    void isUp(api, { onDownload: () => {} });
    // @ts-expect-error this client doesn't send requests there
    void endpoint("GET https://files.test/a")(api);
    // @ts-expect-error a schema is for JSON
    endpoint("GET /x", { schema: User, as: "text" });
    // @ts-expect-error no answer has this status
    endpoint("GET /x", { errors: { 441: User } });
    // @ts-expect-error that is for each call
    endpoint("GET /x", { timeout: "5s" });
    // @ts-expect-error no such method
    endpoint("FETCH /x");
  });
  expect(isUp.route).toBe("HEAD /up");
});

test("what a call can be", () => {
  typeOnly(() => {
    void listUsers(api);
    void listUsers(api, { search: { limit: 5 }, dedupe: true, cacheFor: "1m", retry: 3 });
    void createUser(api, { json: { name: "Ada", tags: ["a"] }, retry: 3, idempotencyKey: idempotencyKey("a") });
    void createUser(api, { json: { name: "Ada" }, headers: { "X-Trace": "1" }, credentials: "include", onDownload: ({ loaded }) => loaded });
    void tenant(api, { headers: { "Tenant-Id": "1", "X-Trace": "1" } });
    void endpoint("GET https://files.test/a")(createClient({ baseUrl: "/api", origins: ["https://files.test"] }));
    const own = endpoint("GET /tags", { schema: (value) => typeof value === "string" });
    const tags = own(api);
    assertType<Equal<DataOf<typeof tags>, string>>(true);
  });
  expect(listUsers.route).toBe("GET /users");
});
