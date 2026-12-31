import { describe, expect, test } from "bun:test";
import { array, boolean, brand, is, lazy, literal, nullable, number, object, optional, record, string, union, unknown, type Check, type Infer } from "../src/check.ts";
import { assertType, type Equal } from "./helpers.ts";

/** What is wrong with a value: `path: message` each. */
const wrong = (check: Check<unknown>, value: unknown): readonly string[] => {
  const result = check["~standard"].validate(value);
  return result.issues === undefined ? [] : result.issues.map(({ message, path = [] }) => `${path.map(String).join(".")}: ${message}`);
};

const User = object({
  id: brand(number, "UserId"),
  name: string,
  role: literal("admin", "member"),
  tags: array(string),
  boss: nullable(object({ name: string })),
  nickname: optional(string),
  extra: unknown,
});
const ada = { id: 1, name: "Ada", role: "admin", tags: ["a"], boss: null, extra: 1 };

test("the type follows from the check", () => {
  type User = Infer<typeof User>;
  assertType<Equal<Omit<User, "id">, {
    readonly name: string; readonly role: "admin" | "member"; readonly tags: readonly string[];
    readonly boss: { readonly name: string } | null; readonly nickname?: string; readonly extra: unknown;
  }>>(true);
  const either = union(string, number);
  assertType<Equal<Infer<typeof either>, string | number>>(true);
  const counts = record(number);
  assertType<Equal<Infer<typeof counts>, Readonly<Record<string, number>>>>(true);
  // @ts-expect-error a union of one is a mistake
  expect(union(string)).toBeDefined();
});

test("a value that fits passes as it came", () => {
  const result = User["~standard"].validate(ada);
  if (result.issues !== undefined) throw new Error("it was refused");
  expect<unknown>(result.value).toBe(ada);
  expect(wrong(User, { ...ada, nickname: "A", boss: { name: "B" }, more: true })).toEqual([]);
});

test("everything wrong is listed, with where it is", () => {
  expect(wrong(User, { id: "1", role: "owner", tags: ["a", 2], boss: {}, extra: null })).toEqual([
    'id: expected a number, got "1"',
    "name: expected a string, and the key is missing",
    'role: expected "admin" or "member", got "owner"',
    "tags.1: expected a string, got 2",
    "boss.name: expected a string, and the key is missing",
  ]);
});

describe("each check refuses what looks like it", () => {
  test.each<[Check<unknown>, unknown, string]>([
    [string, 1, "expected a string, got 1"],
    [number, Number.NaN, "expected a number, got NaN"],
    [number, "1", 'expected a number, got "1"'],
    [boolean, 0, "expected a boolean, got 0"],
    [literal(1, null), undefined, "expected 1 or null, got undefined"],
    [array(string), { length: 0 }, "expected an array, got an object"],
    [object({}), [], "expected an object, got an array"],
    [object({}), null, "expected an object, got null"],
    [record(string), "a", 'expected an object, got "a"'],
    [string, () => {}, "expected a string, got a function"],
    [number, "a".repeat(100), `expected a number, got "${"a".repeat(40)}…"`],
  ])("%#", (check, value, message) => expect(wrong(check, value)).toEqual([`: ${message}`]));

  test("what every object inherits isn't data", () => {
    expect(wrong(object({ toString: unknown }), {})).toEqual(["toString: expected anything, and the key is missing"]);
  });
  test("a hole in an array", () => expect(wrong(array(string), Array(1))).toEqual(["0: expected a string, got undefined"]));
  test("undefined isn't a missing key", () => {
    expect(wrong(object({ a: optional(string) }), { a: undefined })).toEqual(["a: expected no key at all, got undefined"]);
    expect(wrong(optional(string), undefined)).toEqual([]);
    expect(wrong(optional(string), 1)).toEqual([": expected a string, got 1"]);
  });
});

test("a union says what is wrong with the closest one", () => {
  const Shape = union(object({ kind: literal("circle"), radius: number }), object({ kind: literal("box"), width: number, height: number }));
  expect(wrong(Shape, { kind: "circle", radius: "1" })).toEqual(['radius: expected a number, got "1"']);
  expect(wrong(Shape, { kind: "box", width: 1 })).toEqual(["height: expected a number, and the key is missing"]);
  expect(wrong(Shape, 1)).toEqual([": expected an object, got 1"]);
  expect(wrong(union(string, number), true)).toEqual([": expected a string or a number, got true"]);
  expect(wrong(union(string, object({ a: number })), { a: 1 })).toEqual([]);
});

test("keys nobody named have a type and a check too", () => {
  const Counts = object({ name: string, note: optional(string) }, number);
  type Counts = Infer<typeof Counts>;
  assertType<Equal<Counts["name"], string>>(true);
  assertType<Equal<Counts["other"], string | number | undefined>>(true);
  expect(wrong(Counts, { name: "a", note: "b", more: 1 })).toEqual([]);
  expect(wrong(Counts, { name: "a", more: "1" })).toEqual(['more: expected a number, got "1"']);
  // Every object has a toString, and nobody named this one
  expect(wrong(Counts, { name: "a", toString: "1" })).toEqual(['toString: expected a number, got "1"']);
});

test("data that contains its own kind", () => {
  interface Folder { readonly name: string; readonly folders?: readonly Folder[]; readonly up?: Folder | null }
  const Folder: Check<Folder> = object({ name: string, folders: optional(array(lazy(() => Folder))), up: optional(nullable(lazy(() => Folder))) });
  expect(wrong(Folder, { name: "a", folders: [{ name: "b", up: null }] })).toEqual([]);
  expect(wrong(Folder, { name: "a", folders: [{ name: "b", folders: [{}] }] })).toEqual(["folders.0.folders.0.name: expected a string, and the key is missing"]);
  // A server can't use up the stack
  const deep: unknown = JSON.parse(`${'{"name":"a","up":'.repeat(50_000)}null${"}".repeat(50_000)}`);
  expect(wrong(Folder, deep).map((one) => one.split(": ")[1])).toEqual(["expected no more than 500 levels"]);
});

test("is() narrows", () => {
  const UserId = brand(string, "UserId");
  const text: unknown = "u1";
  if (!is(UserId, text)) throw new Error("it was refused");
  assertType<Equal<typeof text, Infer<typeof UserId>>>(true);
  expect(is(UserId, 1)).toBe(false);
});
