/**
 * Random schemas and random values. An independent reading of the schema, the
 * generated check, and the generated type (asked of `tsc`) have to say the
 * same about each. `SEED=` and `RUNS=` replay and deepen it.
 */
import { expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { Check } from "../../core/src/check.ts";
import { is } from "../../core/src/check.ts";
import { generate } from "../src/index.ts";

const SEED = Number(process.env["SEED"] ?? Math.floor(Math.random() * 1e9));
const RUNS = Number(process.env["RUNS"] ?? 150);
const VALUES = 12;
const dir = new URL("../../../.cache/openapi-agree/", import.meta.url).pathname;

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };
type Schema = { readonly [key: string]: Json };
const isRecord = (value: Json | undefined): value is { readonly [key: string]: Json } => typeof value === "object" && value !== null && !Array.isArray(value);

function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

const KEYS = ["a", "b-c", "__proto__", "d e"];
/** Every object has one, so TypeScript never takes it for missing: only for runs that don't ask it. */
const INHERITED = "toString";
const NAMES = ["One", "two", "Three"];
const LITERALS: readonly Json[] = ["x", "y", 1, 0, true, null];

class Maker {
  readonly #below: (below: number) => number;
  readonly #is30: boolean;
  readonly #keys: readonly string[];
  /** @param keys - without `toString`, for TypeScript */
  constructor(below: (below: number) => number, is30: boolean, keys: readonly string[]) {
    this.#below = below;
    this.#is30 = is30;
    this.#keys = keys;
  }
  one<T>(list: readonly T[]): T {
    const found = list[this.#below(list.length)];
    if (found === undefined) throw new Error("Nothing to choose from");
    return found;
  }
  some<T>(list: readonly T[], most: number = list.length): readonly T[] {
    return list.filter(() => this.#below(2) === 0).slice(0, most);
  }

  schema(depth: number): Schema {
    const kinds = ["string", "number", "integer", "boolean", "enum", "object", "object", "array", "ref", "union", "all", "map", "any", "implied"];
    const kind = depth <= 0 ? this.one(kinds.slice(0, 5)) : this.one(kinds);
    const inner = (): Schema => this.schema(depth - 1);
    const maybe: Schema = this.#below(6) === 0 ? { description: 'ends */ here\n@ts-ignore `x` ${y}' } : {};
    switch (kind) {
      case "enum": {
        const values = this.some(LITERALS);
        if (values.length === 0) return { type: "string" };
        return !this.#is30 && this.#below(3) === 0 ? { const: values[0] ?? null } : { enum: values };
      }
      case "object": case "implied": {
        const properties = Object.fromEntries(this.some(this.#keys).map((key) => [key, inner()]));
        const required = this.some(this.#keys);
        // TypeScript refuses what has nothing in common with a type whose keys may all be missing
        const [first] = Object.keys(properties), needed = required.length === 0 && first !== undefined && !this.#keys.includes(INHERITED) ? [first] : required;
        const more = this.#below(4);
        return {
          ...maybe, ...(kind === "object" && { type: this.#is30 || this.#below(5) > 0 ? "object" : ["object", "null"] }), properties, required: needed,
          ...(more === 0 ? { additionalProperties: inner() } : more === 1 ? { additionalProperties: this.#below(2) === 0 } : {}),
          ...(this.#is30 && kind === "object" && this.#below(5) === 0 && { nullable: true }),
        };
      }
      case "array": return { ...maybe, type: "array", items: inner() };
      case "map": return { type: "object", additionalProperties: inner() };
      case "ref": return { $ref: `#/components/schemas/${this.one(NAMES)}` };
      case "union": return { [this.one(["oneOf", "anyOf"])]: [inner(), inner(), ...(this.#below(3) === 0 ? [inner()] : [])] };
      case "all": return { allOf: [inner(), inner()] };
      case "any": return {};
      default: return { ...maybe, type: kind, ...(this.#is30 && this.#below(5) === 0 && { nullable: true }) };
    }
  }

  /** A value that has a good chance to fit. */
  value(schema: Schema, all: Schema, depth: number = 5): Json {
    if (depth <= 0 || this.#below(9) === 0) return this.one<Json>(["x", "z", 1, 2.5, true, false, null, [], {}, ["x"], { a: "x" }, { a: 1, "b-c": null }]);
    if (schema["nullable"] === true && this.#below(4) === 0) return null;
    const { $ref: ref, enum: allowed, oneOf, anyOf, allOf } = schema;
    if (typeof ref === "string") { const to = all[ref.split("/").at(-1) ?? ""]; return isRecord(to) ? this.value(to, all, depth - 1) : null; }
    if ("const" in schema) return schema["const"] ?? null;
    if (Array.isArray(allowed)) return this.one(allowed as readonly Json[]);
    const options = oneOf ?? anyOf;
    if (Array.isArray(options)) return this.value(this.one(options as readonly Schema[]), all, depth - 1);
    if (Array.isArray(allOf)) {
      const parts = (allOf as readonly Schema[]).map((one) => this.value(one, all, depth - 1));
      return parts.every(isRecord) ? Object.fromEntries(parts.flatMap((one) => Object.entries(one))) : this.one(parts);
    }
    const type = Array.isArray(schema["type"]) ? this.one(schema["type"] as readonly Json[]) : schema["type"] ?? ("properties" in schema ? "object" : undefined);
    switch (type) {
      case "string": return this.one(["x", "y", "other"]);
      case "number": case "integer": return this.one([0, 1, 7]);
      case "boolean": return this.#below(2) === 0;
      case "null": return null;
      case "array": return Array.from({ length: this.#below(3) }, () => this.value(isRecord(schema["items"]) ? schema["items"] : {}, all, depth - 1));
      case "object": {
        const properties = isRecord(schema["properties"]) ? schema["properties"] : {}, required = Array.isArray(schema["required"]) ? schema["required"] as readonly Json[] : [];
        const more = schema["additionalProperties"];
        const keys = [...new Set([...Object.keys(properties), ...required.map(String)])].filter((key) => (required.includes(key) ? this.#below(15) > 0 : this.#below(2) === 0));
        const extra = this.#below(3) === 0 ? ["more"] : [];
        return Object.fromEntries([...keys, ...extra].map((key) => {
          const own = Object.hasOwn(properties, key) ? properties[key] : more;
          return [key, this.value(isRecord(own) ? own : {}, all, depth - 1)];
        }));
      }
      default: return this.one<Json>(["x", 1, null, { a: "x" }]);
    }
  }
}

/** What JSON Schema says, of the keywords that decide a type. Like the generator, it takes `properties` without a `type` for an object. */
function fits(schema: Schema, value: Json, all: Schema, within: readonly string[] = []): boolean {
  if (typeof schema["$ref"] === "string") {
    const name = schema["$ref"].split("/").at(-1) ?? "", to = all[name];
    // The same question again: this way there is no answer to it
    return isRecord(to) && !within.includes(name) && fits(to, value, all, [...within, name]);
  }
  if (schema["nullable"] === true && value === null) return true;
  if ("const" in schema && schema["const"] !== value) return false;
  const list = (key: string): readonly Schema[] | undefined => (Array.isArray(schema[key]) ? schema[key] as readonly Schema[] : undefined);
  if (Array.isArray(schema["enum"]) && !(schema["enum"] as readonly Json[]).includes(value)) return false;
  if (list("allOf")?.every((one) => fits(one, value, all, within)) === false) return false;
  for (const key of ["oneOf", "anyOf"]) if (list(key)?.some((one) => fits(one, value, all, within)) === false) return false;
  const type = schema["type"] ?? ("properties" in schema ? "object" : undefined);
  if (type !== undefined && !(Array.isArray(type) ? type as readonly Json[] : [type]).some((one) => (
    one === "object" ? isRecord(value) : one === "array" ? Array.isArray(value) : one === "null" ? value === null : one === "integer" ? typeof value === "number" : typeof value === one))) return false;
  if (Array.isArray(value) && isRecord(schema["items"])) { const { items } = schema; return (value as readonly Json[]).every((one) => fits(items, one, all)); }
  if (!isRecord(value)) return true;
  const properties = isRecord(schema["properties"]) ? schema["properties"] : {}, more = schema["additionalProperties"];
  if (Array.isArray(schema["required"]) && !(schema["required"] as readonly Json[]).every((key) => typeof key === "string" && Object.hasOwn(value, key))) return false;
  return Object.entries(value).every(([key, one]) => {
    const own = Object.hasOwn(properties, key) ? properties[key] : more;
    return !isRecord(own) || fits(own, one, all);
  });
}

const code = (value: Json): string => (Array.isArray(value) ? `[${(value as readonly Json[]).map(code).join(", ")}]` : isRecord(value) ? `{ ${Object.entries(value).map(([key, one]) => `[${JSON.stringify(key)}]: ${code(one)}`).join(", ")} }` : JSON.stringify(value));

test("the check, the type and the schema agree", async () => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Before anything is imported: Bun finds safeFetch's sources with it too
  writeFileSync(`${dir}tsconfig.json`, JSON.stringify({ extends: "../../tsconfig.base.json", compilerOptions: { noEmit: true, noUnusedLocals: false, lib: ["ES2024", "DOM", "DOM.Iterable"], paths: { "@osofos/safefetch/*": ["../../packages/core/src/*.ts"] } }, include: ["*.ts"] }));
  const refused = new Map<string, number>(), yes: string[] = [], no: string[] = [];
  let written = 0;
  for (let run = 0; run < RUNS; run++) {
    const below = random(SEED + run);
    const is30 = below(2) === 0, asksTypes = below(4) > 0;
    const maker = new Maker(below, is30, asksTypes ? KEYS : [...KEYS, INHERITED]);
    const schemas: Schema = Object.fromEntries(NAMES.map((name) => [name, maker.schema(3)]));
    const responses = { "200": { description: "", content: { "application/json": { schema: { type: "object", required: NAMES, properties: Object.fromEntries(NAMES.map((name) => [name, { $ref: `#/components/schemas/${name}` }])) } } } } };
    const file = `${dir}case${run}.json`;
    writeFileSync(file, JSON.stringify({ openapi: is30 ? "3.0.3" : "3.1.0", info: { title: "*/ x", version: "1" }, paths: { "/x": { get: { operationId: "x", responses } } }, components: { schemas } }));
    const made = generate({ file });
    if (made.code === undefined) {
      for (const { message } of made.problems) refused.set(message, (refused.get(message) ?? 0) + 1);
      continue;
    }
    written++;
    let types = "";
    // Next to keys with names, TypeScript only knows of the others that they are any of all these types
    const isOpen = JSON.stringify(schemas).includes('"additionalProperties":{');
    writeFileSync(`${dir}case${run}.ts`, made.code);
    const module = await import(`${dir}case${run}.ts`) as Readonly<Record<string, Check<unknown>>>;
    for (const name of NAMES) {
      const schema = schemas[name], check = module[name === "two" ? "Two" : name];
      if (!isRecord(schema) || check === undefined) throw new Error(`SEED=${SEED + run}: nothing was written for ${name}`);
      for (let i = 0; i < VALUES; i++) {
        const value = maker.value(schema, schemas);
        const expected = fits(schema, value, schemas), where = `SEED=${SEED + run} RUNS=1 ${name} ${JSON.stringify(schemas)}\n${JSON.stringify(value)}`;
        if (is(check, value) !== expected) throw new Error(`The check says ${!expected}, and the schema ${expected}: ${where}`);
        (expected ? yes : no).push(where);
        if (asksTypes && (expected || !isOpen)) types += `{ const value = ${code(value)}${value === null ? "" : " as const"};\n${expected ? "" : "// @ts-expect-error it doesn't fit\n"}const _: ${name === "two" ? "Two" : name} = value; }\n`;
      }
    }
    writeFileSync(`${dir}case${run}.values.ts`, `import type { ${["One", "Two", "Three"].join(", ")} } from "./case${run}.ts";\n${types}`);
  }

  const tsc = Bun.spawnSync(["bunx", "tsc", "-p", dir], { cwd: new URL("../../..", import.meta.url).pathname });
  if (tsc.exitCode !== 0) throw new Error(`SEED=${SEED}: the type and the check don't agree\n${(tsc.stdout.toString() + tsc.stderr.toString()).split("\n").slice(0, 20).join("\n")}`);
  // Otherwise it would prove nothing
  if (process.env["RUNS"] === undefined) {
    expect(written).toBeGreaterThan(RUNS / 3);
    expect(Math.min(yes.length, no.length)).toBeGreaterThan(written * VALUES * NAMES.length / 10);
  }
  if (process.env["SHOW"] !== undefined) console.log({ written, yes: yes.length, no: no.length, refused });
}, 120_000);
