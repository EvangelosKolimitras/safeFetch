/** Turns the operations of a document into endpoints. */
import { isDictionary, Problem, type Documents, type Node } from "./document.ts";
import { functionName, typeName, type Names } from "./names.ts";
import type { Schemas } from "./schemas.ts";
import { FAILURE_STATUSES, FORBIDDEN_HEADERS } from "./tables.ts";
import { ANY, NOTHING, STRING, unionOf, type Doc, type Shape } from "./shape.ts";

/** One key of `params`, `search` or `headers`. */
export interface Parameter {
  readonly name: string;
  /** Text around the value, for a part of a path such as `{id}.json`. */
  readonly template?: readonly (string | Shape)[];
  readonly shape: Shape;
  readonly optional: boolean;
  readonly doc?: Doc | undefined;
}

/** What is sent along: of several, one. */
export interface Body {
  readonly as: "json" | "form" | "body";
  /** For `body`, the type that takes it. */
  readonly type?: string;
  readonly shape?: Shape;
}

export interface Endpoint {
  readonly name: string;
  readonly route: string;
  /** Method and path as the document has them. */
  readonly title: string;
  readonly doc: Doc | undefined;
  readonly params: readonly Parameter[];
  readonly search: readonly Parameter[];
  readonly headers: readonly Parameter[];
  readonly key: "required" | "optional" | undefined;
  readonly bodies: readonly Body[];
  readonly bodyOptional: boolean;
  readonly fixed: Readonly<Record<string, string>>;
  readonly styles: Readonly<Record<string, string>>;
  readonly form: string | undefined;
  readonly as: "text" | "blob" | "response" | "none" | undefined;
  readonly schema: Shape | undefined;
  readonly errors: Readonly<Record<string, Shape>>;
}

const METHODS = ["get", "put", "post", "delete", "options", "head", "patch"];
const isJson = (type: string): boolean => /^(?:application|text)\/(?:[^;]+\+)?json\s*(?:;|$)/i.test(type);
const isText = (type: string): boolean => /^text\/|^application\/(?:[^;]+\+)?(?:xml|yaml)\b/i.test(type);
const isStream = (type: string): boolean => /^text\/event-stream|^application\/(?:x-ndjson|jsonl|json-seq)/i.test(type);

export interface Context {
  readonly documents: Documents;
  readonly schemas: Schemas;
  readonly names: Names;
  readonly skip: ReadonlySet<string>;
  /** The skipped ones that were there. */
  readonly skipped: Set<string>;
  readonly problems: Problem[];
  readonly notes: string[];
}

/** Every endpoint, in the document's order. */
export function endpointsOf(context: Context): readonly Endpoint[] {
  const { documents, skip, skipped, problems, notes } = context;
  const root = documents.root();
  const found: { readonly method: string; readonly path: string; readonly item: Node; readonly node: Node; readonly id: string | undefined }[] = [];
  for (const [path, at] of documents.children(documents.child(root, "paths"))) {
    try {
      const item = documents.follow(at);
      for (const method of METHODS) {
        const node = documents.child(item, method);
        if (node.value === undefined) continue;
        if (!isDictionary(node.value)) throw new Problem("This should be an operation", node);
        const title = `${method.toUpperCase()} ${path}`, { operationId } = node.value;
        const id = typeof operationId === "string" && operationId !== "" ? operationId : undefined;
        const by = [title, id].find((one) => one !== undefined && skip.has(one));
        if (by !== undefined) skipped.add(by);
        else found.push({ method: method.toUpperCase(), path, item, node, id });
      }
      if (documents.child(item, "trace").value !== undefined) notes.push(`TRACE ${path} is left out: fetch() can't send it`);
    } catch (error) {
      note(error, problems);
    }
  }
  return found.flatMap(({ method, path, item, node, id }) => {
    const fallback = functionName([method.toLowerCase(), ...path.split("/").map((part) => part.replaceAll(/\{([^}]*)\}/g, " by $1 "))].join(" "));
    // Two operations may not have the same id, and in some documents they do
    const wanted = id === undefined ? fallback : functionName(id);
    const name = context.names.take(context.names.isTaken(wanted) && !context.names.isTaken(fallback) ? fallback : wanted);
    try {
      return [new Reader(context, { method, path, item, node, name }).read()];
    } catch (error) {
      note(error, problems);
      return [];
    }
  });
}

function note(error: unknown, problems: Problem[]): void {
  if (!(error instanceof Problem)) throw error;
  problems.push(error);
}

