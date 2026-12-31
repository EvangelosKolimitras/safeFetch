/**
 * Checks for data from outside, without a dependency. Each says what a value
 * has to be, and its type follows from that, so the two can't disagree. They
 * only check: nothing is converted, and a value passes as it came.
 *
 * Every check is a [Standard Schema](https://standardschema.dev), so other
 * libraries take them too.
 *
 * @example
 * ```ts
 * import { array, literal, number, object, optional, string, type Infer } from "safefetch/check";
 *
 * const User = object({
 *   id: number,
 *   name: string,
 *   role: literal("admin", "member"),
 *   tags: array(string),
 *   nickname: optional(string),
 * });
 * type User = Infer<typeof User>;
 * ```
 *
 * @module
 */
import type { Issue } from "./errors.ts";
import type { SchemaResult, StandardSchema } from "./schema.ts";

/** Says whether a value is a `T`, and if not, what is wrong with it. */
export interface Check<T> extends StandardSchema<T> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: "safefetch";
    readonly validate: (value: unknown) => SchemaResult<T>;
    readonly types?: { readonly input: T; readonly output: T };
  };
  /** What it accepts, for messages. @internal */
  readonly expects: string;
  /** Put what is wrong with a value into `issues`. @internal */
  readonly run: (value: unknown, path: readonly PropertyKey[], issues: Issue[]) => void;
}

/** A key that may be missing. */
export interface Optional<T> extends Check<T | undefined> {
  readonly optional: true;
}

/** The type a check proves. */
export type Infer<C extends Check<unknown>> = C extends Check<infer T> ? T : never;

type Run = Check<unknown>["run"];

function make<T>(expects: string, run: Run): Check<T> {
  return {
    expects,
    run,
    "~standard": {
      version: 1,
      vendor: "safefetch",
      validate: (value) => {
        const issues: Issue[] = [];
        run(value, [], issues);
        // The one place that says so: `run` found nothing against it
        return issues.length === 0 ? { value: value as T } : { issues };
      },
    },
  };
}

/** What a value is, in the words of a message. */
function show(value: unknown): string {
  if (value === null || value === undefined) return String(value);
  if (Array.isArray(value)) return "an array";
  switch (typeof value) {
    case "string": return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);
    case "object": return "an object";
    case "number": case "boolean": case "bigint": return String(value);
    default: return `a ${typeof value}`;
  }
}

/** A check for one thing. */
const basic = <T>(expects: string, fits: (value: unknown) => boolean): Check<T> =>
  make(expects, (value, path, issues) => {
    if (!fits(value)) issues.push({ message: `expected ${expects}, got ${show(value)}`, path });
  });

/** Any text. */
export const string: Check<string> = /*#__PURE__*/ basic("a string", (value) => typeof value === "string");
/** Any number but `NaN` and the infinite ones, which JSON doesn't have. */
export const number: Check<number> = /*#__PURE__*/ basic("a number", Number.isFinite);
/** `true` or `false`. */
export const boolean: Check<boolean> = /*#__PURE__*/ basic("a boolean", (value) => typeof value === "boolean");
/** Anything at all: narrow it where you use it. */
export const unknown: Check<unknown> = /*#__PURE__*/ basic("anything", () => true);

/** Exactly one of these values. */
export function literal<const T extends readonly [Literal, ...Literal[]]>(...values: T): Check<T[number]> {
  return basic(values.map((value) => JSON.stringify(value)).join(" or "), (value) => values.some((one) => one === value));
}
/** What {@link literal} takes: the values JSON has. */
export type Literal = string | number | boolean | null;

