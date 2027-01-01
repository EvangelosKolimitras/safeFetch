/** Writes shapes and endpoints as TypeScript. Everything from the document is quoted or taken apart first: it may come from anyone. */
import type { Endpoint, Parameter } from "./operations.ts";
import type { Schemas } from "./schemas.ts";
import type { Doc, Field, ObjectShape, Shape } from "./shape.ts";

const WIDTH = 120;
const json = JSON.stringify;
const isIdentifier = (name: string): boolean => /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name);
const keyOf = (name: string): string => (isIdentifier(name) ? name : json(name));
/** `{ "__proto__": x }` would set the prototype, and not a key. */
const literalKey = (name: string): string => (name === "__proto__" ? `["__proto__"]` : keyOf(name));
const indented = (text: string): string => text.replaceAll("\n", "\n  ");
const block = (open: string, lines: readonly string[], close: string): string => {
  const line = `${open} ${lines.join(" ").replace(/[;,]$/, "")} ${close}`;
  return lines.length === 0 ? `${open}${close}` : line.length <= WIDTH && !line.includes("\n") && !line.includes("/**") ? line : `${open}\n${lines.map((one) => `  ${indented(one)}`).join("\n")}\n${close}`;
};

/** A comment, which nothing in the text can end or turn into an instruction. */
export function comment(doc: Doc | undefined, more: readonly string[] = []): string {
  const text = [doc?.text?.trim() ?? "", ...more].filter((one) => one !== "").join("\n\n");
  const lines = [...(text === "" ? [] : text.split(/\r\n|[\n\r\u2028\u2029]/)), ...(doc?.deprecated === true ? ["@deprecated"] : [])]
    .map((line) => (line === "@deprecated" && doc?.deprecated === true ? line : line.trimEnd().replaceAll("*/", "*\\/").replace(/^(\s*)@/, "$1\\@")));
  const [only = ""] = lines;
  if (lines.length === 0) return "";
  return lines.length === 1 && only.length <= WIDTH ? `/** ${only} */\n` : `/**\n${lines.map((line) => ` *${line === "" ? "" : ` ${line}`}`).join("\n")}\n */\n`;
}

export class Writer {
  readonly #schemas: Schemas;
  /** What each shape with a name is called. */
  readonly #names: ReadonlyMap<string, string>;
  readonly #brands: ReadonlySet<string>;
  readonly #checked = new Set<string>();
  readonly #typed = new Set<string>();
  /** The checks that are being written: one of these can only be looked up later. */
  readonly #open = new Set<string>();
  readonly #declared: string[] = [];

  constructor(schemas: Schemas, names: ReadonlyMap<string, string>, brands: ReadonlySet<string>) {
    this.#schemas = schemas;
    this.#names = names;
    this.#brands = brands;
  }

