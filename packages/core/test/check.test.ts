import { describe, expect, test } from "bun:test";
import { array, boolean, brand, literal, nullable, number, object, optional, record, string, union, unknown, type Check, type Infer } from "../src/check.ts";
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
