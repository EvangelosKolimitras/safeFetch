/** Turns the schemas of a document into shapes. */
import { isDictionary, Problem, type Dictionary, type Documents, type Node } from "./document.ts";
import { ANY, both, Endless, NEVER, NULL, STRING, unionOf, type Doc, type Field, type Literal, type ObjectShape, type Shape } from "./shape.ts";

/** Where a value goes: into the app, out of it as JSON, or out of it in a form. */
export type Use = "answer" | "input" | "form";

/** A schema with a name. */
export interface Named {
  readonly key: string;
  readonly node: Node;
  readonly use: Use;
  readonly doc: Doc | undefined;
}

/** What decides a shape: without any of these, a schema says nothing. */
const SHAPING = ["type", "properties", "required", "items", "additionalProperties", "enum", "const", "allOf", "oneOf", "anyOf", "patternProperties", "prefixItems", "if", "nullable"];
const USES: readonly Use[] = ["answer", "input", "form"];
/** More than this, and nobody can read the type. */
const MOST = 200;

export class Schemas {
  readonly #documents: Documents;
  /** Schemas that may be anything because you said so, and whether they were met. */
  readonly #unknown: ReadonlySet<string>;
  readonly #is30: boolean;
  readonly problems: Problem[] = [];
  readonly met: Set<string> = new Set();
  readonly named: Map<string, Named> = new Map();
  /** Shapes that got a name where they are used. */
  readonly inlined: Map<string, { readonly name: string; readonly shape: Shape }> = new Map();
  readonly #shapes = new Map<string, Shape | "open">();
  /** Names whose shape isn't the same for each use. */
  #different: ReadonlySet<string> | undefined;

  constructor(documents: Documents, options: { readonly unknown: ReadonlySet<string>; readonly is30: boolean }) {
    this.#documents = documents;
    this.#unknown = options.unknown;
    this.#is30 = options.is30;
  }

  /** The shape a schema describes; {@link ANY} where it has a problem, which is noted. */
  of(node: Node, use: Use): Shape {
    try {
      return this.#shape(node, use);
    } catch (error) {
      if (error instanceof Endless) this.problems.push(new Problem("Two schemas that contain themselves can't be put together", node));
      else if (error instanceof Problem) this.problems.push(error);
      else throw error;
      return ANY;
    }
  }

  /** Gives a shape a name, unless it is a word or has one. */
  inline(shape: Shape, name: string): Shape {
    if (!["array", "object", "union", "literal"].includes(shape.kind)) return shape;
    const key = `inline ${name}`;
    this.inlined.set(key, { name, shape });
    return { kind: "ref", key };
  }

  /** The shape behind a name. */
  open(key: string): Shape {
    const inlined = this.inlined.get(key);
    if (inlined !== undefined) return inlined.shape;
    const known = this.#shapes.get(key);
    const named = this.named.get(key);
    if (named === undefined) throw new Error(`Nothing is called ${key}`);
    if (known === "open") throw new Problem("This contains itself in a way no value can: through allOf, or as nothing but itself", named.node);
    if (known !== undefined) return known;
    this.#shapes.set(key, "open");
    const shape = this.of(named.node, named.use);
    this.#shapes.set(key, shape);
    return shape;
  }

  /** The shape itself, through every name. */
  resolve(shape: Shape): Shape {
    return shape.kind === "ref" ? this.resolve(this.open(shape.key)) : shape;
  }

  /** Every name with a shape, once everything was asked for. */
  finish(): void {
    // Opening one can meet more
    for (const key of this.named.keys()) this.open(key);
    // With an object or a list in between, data can contain its own kind; without, no value comes to an end
    const leads = (shape: Shape, to: string, seen: Set<string>): boolean => {
      if (shape.kind === "union") return shape.options.some((one) => leads(one, to, seen));
      if (shape.kind !== "ref") return false;
      if (shape.key === to) return true;
      if (seen.has(shape.key)) return false;
      seen.add(shape.key);
      return leads(this.open(shape.key), to, seen);
    };
    for (const [key, { node }] of this.named) if (leads(this.open(key), key, new Set())) this.problems.push(new Problem("This is one of its own options, so no value ever comes to an end", node));
    const text = new Map<string, string>(), refs = new Map<string, ReadonlySet<string>>();
    const base = (key: string): string => key.slice(key.indexOf(" ") + 1);
    for (const key of this.named.keys()) {
      const found = new Set<string>();
      text.set(key, JSON.stringify(this.open(key), (_, value: unknown) => {
        if (!isDictionary(value) || value["kind"] !== "ref" && !("key" in value)) return value;
        found.add(base(String(value["key"])));
        return { ...value, key: base(String(value["key"])) };
      }));
      refs.set(key, found);
    }
    const different = new Set<string>();
    for (let before = -1; before !== different.size;) {
      before = different.size;
      for (const [key, { use }] of this.named) {
        if (use === "answer") continue;
        const other = `${USES[USES.indexOf(use) - 1]} ${base(key)}`;
        if (text.get(key) !== text.get(other) || [...(refs.get(key) ?? [])].some((one) => different.has(`${use} ${one}`))) different.add(key);
      }
    }
    this.#different = different;
  }