/** A list. */
export function array<T>(item: Check<T>): Check<readonly T[]> {
  return make("an array", (value, path, issues) => {
    if (!Array.isArray(value)) return void issues.push({ message: `expected an array, got ${show(value)}`, path });
    // Not forEach(): it skips holes
    for (let i = 0; i < value.length; i++) item.run(value[i], [...path, i], issues);
  });
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null && !Array.isArray(value);

/** The keys an object has to have; the ones of {@link optional} may be missing. */
export type Shape = Readonly<Record<string, Check<unknown>>>;
type OptionalKeys<S extends Shape> = { [K in keyof S]: S[K] extends { readonly optional: true } ? K : never }[keyof S];
/** The type of an object with these keys. */
export type ObjectOf<S extends Shape> =
  { readonly [K in Exclude<keyof S, OptionalKeys<S>>]: Infer<S[K]> } & { readonly [K in OptionalKeys<S>]?: Exclude<Infer<S[K]>, undefined> } extends infer O
    ? { readonly [K in keyof O]: O[K] }
    : never;

/** An object with these keys. Keys it doesn't name are left alone, and aren't in the type. */
export function object<const S extends Shape>(shape: S): Check<ObjectOf<S>> {
  const checks = Object.entries(shape);
  return make("an object", (value, path, issues) => {
    if (!isObject(value)) return void issues.push({ message: `expected an object, got ${show(value)}`, path });
    for (const [key, check] of checks) {
      const at = [...path, key];
      // Its own keys only: every object has a `toString`
      if (Object.hasOwn(value, key)) {
        const found: unknown = Reflect.get(value, key);
        if (found === undefined && "optional" in check) issues.push({ message: "expected no key at all, got undefined", path: at });
        else check.run(found, at, issues);
      } else if (!("optional" in check)) issues.push({ message: `expected ${check.expects}, and the key is missing`, path: at });
    }
  });
}

/** An object whose keys aren't known, all with the same kind of value. */
export function record<T>(item: Check<T>): Check<Readonly<Record<string, T>>> {
  return make("an object", (value, path, issues) => {
    if (!isObject(value)) return void issues.push({ message: `expected an object, got ${show(value)}`, path });
    for (const [key, one] of Object.entries(value)) item.run(one, [...path, key], issues);
  });
}

/** In {@link object}, a key that may be missing. On its own, a value or `undefined`, which is what a 204 gives. */
export function optional<T>(check: Check<T>): Optional<T> {
  return {
    ...make<T | undefined>(`${check.expects} or undefined`, (value, path, issues) => {
      if (value !== undefined) check.run(value, path, issues);
    }),
    optional: true,
  };
}

/** A value or `null`. */
export function nullable<T>(check: Check<T>): Check<T | null> {
  return make(`${check.expects} or null`, (value, path, issues) => {
    if (value !== null) check.run(value, path, issues);
  });
}

/** Any one of these. When none fits, it says what is wrong with the one that came closest. */
export function union<const C extends readonly [Check<unknown>, Check<unknown>, ...Check<unknown>[]]>(...checks: C): Check<Infer<C[number]>> {
  const expects = [...new Set(checks.map((check) => check.expects))].join(" or ");
  return make(expects, (value, path, issues) => {
    let closest: readonly Issue[] | undefined;
    for (const check of checks) {
      const found: Issue[] = [];
      check.run(value, path, found);
      if (found.length === 0) return;
      // The value is the right kind of thing, and something inside it is wrong
      if (found.every((issue) => issue.path.length > path.length) && (closest === undefined || found.length < closest.length)) closest = found;
    }
    if (closest === undefined) issues.push({ message: `expected ${expects}, got ${show(value)}`, path });
    else issues.push(...closest);
  });
}

declare const BRAND: unique symbol;
/** A `T` that went through the check named `Name`: no other `T` can take its place. */
export type Branded<T, Name extends string> = T & { readonly [BRAND]: { readonly [N in Name]: true } };

/**
 * The same check, with a type of its own: an order's id then can't be used
 * where a user's is asked for. Only the type differs.
 *
 * @example
 * ```ts
 * const UserId = brand(number, "UserId");
 * const User = object({ id: UserId, name: string });
 * ```
 */
export function brand<T, const Name extends string>(check: Check<T>, name: Name): Check<Branded<T, Name>> {
  return make(`${check.expects} (${name})`, check.run);
}
