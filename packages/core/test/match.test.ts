import { expect, test } from "bun:test";
import { failure, type AnyError, type Failure } from "../src/result.ts";

const info = { message: "GET /x: why", request: { method: "GET", url: "/x" }, attempts: 1 } as const;
const http = (status: number | "other", code: number, group: string): Failure => failure({ ...info, kind: "http", status, code, class: group, name: undefined, body: "", headers: new Headers() } as unknown as AnyError);
const network = failure({ ...info, kind: "network", offline: false, cause: undefined });

test("the most specific handler runs", () => {
  const run = (result: Failure) => result.match({ 404: () => "404", "4xx": () => "4xx", "5xx": (e) => e.code, http: () => "http", _: (e) => e.kind });
  expect(run(http(404, 404, "4xx"))).toBe("404");
  expect(run(http(409, 409, "4xx"))).toBe("4xx");
  expect(run(http("other", 441, "4xx"))).toBe("4xx");
  expect(run(http(503, 503, "5xx"))).toBe(503);
  expect(run(http(304, 304, "3xx"))).toBe("http");
  expect(run(http(999, 999, "other"))).toBe("http");
  expect(run(network)).toBe("network");
});

test("_ takes what is left", () => {
  expect(http(404, 404, "4xx").match({ 500: () => "500", _: (e) => e.kind })).toBe("http");
});

test("a failure the types ruled out is an error, not silence", () => {
  const handlers = { http: () => 1 } as unknown as { readonly _: () => number };
  expect(() => network.match(handlers)).toThrow("match() has no handler for this failure (network): GET /x: why");
  // Not a handler: every object has these
  const inherited = failure({ ...info, kind: "toString" } as unknown as AnyError);
  expect(() => inherited.match(handlers)).toThrow("no handler");
});
