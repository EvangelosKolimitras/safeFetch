import { expect, test } from "bun:test";
import { array, number, object, string } from "../src/check.ts";
import { endpoint, inputOf } from "../src/endpoint.ts";
import { createClient } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";
import { startServer } from "./server.ts";

const User = object({ id: number, name: string });

const server = startServer();

function setup() {
  const mock = mockFetch();
  return { mock, api: createClient({ baseUrl: "/api", fetch: mock }) };
}

test("a request described once, with the client's options and the call's", async () => {
  const { mock, api } = setup();
  const createUser = endpoint("POST /teams/:team/users", {
    input: inputOf<{ readonly params: { readonly team: string }; readonly json: { readonly name: string }; readonly headers?: { readonly "X-Trace"?: string } }>(),
    schema: User, errors: { 422: object({ fields: array(string) }) }, headers: { Accept: "application/vnd.test+json" },
  });
  mock.on(createUser.route).reply(201, { id: 1, name: "Ada" }).reply(422, { fields: ["name"] }).reply(200, { id: "1" });
  const call = () => createUser(api, { params: { team: "a b" }, json: { name: "Ada" }, headers: { "X-Trace": "7" } });
  const made = await call();
  expect(made.ok && made.data).toEqual({ id: 1, name: "Ada" });
  const [sent] = mock.calls;
  expect([sent?.url, sent?.body, sent?.headers.get("accept"), sent?.headers.get("x-trace")]).toEqual(["http://localhost/api/teams/a%20b/users", '{"name":"Ada"}', "application/vnd.test+json", "7"]);
  const refused = await call();
  expect(refused.ok ? "" : refused.match({ 422: (e) => e.data.fields.join(), _: (e) => e.kind })).toBe("name");
  const wrong = await call();
  expect(wrong.ok ? "" : wrong.error.kind).toBe("invalid-data");
});

test("values of search that aren't simply key=value", async () => {
  const { mock, api } = setup();
  interface Search {
    readonly plain?: number; readonly many?: readonly string[]; readonly comma?: readonly string[]; readonly pipe?: readonly number[];
    readonly json?: { readonly a: number }; readonly deep?: { readonly from?: number; readonly to?: { readonly day: string } } | "now" | readonly string[]; readonly __proto__?: string;
  }
  const find = endpoint("GET /find", { input: inputOf<{ readonly search: Search }>(), search: { comma: "comma", pipe: "pipe", json: "json", deep: "brackets" }, as: "none" });
  mock.on(find.route).reply(204);
  const ask = async (search: Search): Promise<string> => {
    const found = await find(api, { search });
    if (!found.ok) return found.error.message;
    return decodeURIComponent(new URL(mock.calls.at(-1)?.url ?? "").search);
  };
  expect(await ask({ plain: 1, many: ["a", "b"], comma: ["a", "b"], pipe: [1, 2] })).toBe("?plain=1&many=a&many=b&comma=a,b&pipe=1|2");
  expect(await ask({ json: { a: 1 }, deep: { from: 1, to: { day: "mon" } } })).toBe('?json={"a":1}&deep[from]=1&deep[to][day]=mon');
  expect(await ask({ deep: ["x", "y"] })).toBe("?deep[0]=x&deep[1]=y");
  expect(await ask({ deep: "now" })).toBe("?deep=now");
  expect(await ask({ ["__proto__"]: "p" })).toBe("?__proto__=p");
});

test("forms, as the server gets them", async () => {
  const api = createClient({ baseUrl: server });
  type Form = { readonly form: { readonly title: string; readonly tags?: readonly string[]; readonly size?: { readonly w: number }; readonly file?: Blob } };
  const all = { form: { title: "é & ü", tags: ["a", "b"], size: { w: 1 } } };
  const read = async (sent: ReturnType<typeof api.get>): Promise<unknown> => { const got = await sent; return got.ok ? got.data : got.error.message; };

  const multipart = endpoint("POST /form", { input: inputOf<Form>(), form: "multipart" });
  expect(await read(multipart(api, { form: { ...all.form, file: new File(["hi"], "a.txt") } })))
    .toEqual(["multipart/form-data", ["title", "é & ü"], ["tags", "a"], ["tags", "b"], ["size", '{"w":1}'], ["file", "a.txt: hi"]]);
  const urlencoded = endpoint("POST /form", { input: inputOf<Form>(), form: "urlencoded" });
  expect(await read(urlencoded(api, all))).toEqual(["application/x-www-form-urlencoded", ["title", "é & ü"], ["tags", "a"], ["tags", "b"], ["size", '{"w":1}']]);
  const brackets = endpoint("POST /form", { input: inputOf<Form>(), form: "brackets" });
  expect(await read(brackets(api, all))).toEqual(["application/x-www-form-urlencoded", ["title", "é & ü"], ["tags[0]", "a"], ["tags[1]", "b"], ["size[w]", "1"]]);
});

test("a shape for a class of statuses never hides the status", async () => {
  const { mock } = setup();
  const Problem = object({ title: string });
  const api = createClient({ baseUrl: "/api", fetch: mock, retry: false, errors: { "4xx": Problem, "5xx": Problem, 409: User } });
  mock.on("GET /x").reply(404, { title: "Gone" }).reply(() => new Response("<h1>Bad gateway</h1>", { status: 502 })).reply(400, { other: 1 }).reply(409, { id: 1 }).reply(() => new Response('{"title":"Odd"}', { status: 455 })).reply(304);
  const seen: unknown[] = [];
  for (let i = 0; i < 6; i++) {
    const got = await api.get("/x");
    if (!got.ok) seen.push(got.error.kind === "http" ? [got.error.code, "data" in got.error ? got.error.data : "none"] : got.error.kind);
  }
  expect(seen).toEqual([[404, { title: "Gone" }], [502, undefined], [400, undefined], "invalid-data", [455, { title: "Odd" }], [304, "none"]]);
});