  /** The name to use: most schemas are the same whatever they are used for. */
  canonical(key: string): string {
    const named = this.named.get(key);
    if (named === undefined || named.use === "answer" || this.#different?.has(key) === true) return key;
    return this.canonical(`${USES[USES.indexOf(named.use) - 1]} ${key.slice(key.indexOf(" ") + 1)}`);
  }

  /** What a schema says about itself. */
  doc(node: Node): Doc | undefined {
    if (!isDictionary(node.value)) return undefined;
    const { title, description, deprecated } = node.value;
    const text = typeof description === "string" && description.trim() !== "" ? description : typeof title === "string" ? title : undefined;
    return text === undefined && deprecated !== true ? undefined : { text, deprecated: deprecated === true };
  }

  #ref(ref: string, node: Node, use: Use): Shape {
    const target = this.#documents.target(ref, node);
    const pointer = this.#documents.pointer(target);
    for (const each of USES) {
      const key = `${each} ${pointer}`;
      if (!this.named.has(key)) this.named.set(key, { key, node: target, use: each, doc: this.doc(target) });
    }
    return { kind: "ref", key: `${use} ${pointer}` };
  }

  #shape(node: Node, use: Use): Shape {
    const { value } = node;
    const pointer = this.#documents.pointer(node);
    if (this.#unknown.has(pointer)) {
      this.met.add(pointer);
      return ANY;
    }
    if (value === undefined || value === true) return ANY;
    if (value === false) return NEVER;
    if (!isDictionary(value)) throw new Problem("This should be a schema", node);
    if (typeof value["$ref"] === "string") {
      const ref = this.#ref(value["$ref"], node, use);
      const own: Dictionary = Object.fromEntries(Object.entries(value).filter(([key]) => key !== "$ref" && SHAPING.includes(key)));
      // 3.0 says that nothing next to $ref counts. Who writes `nullable` there means it, and one `null` more to handle does no harm
      if (this.#is30) return own["nullable"] === true ? unionOf([ref, NULL]) : ref;
      return Object.keys(own).length === 0 ? ref : this.#both(ref, this.#own({ ...node, value: own }, own, use), node);
    }
    return this.#own(node, value, use);
  }