interface Operation {
  readonly method: string;
  readonly path: string;
  readonly item: Node;
  readonly node: Node;
  readonly name: string;
}

class Reader {
  readonly #context: Context;
  readonly #documents: Documents;
  readonly #schemas: Schemas;
  readonly #at: Operation;
  readonly #title: string;
  readonly #fixed: Record<string, string> = {};
  readonly #styles: Record<string, string> = {};

  constructor(context: Context, at: Operation) {
    this.#context = context;
    this.#documents = context.documents;
    this.#schemas = context.schemas;
    this.#at = at;
    this.#title = `${at.method} ${at.path}`;
  }

  read(): Endpoint {
    const { node, name } = this.#at;
    const parameters = this.#parameters();
    const inPath = parameters.filter((one) => one.in === "path");
    const { route, params } = this.#route(new Map(inPath.map((one) => [one.name, one])));
    const headers = parameters.filter((one) => one.in === "header" && !/^(?:accept|content-type|authorization)$/i.test(one.name));
    const key = headers.find((one) => /^idempotency-key$/i.test(one.name));
    const { bodies, optional, form } = this.#bodies();
    const answer = this.#answer();
    const search = parameters.filter((one) => one.in === "query").flatMap((one) => this.#search(one).map((field) => ({ ...field, from: one.node })));
    const twice = search.find((one, i) => search.findIndex((other) => other.name === one.name) !== i);
    if (twice !== undefined) throw new Problem(`"${twice.name}" is in the URL's search twice: as a parameter, and as a key of an object`, twice.from);
    const operation = isDictionary(node.value) ? node.value : {};
    const text = [operation["summary"], operation["description"]].filter((one): one is string => typeof one === "string" && one.trim() !== "");
    return {
      name, route, title: this.#title, params, bodies, bodyOptional: optional, form, ...answer,
      doc: { text: [...new Set(text)].join("\n\n"), deprecated: operation["deprecated"] === true },
      search,
      headers: headers.filter((one) => one !== key && !this.#isDropped(one.name)).map((one) => ({ ...one, shape: this.#text(one.shape) })),
      key: key && (key.optional ? "optional" : "required"),
      fixed: this.#fixed, styles: this.#styles,
    };
  }

  #note(text: string): void {
    this.#context.notes.push(`${this.#title}: ${text}`);
  }

  // What it takes

  #parameters(): readonly Given[] {
    const all = new Map<string, Given>();
    // The operation's own win over those of its path
    for (const from of [this.#at.item, this.#at.node]) {
      for (const [, one] of this.#documents.children(this.#documents.child(from, "parameters"))) {
        const node = this.#documents.follow(one);
        if (!isDictionary(node.value) || typeof node.value["name"] !== "string" || typeof node.value["in"] !== "string") throw new Problem("This parameter needs a name, and an `in` that says where it goes", one);
        const { name, required } = node.value, where = node.value["in"];
        const [content] = this.#documents.children(this.#documents.child(node, "content"));
        const schema = this.#documents.child(content?.[1] ?? node, "schema");
        all.set(`${where} ${name}`, { name, in: where, optional: required !== true, node: schema, style: node.value["style"], explode: node.value["explode"], isJson: content !== undefined, shape: this.#schemas.of(schema, "input"), doc: this.#schemas.doc(node) });
      }
    }
    const cookies = [...all.values()].filter((one) => one.in === "cookie");
    if (cookies.length > 0) this.#note(`the cookie ${cookies.map((one) => one.name).join(", ")} is left out: browsers send cookies themselves`);
    return [...all.values()];
  }

  /** `/users/{id}` as `/users/:id`, with what each parameter can be. */
  #route(known: ReadonlyMap<string, Given>): { readonly route: string; readonly params: readonly Parameter[] } {
    const { method, node } = this.#at;
    // Some documents tell operations on one path apart by what comes after a #, which is never sent
    const [path = ""] = this.#at.path.split("#");
    if (!path.startsWith("/")) throw new Problem("A path starts with /", node);
    if (path.includes("/:")) throw new Problem("This path can't be told from one with parameters of its own", node);
    if (path.includes("?") && [...known.values()].length > 0 && /\?.*\{/.test(path)) throw new Problem("A parameter after the ? should be one with `in: query`", node);
    const params: Parameter[] = [];
    const route = path.split("/").map((segment) => {
      const parts = segment.split(/\{([^}]*)\}/);
      if (parts.length === 1) return segment;
      const template = parts.map((part, i) => {
        if (i % 2 === 0) return part;
        const one = known.get(part);
        if (one === undefined) this.#note(`nothing describes the parameter "${part}" of its path, so it takes text and numbers`);
        return one === undefined ? ANY : this.#inPath(one);
      }).filter((part) => part !== "");
      const [only] = template;
      const name = segment.replaceAll(/[{}]/g, "");
      const doc = known.get(parts[1] ?? "")?.doc;
      const whole = template.length === 1 && only !== undefined && typeof only !== "string";
      if (params.some((one) => one.name === name)) throw new Problem(`The path has two parameters "${name}"`, node);
      params.push({ name, shape: whole ? only : STRING, ...(!whole && { template }), optional: false, doc });
      return `:${name}`;
    }).join("/");
    return { route: `${method} ${this.#elsewhere()}${route}`, params };
  }

  /** Where it is sent, when that isn't where the rest is. */
  #elsewhere(): string {
    const { item, node } = this.#at;
    const servers = [node, item].map((one) => this.#documents.child(one, "servers", "0")).find((one) => one.value !== undefined);
    if (servers === undefined) return "";
    const url = serverUrl(this.#documents, servers);
    if (url === serverUrl(this.#documents, this.#documents.child(this.#documents.root(), "servers", "0"))) return "";
    if (!URL.canParse(url)) throw new Problem(`This is sent to another server than the rest, "${url}", and that isn't a whole URL`, servers);
    this.#note(`goes to another server: add "${new URL(url).origin}" to your client's origins`);
    return url.replace(/\/+$/, "");
  }

  #inPath({ shape, node, name }: Given): Shape {
    const each = this.#options(shape).filter((one) => !isNull(one)).map((one): Shape => {
      if (one.kind === "any") return ANY;
      if (one.kind === "string" || one.kind === "number") return one;
      if (one.kind === "boolean") return { kind: "literal", values: ["true", "false"] };
      if (one.kind === "literal") return { kind: "literal", values: one.values.filter((value) => value !== null).map((value) => (typeof value === "boolean" ? String(value) : value)) };
      if (one.kind !== "array") throw new Problem("An object in a path isn't supported", node);
      this.#note(`the list "${name}" in its path is given as text, with commas between its values`);
      return STRING;
    });
    // The name says more than what is behind it
    return this.#isSame(each, shape) ? shape : unionOf(each);
  }

  #search({ shape, node, name, isJson: written, optional, doc, style = "form", explode = style === "form" }: Given): readonly Parameter[] {
    const one = { name, shape: withoutNull(shape), optional, doc };
    const options = this.#options(shape).filter((option) => !isNull(option));
    const lists = options.some((option) => option.kind === "array"), objects = options.filter((option) => option.kind === "object");
    if (written) this.#styles[name] = "json";
    else if (style === "deepObject") { if (lists || objects.length > 0) this.#styles[name] = "brackets"; }
    else if (objects.length > 0) {
      const [only] = objects;
      // Its keys are the keys of the search
      const isFlat = only?.fields.every((field) => !this.#options(field.shape).some((option) => option.kind === "object" || (option.kind === "array" && this.#isNested(option.item))));
      if (options.length === 1 && style === "form" && explode === true && only !== undefined && only.fields.length > 0 && only.rest === undefined && isFlat === true) return only.fields.map((field) => ({ ...field, optional: optional || field.optional }));
      throw new Problem(`Nothing says how the object "${name}" is written into the URL: it needs \`style: deepObject\`, or \`content\` for JSON`, node);
    } else if (lists) {
      if (options.some((option) => option.kind === "array" && this.#isNested(option.item))) throw new Problem(`Nothing says how the lists or objects in "${name}" are written into the URL`, node);
      if (explode !== true) this.#styles[name] = style === "spaceDelimited" ? "space" : style === "pipeDelimited" ? "pipe" : "comma";
    }
    return [one];
  }

  /** Whether it holds something itself. */
  #isNested(shape: Shape): boolean {
    return this.#options(shape).some((one) => one.kind === "array" || one.kind === "object");
  }

  #isDropped(name: string): boolean {
    if (!FORBIDDEN_HEADERS.has(name.toLowerCase())) return false;
    this.#note(`the header ${name} is left out: browsers don't let a page set it`);
    return true;
  }

  /** A header's value is always text. */
  #text(shape: Shape): Shape {
    const options = this.#options(shape).filter((one) => !isNull(one));
    const values = options.flatMap((one) => (one.kind === "literal" ? one.values.filter((value) => value !== null).map(String) : []));
    return options.length > 0 && options.every((one) => one.kind === "literal") ? { kind: "literal", values } : STRING;
  }

  #bodies(): { readonly bodies: readonly Body[]; readonly optional: boolean; readonly form: string | undefined } {
    const { method, node: operation } = this.#at;
    const body = this.#documents.follow(this.#documents.child(operation, "requestBody"));
    const none = { bodies: [], optional: true, form: undefined };
    if (body.value === undefined) return none;
    const types = this.#documents.children(this.#documents.child(body, "content"));
    if (types.length === 0) return none;
    const optional = this.#documents.child(body, "required").value !== true;
    const json = types.find(([type]) => /^application\/json\s*(?:;|$)/i.test(type)) ?? types.find(([type]) => isJson(type) || type === "*/*");
    const multipart = types.find(([type]) => /^multipart\/form-data/i.test(type));
    const form = multipart ?? (json === undefined ? types.find(([type]) => /^application\/x-www-form-urlencoded/i.test(type)) : undefined);
    const all: Body[] = [];
    let how: string | undefined;
    if (json !== undefined) {
      const shape = this.#schemas.of(this.#documents.child(json[1], "schema"), "input");
      all.push({ as: "json", shape: this.#name(shape, `${this.#at.name}-body`) });
      if (json[0] !== "*/*" && !/^application\/json\s*(?:;|$)/i.test(json[0])) this.#fixed["Content-Type"] = json[0];
    }
    if (form !== undefined && this.#fixed["Content-Type"] === undefined) {
      const shape = this.#schemas.of(this.#documents.child(form[1], "schema"), "form");
      const fields = this.#schemas.resolve(shape);
      if (fields.kind === "object" && fields.fields.length === 0 && fields.rest === undefined) return all.length === 0 ? none : { bodies: all, optional, form: undefined };
      const type = multipart === undefined ? "URLSearchParams" : "FormData";
      if (fields.kind === "object") {
        all.push({ as: "form", shape: this.#name(shape, `${this.#at.name}-form`) });
        how = multipart === undefined ? this.#nested(form[1], fields.fields.some(({ shape: one }) => this.#options(one).some((option) => option.kind === "object" || option.kind === "array"))) : "multipart";
      } else {
        all.push({ as: "body", type });
        this.#note(`its form has no fields that are known: give it as ${type}`);
      }
    }
    if (all.length === 0) {
      const [type = ""] = types[0] ?? [];
      all.push({ as: "body", type: isText(type) ? "string" : "BodyInit" });
      if (types.length === 1 && !type.includes("*")) this.#fixed["Content-Type"] = type;
    }
    if (method === "GET" || method === "HEAD") {
      this.#note(`its body is left out: fetch() can't send one with ${method}`);
      delete this.#fixed["Content-Type"];
      return none;
    }
    return { bodies: all, optional, form: how };
  }

  /** How lists and objects are written into a URL-encoded form. */
  #nested(media: Node, hasNested: boolean): string {
    const deep = this.#documents.children(this.#documents.child(media, "encoding")).some(([, one]) => this.#documents.child(one, "style").value === "deepObject");
    return hasNested && deep ? "brackets" : "urlencoded";
  }

  // What it answers

  #answer(): Pick<Endpoint, "as" | "schema" | "errors"> {
    const { method, node } = this.#at;
    if (method === "HEAD") return { as: undefined, schema: undefined, errors: {} };
    const responses = new Map(this.#documents.children(this.#documents.child(node, "responses")).map(([code, one]) => [code.toUpperCase(), this.#documents.follow(one)]));
    const fallback = responses.get("DEFAULT");
    const good = [...responses].filter(([code]) => /^2(?:\d\d|XX)$/.test(code)).map(([, one]) => one);
    const errors: Record<string, Shape> = {};
    const add = (keys: readonly string[], response: Node, name: string): void => {
      const json = this.#json(response);
      if (json === undefined || keys.length === 0) return;
      const shape = this.#schemas.of(this.#documents.child(json[1], "schema"), "answer");
      if (this.#schemas.resolve(shape).kind === "any") return;
      const named = this.#name(shape, `${this.#at.name}-${name}`);
      for (const key of keys) errors[key] = named;
    };
    for (const [code, response] of responses) {
      if (/^[45]\d\d$/.test(code)) {
        if (FAILURE_STATUSES.has(Number(code))) add([code], response, `error-${code}`);
        else this.#note(`nobody is known to use the status ${code}, so its answer is left out`);
      } else if (/^[45]XX$/.test(code)) add([code.toLowerCase()], response, `error-${code}`);
    }
    if (fallback !== undefined) add(["4xx", "5xx"].filter((key) => !responses.has(key.toUpperCase())), fallback, "error");
    return { ...this.#success(good.length > 0 || fallback === undefined ? good : [fallback]), errors };
  }

  #success(responses: readonly Node[]): Pick<Endpoint, "as" | "schema"> {
    const unread = (why: string): Pick<Endpoint, "as" | "schema"> => {
      this.#note(`${why}, so you get the Response itself`);
      return { as: "response", schema: undefined };
    };
    if (responses.length === 0) return unread("the document doesn't say what a success looks like");
    const kinds = responses.map((response) => {
      const types = this.#documents.children(this.#documents.child(response, "content"));
      const json = this.#json(response);
      if (json !== undefined) {
        if (json[0] !== "*/*" && !/^application\/json\s*(?:;|$)/i.test(json[0])) this.#fixed["Accept"] = json[0].split(";")[0] ?? "";
        return { as: "json" as const, shape: this.#schemas.of(this.#documents.child(json[1], "schema"), "answer") };
      }
      if (types.length === 0) return { as: "none" as const };
      if (types.every(([type]) => isStream(type))) return { as: "stream" as const };
      const text = types.filter(([type]) => isText(type) && !isStream(type));
      const wanted = text.length > 0 ? text : types;
      if (types.length > 1) this.#fixed["Accept"] = wanted.map(([type]) => type).join(", ");
      return { as: text.length > 0 ? "text" as const : "blob" as const };
    });
    const read = new Set(kinds.map((kind) => kind.as));
    if (read.has("stream")) return unread("its answer comes as a stream; client.sse() and client.ndjson() read those");
    const [only] = read;
    if (read.size === 1 && only !== undefined && only !== "json" && only !== "stream") return { as: only, schema: undefined };
    if ([...read].some((kind) => kind !== "json" && kind !== "none")) return unread("its answers have to be read in different ways");
    const shape = unionOf(kinds.flatMap((kind) => ("shape" in kind ? [kind.shape] : [])));
    if (this.#schemas.resolve(shape).kind === "any") return { as: undefined, schema: undefined };
    return { as: undefined, schema: this.#name(read.has("none") ? unionOf([shape, NOTHING]) : shape, `${this.#at.name}-response`) };
  }

  #json(response: Node): readonly [string, Node] | undefined {
    const types = this.#documents.children(this.#documents.child(response, "content"));
    return types.find(([type]) => /^application\/json\s*(?:;|$)/i.test(type)) ?? types.find(([type]) => isJson(type))
      ?? types.find(([type, media]) => type === "*/*" && this.#schemas.resolve(this.#schemas.of(this.#documents.child(media, "schema"), "answer")).kind !== "string");
  }

  /** Whatever isn't simply a name or a word gets a name of its own, to use in other types. */
  #name(shape: Shape, name: string): Shape {
    return this.#context.schemas.inline(shape, typeName(name));
  }

  // Shapes

  #options(shape: Shape): readonly Shape[] {
    const one = this.#schemas.resolve(shape);
    return one.kind === "union" ? one.options.flatMap((option) => this.#options(option)) : [one];
  }

  #isSame(each: readonly Shape[], shape: Shape): boolean {
    return JSON.stringify(each) === JSON.stringify(this.#options(shape));
  }
}

interface Given extends Parameter {
  readonly in: string;
  /** Its schema. */
  readonly node: Node;
  readonly style: unknown;
  readonly explode: unknown;
  readonly isJson: boolean;
}

const isNull = (shape: Shape): boolean => shape.kind === "literal" && shape.values.every((value) => value === null);
function withoutNull(shape: Shape): Shape {
  if (shape.kind === "union") return unionOf(shape.options.map(withoutNull));
  return shape.kind === "literal" ? unionOf([{ kind: "literal", values: shape.values.filter((value) => value !== null) }]) : shape;
}

/** A server's URL, with what its variables are when nobody says. */
export function serverUrl(documents: Documents, server: Node): string {
  const { value } = documents.child(server, "url");
  return typeof value !== "string" ? "" : value.replaceAll(/\{([^}]*)\}/g, (_, name: string) => {
    const { value: usual } = documents.child(server, "variables", name, "default");
    return typeof usual === "string" || typeof usual === "number" ? String(usual) : "";
  });
}
