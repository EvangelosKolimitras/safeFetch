/** The shortcuts send what their name says, and what the long form sends. */
import { expect, test } from "bun:test";
import { number, object, string } from "../src/check.ts";
import { safeFetch } from "../src/index.ts";
import { mockFetch } from "../src/testing.ts";

const target = "https://api.test/users/1";
const User = object({ id: number, name: string });

test("each shortcut sends its own method, and nothing else", async () => {
  const mock = mockFetch({ origin: "https://api.test" });
  const routes = ["GET /users/1", "HEAD /users/1", "POST /users/1", "PUT /users/1", "PATCH /users/1", "DELETE /users/1", "QUERY /users/1"] as const;
  for (const route of routes) mock.on(route).reply(200, 1);
  await safeFetch.get(target, { fetch: mock });
  await safeFetch.head(target, { fetch: mock });
  await safeFetch.post(target, { json: { name: "Ada" }, fetch: mock });
  await safeFetch.put(target, { json: { name: "Ada" }, fetch: mock });
  await safeFetch.patch(target, { json: { name: "Ada" }, fetch: mock });
  await safeFetch.delete(target, { fetch: mock });
  await safeFetch.query(target, { json: { where: { name: "Ada" } }, fetch: mock });
  expect(mock.calls.map((call) => call.method)).toEqual(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "QUERY"]);
});

test("a shortcut gives what the long form gives", async () => {
  const mock = mockFetch({ origin: "https://api.test" });
  mock.on("POST /users/1").reply(200, { id: 1, name: "Ada" });
  const short = await safeFetch.post(target, { json: { name: "Ada" }, schema: User, fetch: mock });
  const long = await safeFetch(target, { method: "POST", json: { name: "Ada" }, schema: User, fetch: mock });
  expect(short).toEqual(long);
  expect(short.ok && short.data).toEqual({ id: 1, name: "Ada" });
});

test("safeFetch is still a function, with one shortcut per method", () => {
  expect(typeof safeFetch).toBe("function");
  expect(Object.keys(safeFetch).toSorted()).toEqual(["delete", "get", "head", "patch", "post", "put", "query"]);
});
