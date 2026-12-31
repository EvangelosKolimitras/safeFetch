/** What a value looks like, as far as TypeScript can say it. */
export type Shape =
  /** The document says that it can be anything. */
  | { readonly kind: "any" }
  /** Nothing fits. */
  | { readonly kind: "never" }
  /** There may be no answer at all, as with a 204. */
  | { readonly kind: "nothing" }
  | { readonly kind: "string" | "number" | "boolean" }
  /** A file, in a form. */
  | { readonly kind: "blob" }
  | { readonly kind: "literal"; readonly values: readonly Literal[] }
  | { readonly kind: "array"; readonly item: Shape }
  | ObjectShape
  | { readonly kind: "union"; readonly options: readonly Shape[] }
  /** One with a name: see `Schemas`. */
  | { readonly kind: "ref"; readonly key: string };

export type Literal = string | number | boolean | null;

export interface ObjectShape {
  readonly kind: "object";
  readonly fields: readonly Field[];
  /** What the keys nobody named hold; left out when the document doesn't say. */
  readonly rest?: Shape | undefined;
  /** A named shape this is a kind of, and the fields that tell them apart. */
  readonly narrows?: { readonly key: string; readonly fields: readonly Field[] } | undefined;
}

export interface Field {
  readonly name: string;
  readonly shape: Shape;
  readonly optional: boolean;
  readonly doc?: Doc | undefined;
}

export interface Doc {
  readonly text?: string | undefined;
  readonly deprecated?: boolean | undefined;
}

export const ANY: Shape = { kind: "any" };
export const NEVER: Shape = { kind: "never" };
export const NOTHING: Shape = { kind: "nothing" };
export const STRING: Shape = { kind: "string" };
export const NULL: Shape = { kind: "literal", values: [null] };

/** Any one of these, without what is there twice. */
export function unionOf(shapes: readonly Shape[]): Shape {
  const flat = shapes.flatMap((shape) => (shape.kind === "union" ? shape.options : [shape])).filter((shape) => shape.kind !== "never");
  if (flat.some((shape) => shape.kind === "any")) return ANY;
  const literals = [...new Set(flat.flatMap((shape) => (shape.kind === "literal" ? shape.values : [])))];
  const seen = new Set<string>();
  const others = flat.filter((shape) => {
    const text = JSON.stringify(shape);
    return shape.kind !== "literal" && !seen.has(text) && seen.add(text);
  });
  const options: readonly Shape[] = literals.length === 0 ? others : [...others, { kind: "literal", values: literals }];
  const [only = NEVER] = options;
  return options.length < 2 ? only : { kind: "union", options };
}

/** Two shapes that contain themselves would be put together for ever. */
export class Endless extends Error {}

/** What fits both. `open` gives the shape behind a name; `within` is what is being put together already. */
export function both(a: Shape, b: Shape, open: (key: string) => Shape, within: readonly string[] = []): Shape {
  if (a.kind === "any") return b;
  if (b.kind === "any") return a;
  if (a.kind === "ref" && b.kind === "ref" && a.key === b.key) return a;
  if (a.kind === "ref" || b.kind === "ref") {
    const pair = JSON.stringify([a, b]);
    if (within.includes(pair)) throw new Endless();
    const inside = [...within, pair];
    return a.kind === "ref" ? both(open(a.key), b, open, inside) : both(a, b.kind === "ref" ? open(b.key) : b, open, inside);
  }
  if (a.kind === "union") return unionOf(a.options.map((one) => both(one, b, open, within)));
  if (b.kind === "union") return unionOf(b.options.map((one) => both(a, one, open, within)));
  if (a.kind === "literal" || b.kind === "literal") {
    const [literal, other] = a.kind === "literal" ? [a, b] : [b as Shape & { readonly kind: "literal" }, a];
    const values = literal.values.filter((value) => (other.kind === "literal" ? other.values.includes(value) : value !== null && typeof value === other.kind));
    return values.length === 0 ? NEVER : { kind: "literal", values };
  }
  if (a.kind === "array" && b.kind === "array") return { kind: "array", item: both(a.item, b.item, open, within) };
  if (a.kind === "object" && b.kind === "object") return bothObjects(a, b, open, within);
  return a.kind === b.kind ? a : NEVER;
}

function bothObjects(a: ObjectShape, b: ObjectShape, open: (key: string) => Shape, within: readonly string[]): Shape {
  const fields: Field[] = [];
  for (const name of new Set([...a.fields, ...b.fields].map((field) => field.name))) {
    const one = a.fields.find((field) => field.name === name), other = b.fields.find((field) => field.name === name);
    const shape = both(one?.shape ?? a.rest ?? ANY, other?.shape ?? b.rest ?? ANY, open, within);
    const optional = one?.optional !== false && other?.optional !== false;
    if (shape.kind === "never" && !optional) return NEVER;
    fields.push({ name, shape, optional, doc: other?.doc ?? one?.doc });
  }
  const rest = a.rest === undefined ? b.rest : b.rest === undefined ? a.rest : both(a.rest, b.rest, open, within);
  return { kind: "object", fields, ...(rest !== undefined && { rest }) };
}