  /** The endpoints, with every type and check they need before them. */
  write(endpoints: readonly Endpoint[]): readonly string[] {
    const written = endpoints.map((endpoint) => this.#endpoint(endpoint));
    return [...this.#declared, ...written];
  }

  #name(key: string): string {
    const name = this.#names.get(this.#schemas.canonical(key));
    if (name === undefined) throw new Error(`No name for ${key}`);
    return name;
  }

  // Declarations

  /** Declares a name's type, and its check if one is needed, after what the check uses. */
  #declare(key: string, withCheck: boolean): string {
    const at = this.#schemas.canonical(key), name = this.#name(at);
    if (withCheck ? this.#checked.has(at) : this.#typed.has(at)) return name;
    const isNew = !this.#typed.has(at);
    this.#typed.add(at);
    const shape = this.#schemas.open(at);
    let check = "";
    if (withCheck) {
      this.#checked.add(at);
      this.#open.add(at);
      const text = this.#brands.has(at) ? `c.brand(${this.#check(shape)}, ${json(name)})` : this.#check(shape);
      this.#open.delete(at);
      check = `export const ${name}: c.Check<${name}> = ${pure(text)};\n`;
    }
    if (isNew) this.#types.set(at, `${comment(this.#schemas.named.get(at)?.doc)}${this.#declaration(name, at, shape)}\n`);
    const type = this.#types.get(at) ?? "";
    if (withCheck) {
      const before = this.#slots.get(at);
      // Its type is there already, for a request: the check goes where it is needed
      if (before === undefined) this.#declared.push(type + check);
      else this.#declared.push(check);
      this.#slots.set(at, true);
    } else if (!this.#slots.has(at)) {
      this.#declared.push(type);
      this.#slots.set(at, true);
    }
    return name;
  }
  readonly #types = new Map<string, string>();
  readonly #slots = new Map<string, true>();

  #declaration(name: string, key: string, shape: Shape): string {
    if (this.#brands.has(key)) return `export type ${name} = c.Branded<${this.#type(shape)}, ${json(name)}>;`;
    if (shape.kind === "object" && shape.fields.length > 0 && shape.narrows === undefined) return `export interface ${name} ${this.#object(shape)}`;
    const text = this.#type(shape);
    return `export type ${name} = ${text};`;
  }

  // Types

  #type(shape: Shape): string {
    switch (shape.kind) {
      case "any": return "unknown";
      case "never": return "never";
      case "nothing": return "undefined";
      case "string": case "number": case "boolean": return shape.kind;
      case "blob": return "Blob";
      case "literal": return unionText(shape.values.map((value) => json(value)));
      case "array": {
        const item = this.#type(shape.item);
        return `readonly ${/^[\w$.]+$/.test(item) || item.startsWith("{") && item.endsWith("}") && !item.includes("} ") ? item : `(${item})`}[]`;
      }
      case "ref": return this.#declare(shape.key, false);
      case "object":
        if (shape.narrows !== undefined) return `${this.#declare(shape.narrows.key, false)} & ${block("{", shape.narrows.fields.map((field) => this.#field(field)), "}")}`;
        return this.#object(shape);
      case "union": {
        const isOpen = shape.options.some((one) => one.kind === "string");
        return unionText(shape.options.flatMap((one) => {
          // With `string` itself, an editor would no longer suggest the known ones
          if (one.kind === "string" && shape.options.some((other) => other.kind === "literal" && other.values.some((value) => typeof value === "string"))) return ["(string & {})"];
          if (one.kind === "literal") return one.values.map((value) => json(value));
          return [one.kind === "array" || one.kind === "object" && one.narrows !== undefined ? `(${this.#type(one)})` : this.#type(one)];
        }).toSorted((a, b) => (isOpen ? Number(a === "(string & {})") - Number(b === "(string & {})") : 0)));
      }
    }
  }

  #object({ fields, rest }: ObjectShape): string {
    const lines = fields.map((field) => this.#field(field));
    if (rest !== undefined || fields.length === 0) {
      // TypeScript wants the named keys to fit in here too
      const all = new Set([this.#type(rest ?? { kind: "any" }), ...fields.map((field) => this.#type(field.shape)), ...(fields.some((field) => field.optional) ? ["undefined"] : [])]);
      lines.push(`readonly [key: string]: ${all.has("unknown") ? "unknown" : unionText([...all])};`);
    }
    return block("{", lines, "}");
  }

  #field({ name, shape, optional, doc }: Field): string {
    return `${comment(doc)}readonly ${keyOf(name)}${optional ? "?" : ""}: ${this.#type(shape)};`;
  }

  // Checks

  #check(shape: Shape): string {
    switch (shape.kind) {
      case "any": return "c.unknown";
      case "string": case "number": case "boolean": return `c.${shape.kind}`;
      case "literal": return `c.literal(${shape.values.map((value) => json(value)).join(", ")})`;
      case "array": return `c.array(${this.#check(shape.item)})`;
      case "ref": {
        const at = this.#schemas.canonical(shape.key);
        return this.#open.has(at) ? `c.lazy(() => ${this.#name(at)})` : this.#declare(at, true);
      }
      case "object": {
        const rest = shape.rest === undefined ? undefined : this.#check(shape.rest);
        if (shape.fields.length === 0) return `c.record(${rest ?? "c.unknown"})`;
        const fields = shape.fields.map((field) => `${literalKey(field.name)}: ${field.optional ? `c.optional(${this.#check(field.shape)})` : this.#check(field.shape)},`);
        return rest === undefined ? `c.object(${block("{", fields, "}")})` : `c.object(${block("{", fields, "}")}, ${rest})`;
      }
      case "union": {
        const { options } = shape;
        if (options.some((one) => one.kind === "nothing")) return `c.optional(${this.#either(options.filter((one) => one.kind !== "nothing"))})`;
        const holdsNull = options.some((one) => one.kind === "literal" && one.values.includes(null));
        const others = options.flatMap((one): Shape[] => {
          if (one.kind !== "literal") return [one];
          const values = one.values.filter((value) => value !== null);
          return values.length === 0 ? [] : [{ kind: "literal", values }];
        });
        return holdsNull ? `c.nullable(${this.#either(others)})` : this.#either(others);
      }
      case "never": return "c.never";
      case "nothing": case "blob": throw new Error(`An answer can't be ${shape.kind}`);
    }
  }

  #either(options: readonly Shape[]): string {
    const isText = options.some((one) => one.kind === "string");
    const needed = options.filter((one) => !(isText && one.kind === "literal" && one.values.every((value) => typeof value === "string")));
    const [only, ...more] = needed.map((one) => this.#check(one));
    if (only === undefined) throw new Error("A union of nothing");
    return more.length === 0 ? only : `c.union(${[only, ...more].join(", ")})`;
  }

  // Endpoints

  #endpoint(endpoint: Endpoint): string {
    const input = this.#input(endpoint);
    const record = (values: Readonly<Record<string, string>>): string => block("{", Object.entries(values).map(([key, value]) => `${literalKey(key)}: ${json(value)},`), "}");
    const errors = Object.entries(endpoint.errors).map(([code, shape]) => `${/^\d+$/.test(code) ? code : json(code)}: ${this.#check(shape)},`);
    const lines = [
      ...(input === undefined ? [] : [`input: /*#__PURE__*/ inputOf<${input}>(),`]),
      ...(Object.keys(endpoint.fixed).length === 0 ? [] : [`headers: ${record(endpoint.fixed)},`]),
      ...(Object.keys(endpoint.styles).length === 0 ? [] : [`search: ${record(endpoint.styles)},`]),
      ...(endpoint.form === undefined ? [] : [`form: ${json(endpoint.form)},`]),
      ...(endpoint.as === undefined ? [] : [`as: ${json(endpoint.as)},`]),
      ...(endpoint.schema === undefined ? [] : [`schema: ${this.#check(endpoint.schema)},`]),
      ...(errors.length === 0 ? [] : [`errors: ${block("{", errors, "}")},`]),
    ];
    const spec = lines.length === 0 ? "" : `, ${lines.length === 1 && !(lines[0] ?? "").includes("\n") ? block("{", lines, "}") : `{\n${lines.map((line) => `  ${indented(line)}`).join("\n")}\n}`}`;
    return `${comment(endpoint.doc, [`\`${endpoint.title}\``])}export const ${endpoint.name} = /*#__PURE__*/ endpoint(${json(endpoint.route)}${spec});\n`;
  }

  /** What a call takes; `undefined` when that is nothing. */
  #input({ params, search, headers, key, bodies, bodyOptional }: Endpoint): string | undefined {
    const group = (name: "params" | "search" | "headers", all: readonly Parameter[], more: string = ""): readonly string[] => {
      if (all.length === 0) return [];
      const fields = all.map((one) => `${comment(one.doc)}readonly ${keyOf(one.name)}${one.optional ? "?" : ""}: ${name === "search" && one.shape.kind === "any" ? "string | number | boolean | readonly (string | number | boolean)[]" : this.#parameter(one)}${one.optional ? more : ""};`);
      return [`readonly ${name}${all.every((one) => one.optional) ? "?" : ""}: ${block("{", fields, "}")};`];
    };
    const common = [
      ...group("params", params), ...group("search", search, " | undefined"), ...group("headers", headers, " | undefined"),
      ...(key === "required" ? [`readonly idempotencyKey: import("@osofos/safefetch").IdempotencyKey;`] : []),
    ];
    const mark = bodyOptional ? "?" : "";
    const sent = bodies.map((body) => `readonly ${body.as}${mark}: ${body.shape === undefined ? body.type ?? "BodyInit" : this.#type(body.shape)};`);
    if (sent.length < 2) {
      const all = [...common, ...sent];
      return all.length === 0 ? undefined : block("{", all, "}");
    }
    // One of them, and not both
    const either = bodies.map((_, i) => block("{", [sent[i] ?? "", ...bodies.filter((_other, j) => i !== j).map((other) => `readonly ${other.as}?: never;`)], "}")).join(" | ");
    return common.length === 0 ? either : `${block("{", common, "}")} & (${either})`;
  }

  #parameter({ shape, template }: Parameter): string {
    if (template !== undefined) return `\`${template.map((part) => (typeof part === "string" ? part.replaceAll(/[`\\]|\$\{/g, "\\$&") : `\${${this.#value(part)}}`)).join("")}\``;
    return this.#value(shape);
  }

  /** In a URL or a header, "anything" is what can be written there. */
  #value(shape: Shape): string {
    return shape.kind === "any" ? "string | number" : this.#type(shape);
  }
}

/** A long list of options goes on lines of its own. */
function unionText(options: readonly string[]): string {
  // One that has lines of its own goes in brackets
  const all = [...new Set(options)].map((one) => (one.startsWith("\n") ? `(${one})` : one)), line = all.join(" | ");
  return (line.length <= WIDTH && !line.includes("\n")) || all.length === 1 ? line : `\n  | ${all.map(indented).join("\n  | ")}`;
}

/** Marks what a bundler may leave out when nothing uses it. One mark is for one call, so several go into a function. */
function pure(text: string): string {
  const calls = text.match(/\bc\.\w+\(/g)?.length ?? 0;
  return calls === 0 ? text : calls === 1 ? `/*#__PURE__*/ ${text}` : `/*#__PURE__*/ (() => ${text})()`;
}
