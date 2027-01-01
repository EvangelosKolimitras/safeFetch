/**
 * Writes typed endpoints for safeFetch from an OpenAPI 3.0 or 3.1 document:
 * what each request takes, checks for what it answers, and the shapes of its
 * errors.
 *
 * @module
 */
import { basename } from "node:path";
import { Documents, isDictionary, Problem, type Node } from "./document.ts";
import { comment, Writer } from "./emit.ts";
import { Names, typeName } from "./names.ts";
import { endpointsOf, serverUrl } from "./operations.ts";
import { Schemas } from "./schemas.ts";

/** What {@link generate} takes. */
export interface GenerateOptions {
  /** The document: YAML or JSON. It can refer to other files. */
  readonly file: string;
  /** Schemas that may become `unknown`, by where they are: `"#/components/schemas/Odd"`. */
  readonly unknown?: readonly string[];
  /** Operations to leave out, by their `operationId`, or as `"GET /users/{id}"`. */
  readonly skip?: readonly string[];
  /** Schemas whose values get a type of their own, by name: a `UserId` then can't be used as an `OrderId`. */
  readonly brand?: readonly string[];
}

/** Something that has to be decided before there can be code. */
export interface GenerateProblem {
  readonly message: string;
  /** `"api.yaml:12"`. */
  readonly place: string | undefined;
  /** Where it is in the document: what `unknown` takes. */
  readonly pointer: string | undefined;
}

/** What {@link generate} gives. */
export interface Generated {
  /** The file to write; `undefined` when there are problems. */
  readonly code: string | undefined;
  readonly problems: readonly GenerateProblem[];
  /** What isn't as the document has it, and why. */
  readonly notes: readonly string[];
  readonly endpoints: number;
}

/** Write the code for a document. */
export function generate(options: GenerateOptions): Generated {
  const documents = new Documents(options.file);
  const problems: Problem[] = [], notes: string[] = [];
  const failed = (all: readonly Problem[]): Generated => {
    const seen = new Set<string>();
    return {
      code: undefined, notes, endpoints: 0,
      problems: all.map(({ message, at }) => ({ message, place: at && documents.place(at), pointer: at && documents.pointer(at) }))
        .filter(({ message, pointer }) => !seen.has(`${message} ${pointer}`) && seen.add(`${message} ${pointer}`)),
    };
  };
  try {
    const root = documents.root();
    const version = versionOf(root);
    const unknown = new Set(options.unknown), skip = new Set(options.skip), skipped = new Set<string>();
    const schemas = new Schemas(documents, { unknown, is30: version.startsWith("3.0") });
    const names = new Names();
    // First, so that what is in the document keeps its name
    const components = new Map(documents.children(documents.child(root, "components", "schemas")).map(([name, node]) => [documents.pointer(node), names.take(typeName(name))]));

    const endpoints = endpointsOf({ documents, schemas, names, skip, skipped, problems, notes });
    schemas.finish();
    const called = new Map<string, string>();
    for (const [key, { node, use }] of schemas.named) {
      const pointer = documents.pointer(node);
      const base = components.get(pointer) ?? names.take(typeName(node.path.at(-1) ?? basename(node.file).replace(/\.\w+$/, "")));
      components.set(pointer, base);
      if (schemas.canonical(key) === key) called.set(key, use === "answer" ? base : names.take(`${base}${use === "input" ? "Input" : "Form"}`));
    }
    for (const [key, { name }] of schemas.inlined) called.set(key, names.take(name));

    const brands = new Set<string>();
    for (const brand of options.brand ?? []) {
      const [key] = [...called].find(([one, name]) => name === brand && one.startsWith("answer ")) ?? [];
      const shape = key === undefined ? undefined : schemas.resolve(schemas.open(key));
      if (key === undefined || shape === undefined) problems.push(new Problem(`--brand ${brand}: no schema that is used has this name`));
      else if (shape.kind !== "string" && shape.kind !== "number" && shape.kind !== "literal") problems.push(new Problem(`--brand ${brand}: only text and numbers can have a type of their own, and this is ${shape.kind === "object" ? "an object" : `a ${shape.kind}`}`));
      else brands.add(key);
    }
    for (const one of unknown) if (!schemas.met.has(one)) problems.push(new Problem(`--unknown ${one}: no schema that is used is there`));
    for (const one of skip) if (!skipped.has(one)) problems.push(new Problem(`--skip ${one}: there is no such operation`));
    if (endpoints.length === 0 && problems.length === 0) problems.push(new Problem("There are no operations in `paths`", root));
    if (problems.length + schemas.problems.length > 0) return failed([...problems, ...schemas.problems]);

    const body = new Writer(schemas, called, brands).write(endpoints).join("\n").replaceAll(/ +$/gm, "");
    return { code: `${head(documents, root)}${/\bc\./.test(body) ? `import * as c from "@osofos/safefetch/check";\n` : ""}import { endpoint${body.includes("inputOf<") ? ", inputOf" : ""} } from "@osofos/safefetch/endpoint";\n\n${body}`, problems: [], notes, endpoints: endpoints.length };
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    return failed([error]);
  }
}

function versionOf(root: Node): string {
  const document = isDictionary(root.value) ? root.value : {};
  const version = document["openapi"];
  if (document["swagger"] !== undefined) throw new Problem("This is a Swagger 2.0 document. Convert it to OpenAPI 3 first: https://converter.swagger.io does it");
  if (typeof version !== "string") throw new Problem("This isn't an OpenAPI document: it doesn't start with `openapi: 3.1.0` or the like");
  if (!/^3\.[01]\./.test(version)) throw new Problem(`OpenAPI ${version} isn't supported, only 3.0 and 3.1`);
  return version;
}

function head(documents: Documents, root: Node): string {
  const text = (...path: readonly string[]): string => {
    const { value } = documents.child(root, ...path);
    return typeof value === "string" ? value : "";
  };
  const servers = documents.children(documents.child(root, "servers")).map(([, server]) => serverUrl(documents, server)).filter((url) => url !== "");
  const about = [
    `Requests of ${[text("info", "title"), text("info", "version")].filter((one) => one !== "").join(" ") || "this API"}, for a client from \`createClient()\`.`,
    ...(servers.length === 0 ? [] : [`Its \`baseUrl\`: ${servers.join(", ")}`]),
  ];
  return `// Written by @osofos/safefetch-openapi from ${basename(documents.main).replaceAll(/[\n\r\u2028\u2029]/g, " ")}. Don't edit it: your changes would be lost.\n\n${comment({ text: about.join("\n\n") })}`;
}
