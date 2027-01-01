/**
 * The shortcuts have the types of the client's methods, and the same mistakes
 * don't compile. `tsc` is the gate: every `@ts-expect-error` line must fail.
 * Nothing here sends a request.
 */
import { expect, test } from "bun:test";
import { number, object, string, type Infer } from "../src/check.ts";
import { safeFetch, type Result } from "../src/index.ts";
import { assertType, typeOnly, type Equal } from "./helpers.ts";

const User = object({ id: number, name: string });
type User = Infer<typeof User>;

type KindOf<P> = P extends Promise<Result<unknown, infer _E, infer K>> ? K : never;
type DataOf<P> = P extends Promise<infer R> ? Extract<R, { readonly ok: true }> extends { readonly data: infer D } ? D : never : never;
type Always = "invalid-request" | "network" | "http";

test("a shortcut has the options of its method, and no others", () => {
  typeOnly(() => {
    // @ts-expect-error a GET has no body
    void safeFetch.get("/x", { json: {} });
    // @ts-expect-error QUERY asks with its body
    void safeFetch.query("/x");
    // @ts-expect-error there is nothing to read
    void safeFetch.head("/x", { schema: User });
    // @ts-expect-error the shortcut says the method
    void safeFetch.get("/x", { method: "POST" });
    // @ts-expect-error a path with parameters needs them
    void safeFetch.delete("/users/:id");
    // @ts-expect-error a schema is for JSON
    void safeFetch.get("/x", { schema: User, as: "text" });
  });
  expect(true).toBe(true);
});

test("a shortcut says which failures it can have", () => {
  typeOnly(() => {
    const read = safeFetch.get("/x");
    assertType<Equal<KindOf<typeof read>, Always | "timeout" | "parse">>(true);
    const there = safeFetch.head("/x");
    assertType<Equal<KindOf<typeof there>, Always | "timeout">>(true);
    const bounded = safeFetch.post("/x", { json: { name: "a" }, timeout: false });
    assertType<Equal<KindOf<typeof bounded>, Always | "parse">>(true);
  });
  expect(true).toBe(true);
});

test("a shortcut's data has the type its schema proves", () => {
  typeOnly(() => {
    const made = safeFetch.post("/users", { json: { name: "Ada" }, schema: User });
    assertType<Equal<DataOf<typeof made>, { readonly id: number; readonly name: string }>>(true);
    const text = safeFetch.get("/users/:id", { params: { id: 1 }, as: "text" });
    assertType<Equal<DataOf<typeof text>, string>>(true);
    const gone = safeFetch.delete("/users/:id", { params: { id: 1 }, as: "none" });
    assertType<Equal<DataOf<typeof gone>, undefined>>(true);
    const there = safeFetch.head("/users/:id", { params: { id: 1 } });
    assertType<Equal<DataOf<typeof there>, undefined>>(true);
  });
  expect(true).toBe(true);
});
