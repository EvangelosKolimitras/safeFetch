/** The code written for `files/shop.yaml`, used the way an app does. `bun test -u` doesn't write it: run the command in the first test. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { is, type Infer } from "@osofos/safefetch/check";
import { createClient, idempotencyKey } from "@osofos/safefetch";
import { mockFetch } from "@osofos/safefetch/testing";
import { generate } from "../src/index.ts";
import * as shop from "./files/shop.gen.ts";
import { assertType, typeOnly, type Equal } from "../../core/test/helpers.ts";

const file = new URL("./files/shop.yaml", import.meta.url).pathname;

test("the written file is up to date", () => {
  const { code, notes } = generate({ file, brand: ["UserId"] });
  // bun packages/openapi/src/cli.ts packages/openapi/test/files/shop.yaml -o packages/openapi/test/files/shop.gen.ts --brand UserId
  expect(code).toBe(readFileSync(file.replace(".yaml", ".gen.ts"), "utf8"));
  expect(notes).toHaveLength(5);
});

function setup() {
  const mock = mockFetch();
  const api = createClient({ baseUrl: "https://eu.shop.test/v2", origins: ["https://files.shop.test"], fetch: mock, retry: false });
  const last = () => { const call = mock.calls.at(-1); return { url: decodeURIComponent(call?.url ?? "").replace("https://eu.shop.test/v2", ""), body: call?.body, type: call?.headers.get("content-type")?.split(";")[0], accept: call?.headers.get("accept") }; };
  return { mock, api, last };
}
const id: unknown = "u1";
if (!is(shop.UserId, id)) throw new Error("it was refused");
const ada = { id: "u1", name: "Ada", role: "owner", boss: { id: "u2", name: "Grace", role: "admin", boss: null }, settings: { theme: "dark", beta: true } };

test("search in every style", async () => {
  const { mock, api, last } = setup();
  mock.on(shop.listUsers.route).reply(200, [ada]);
  const users = await shop.listUsers(api, { search: { limit: 5, role: "admin", ids: [1, 2], tag: ["a", "b"], created: { from: "x" }, filter: { name: "A" }, cursor: "c", size: undefined } });
  expect(users.ok && users.data[0]?.boss?.name).toBe("Grace");
  expect(last().url).toBe('/users?limit=5&role=admin&ids=1,2&tag=a&tag=b&created[from]=x&filter={"name":"A"}&cursor=c');
  expect((await shop.listUsers(api)).ok).toBe(true);
});

test("errors have the shape the document gives them", async () => {
  const { mock, api } = setup();
  mock.on(shop.createUser.route).reply(409, { by: "u9" }).reply(422, { title: "No", fields: ["name"] }).reply(418, { title: "Tea" }).reply(500);
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    const made = await shop.createUser(api, { json: { name: "Ada", role: "admin", password: "x" }, headers: { "X-Source": "web" }, idempotencyKey: idempotencyKey("a") });
    if (!made.ok) seen.push(made.match({ 409: (e) => e.data.by, 422: (e) => e.data.fields?.join() ?? "", "4xx": (e) => e.data?.title ?? "", _: (e) => e.kind }));
  }
  expect(seen).toEqual(["u9", "name", "Tea", "http"]);
  expect(mock.calls[0]?.headers.get("idempotency-key")).toBe("a");
});

test("an answer that may hold nothing, bodies of two kinds, and a file from another server", async () => {
  const { mock, api, last } = setup();
  mock.on(shop.getUser.route).reply(204).reply(200, { ...ada, id: 1 });
  const hidden = await shop.getUser(api, { params: { id } });
  expect(hidden.ok && hidden.data).toBeUndefined();
  const wrong = await shop.getUser(api, { params: { id } });
  expect(wrong.ok ? "" : wrong.error.message).toContain('at id: expected a string, got 1');

  mock.on(shop.changeUser.route).reply(204);
  await shop.changeUser(api, { params: { id }, json: { name: null } }).then((changed) => expect(changed.ok).toBe(true));
  expect(last()).toMatchObject({ body: '{"name":null}', type: "application/merge-patch+json" });

  mock.on(shop.setPhoto.route).reply(() => new Response("https://x"));
  const linked = await shop.setPhoto(api, { params: { id: "u1" }, json: { url: "y" } });
  expect(linked.ok && linked.data).toBe("https://x");
  expect(last()).toMatchObject({ body: '{"url":"y"}', type: "application/json" });
  const sent = await shop.setPhoto(api, { params: { id: "u1" }, form: { photo: new Blob(["hi"]), crop: { x: 1 } } });
  expect(sent.ok).toBe(true);
  expect(last().type).toBe("multipart/form-data");
  expect(last().body).toContain('name="crop"\r\n\r\n{"x":1}');

  mock.on(shop.getFile.route).reply(() => new Response("pixels"));
  const picture = await shop.getFile(api, { params: { "name.format": "a b.png" } });
  expect(picture.ok && await picture.data.text()).toBe("pixels");
  expect(last()).toMatchObject({ url: "https://files.shop.test/files/a b.png", accept: "image/png, application/pdf" });
});

test("a union is told apart by its tag", async () => {
  const { mock, api, last } = setup();
  mock.on(shop.search.route).reply(200, [{ kind: "ebook", title: "A", pages: 3 }, { kind: "record", title: "B" }, { kind: "Bundle", items: [] }]).reply(200, [{ kind: "film", title: "C", pages: 1 }]);
  const found = await shop.search(api, { form: { q: "a", price: { lt: 5 } } });
  if (!found.ok) throw new Error(found.error.message);
  expect(found.data.map((one) => (one.kind === "record" ? one.title : one.kind === "Bundle" ? one.items.length : one.pages))).toEqual([3, "B", 0]);
  expect(decodeURIComponent(last().body ?? "")).toBe("q=a&price[lt]=5");
  const odd = await shop.search(api);
  expect(odd.ok ? "" : odd.error.kind).toBe("invalid-data");
});

const passOn = (_: unknown): void => {};
test("what doesn't compile", () => {
  const { api } = setup();
  typeOnly(() => {
    assertType<Equal<Infer<typeof shop.User>["id"], shop.UserId>>(true);
    // @ts-expect-error any text isn't a user's id
    passOn(shop.getUser(api, { params: { id: "u1" } }));
    // @ts-expect-error it is read only
    passOn(shop.createUser(api, { json: { id, name: "Ada", role: "admin" }, headers: { "X-Source": "web" } }));
    // @ts-expect-error the header is missing
    passOn(shop.createUser(api, { json: { name: "Ada", role: "admin" } }));
    // @ts-expect-error one of them, not both
    passOn(shop.setPhoto(api, { params: { id: "u1" }, json: { url: "y" }, form: { photo: new Blob() } }));
    // @ts-expect-error no such format
    passOn(shop.getFile(api, { params: { "name.format": "a.gif" } }));
    // @ts-expect-error this client doesn't send requests to the other server
    passOn(shop.getFile(createClient({ baseUrl: "/v2" }), { params: { "name.format": "a.png" } }));
  });
  expect(shop.events.route).toBe("GET /events");
});

test("an app only has the endpoints it uses", async () => {
  const entry = new URL("./files/__entry.ts", import.meta.url).pathname;
  const built = await Bun.build({ entrypoints: [entry], files: { [entry]: `import { search } from "./shop.gen.ts"; console.log(search);` }, minify: true });
  const text = await built.outputs[0]?.text() ?? "";
  expect(text).toContain("POST /search");
  expect(text).toContain("pages");
  for (const other of ["/users", "photo", "UserId", "boss"]) expect(text).not.toContain(other);
});