  #both(a: Shape, b: Shape, node: Node): Shape {
    const size = (shape: Shape): number => (shape.kind === "union" ? shape.options.length : 1);
    if (size(a) * size(b) > MOST) throw new Problem(`Put together, these are more than ${MOST} kinds of value`, node);
    const shape = both(a, b, (key) => this.open(key));
    if (shape.kind === "never" && a.kind !== "never" && b.kind !== "never") throw new Problem("No value fits all of this: its parts contradict each other", node);
    return shape;
  }

  #own(node: Node, schema: Dictionary, use: Use): Shape {
    for (const keyword of ["$dynamicRef", "$recursiveRef", "prefixItems"]) if (keyword in schema) throw new Problem(`${keyword} isn't supported`, node);
    let shape = this.#typed(node, schema, use);
    const parts = (keyword: string): readonly Node[] => {
      const list = this.#documents.child(node, keyword);
      if (list.value === undefined) return [];
      if (!Array.isArray(list.value) || list.value.length === 0) throw new Problem(`${keyword} should be a list of schemas`, list);
      return this.#documents.children(list).map(([, one]) => one);
    };
    for (const part of parts("allOf")) shape = this.#both(shape, this.#shape(part, use), node);
    for (const keyword of ["oneOf", "anyOf"]) {
      const options = parts(keyword);
      if (options.length === 0) continue;
      shape = this.#both(shape, unionOf(options.map((one) => this.#told(node, one, this.#shape(one, use)))), node);
    }
    if (shape.kind === "any" && ["if", "dependentSchemas"].some((keyword) => keyword in schema)) throw new Problem("What this looks like depends on conditions, which isn't supported", node);
    return schema["nullable"] === true ? unionOf([shape, NULL]) : shape;
  }

  /** One option of a union, with the value that tells it from the others. */
  #told(union: Node, option: Node, shape: Shape): Shape {
    const discriminator = this.#documents.child(union, "discriminator");
    const name = this.#documents.child(discriminator, "propertyName").value;
    if (typeof name !== "string" || shape.kind !== "ref") return shape;
    const pointer = shape.key.slice(shape.key.indexOf(" ") + 1);
    const values = this.#documents.children(this.#documents.child(discriminator, "mapping")).filter(([, to]) => {
      if (typeof to.value !== "string") return false;
      const ref = /[#/]/.test(to.value) || to.value.includes(".") ? to.value : `#/components/schemas/${to.value}`;
      return this.#documents.pointer(this.#documents.target(ref, to)) === pointer;
    }).map(([value]) => value);
    const field: Field = { name, shape: { kind: "literal", values: values.length > 0 ? values : [this.#documents.follow(option).path.at(-1) ?? ""] }, optional: false };
    // One that contains this union isn't known yet, and only its own words can tell
    if (this.#shapes.get(shape.key) === "open") return shape;
    const known = this.resolve(shape);
    if (known.kind !== "object") return shape;
    const own = known.fields.find((one) => one.name === name);
    // It says so itself
    if (own?.optional === false && this.resolve(own.shape).kind === "literal") return shape;
    const narrowed = both(known, { kind: "object", fields: [field] }, (key) => this.open(key));
    if (narrowed.kind !== "object") return shape;
    return { ...narrowed, narrows: { key: shape.key, fields: narrowed.fields.filter((one) => one.name === name).map(({ doc: _, ...one }) => one) } };
  }

  /** What `type`, `enum` and `const` say, and what goes with each type. */
  #typed(node: Node, schema: Dictionary, use: Use): Shape {
    const { type } = schema;
    const types: readonly unknown[] = type === undefined ? impliedTypes(schema) : Array.isArray(type) ? type : [type];
    const shape = types.length === 0 ? ANY : unionOf(types.map((one) => this.#ofType(one, node, schema, use)));
    const allowed = "const" in schema ? [schema["const"]] : schema["enum"];
    if (allowed === undefined) return shape;
    if (!Array.isArray(allowed)) throw new Problem("enum should be a list of values", node);
    if (allowed.length === 0) throw new Problem("Nothing fits an empty enum", node);
    const values = allowed.filter((value): value is Literal => value === null || ["string", "number", "boolean"].includes(typeof value));
    if (values.length < allowed.length) throw new Problem("Only text, numbers, true, false and null can be the values of enum or const here", node);
    const fitting = both(shape, { kind: "literal", values }, (key) => this.open(key));
    // Written with another type than it says, such as "1" for a number: nobody can tell which is meant
    if (fitting.kind === "never") throw new Problem(`None of the values of enum or const is of type ${types.map(String).join(" or ")}`, node);
    return fitting;
  }

  #ofType(type: unknown, node: Node, schema: Dictionary, use: Use): Shape {
    switch (type) {
      case "string": return use === "form" && (schema["format"] === "binary" || ("contentMediaType" in schema && !("contentEncoding" in schema))) ? { kind: "blob" } : STRING;
      case "integer": case "number": return { kind: "number" };
      case "boolean": return { kind: "boolean" };
      case "null": return NULL;
      case "array": return { kind: "array", item: this.of(this.#documents.child(node, "items"), use) };
      case "object": return this.#object(node, schema, use);
      default: throw new Problem(`There is no type ${JSON.stringify(type)}`, node);
    }
  }

  #object(node: Node, schema: Dictionary, use: Use): ObjectShape {
    const patterns = this.#documents.children(this.#documents.child(node, "patternProperties"));
    if (patterns.some(([, one]) => one.value !== false && one.value !== true && !(isDictionary(one.value) && Object.keys(one.value).length === 0))) throw new Problem("patternProperties isn't supported", node);
    const required: readonly unknown[] = Array.isArray(schema["required"]) ? schema["required"] : [];
    const fields: Field[] = [], hidden = new Set<string>();
    const properties = this.#documents.child(node, "properties");
    // Its own keys, `x-` ones too: these are names the API uses
    for (const name of isDictionary(properties.value) ? Object.keys(properties.value) : []) {
      const at = this.#documents.child(properties, name);
      if (this.#isHidden(at, use)) {
        hidden.add(name);
        continue;
      }
      fields.push({ name, shape: this.of(at, use), optional: !required.includes(name), doc: this.doc(at) });
    }
    const more = this.#documents.child(node, "additionalProperties");
    const rest = more.value === undefined || more.value === true || more.value === false ? undefined : this.of(more, use);
    for (const name of required) if (typeof name === "string" && !hidden.has(name) && !fields.some((field) => field.name === name)) fields.push({ name, shape: rest ?? ANY, optional: false });
    return { kind: "object", fields, ...(rest !== undefined && (rest.kind !== "any" || fields.length === 0) && { rest }) };
  }

  /** Whether it is only sent the other way. */
  #isHidden(node: Node, use: Use): boolean {
    const word = use === "answer" ? "writeOnly" : "readOnly";
    if (isDictionary(node.value) && node.value[word] === true) return true;
    if (!isDictionary(node.value) || typeof node.value["$ref"] !== "string") return false;
    const target = this.#documents.follow(node).value;
    return isDictionary(target) && target[word] === true;
  }
}

/** The types a schema means without saying so. */
function impliedTypes(schema: Dictionary): readonly string[] {
  if ("enum" in schema || "const" in schema) return [];
  if (["properties", "required", "patternProperties"].some((key) => key in schema) || isDictionary(schema["additionalProperties"])) return ["object"];
  return "items" in schema ? ["array"] : [];
}
