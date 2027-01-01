import type { Issue } from "./errors.ts";

/** What a [Standard Schema](https://standardschema.dev) validator answers. */
export type SchemaResult<T> =
  | { readonly value: T; readonly issues?: undefined }
  | { readonly issues: readonly SchemaIssue[] };

/** One problem, as Standard Schema writes it. */
export interface SchemaIssue {
  readonly message: string;
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
}

/** The part of [Standard Schema](https://standardschema.dev) safeFetch uses. safeFetch's own checks and many schema libraries have it. */
export interface StandardSchema<T> {
  /** Where every library puts it. */
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => SchemaResult<T> | Promise<SchemaResult<T>>;
  };
}

/** What tells whether data from outside is a `T`: a check from `@osofos/safefetch/check`, a type predicate, or any Standard Schema. */
export type Schema<T> = ((value: unknown) => value is T) | StandardSchema<T>;

/** `any` and lists of it prove nothing: `unknown` in their place. */
type Proven<T> = 0 extends 1 & T ? unknown : T extends readonly (infer Item)[] ? (0 extends 1 & Item ? readonly unknown[] : T) : T;

/** The type a schema proves. */
export type SchemaData<S> =
  S extends { readonly "~standard": { readonly validate: (value: never) => infer R } }
    ? Awaited<R> extends infer Answer ? Answer extends { readonly value: infer T } ? Proven<T> : never : never
    : S extends (value: unknown) => value is infer T ? Proven<T> : never;

/** Check a value. A schema that throws has a bug in it, and this rejects. */
export async function validate(value: unknown, schema: Schema<unknown>): Promise<{ readonly value: unknown } | { readonly issues: readonly Issue[] }> {
  // First: some libraries' schemas are functions too
  if ("~standard" in schema) {
    const result = await schema["~standard"].validate(value);
    if (result.issues === undefined) return { value: result.value };
    return { issues: result.issues.map(({ message, path = [] }) => ({ message, path: path.map((at) => (typeof at === "object" ? at.key : at)) })) };
  }
  return schema(value) ? { value } : { issues: [{ message: "Not the expected shape", path: [] }] };
}
