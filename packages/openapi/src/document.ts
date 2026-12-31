/** Reads an OpenAPI document and the files it refers to, and knows where in them everything is. */
import { readFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { isMap, isScalar, isSeq, LineCounter, parse, parseDocument, YAMLParseError } from "yaml";

/** A value in a document, and where it is. */
export interface Node {
  readonly value: unknown;
  readonly file: string;
  readonly path: readonly string[];
}

export type Dictionary = Readonly<Record<string, unknown>>;
export const isDictionary = (value: unknown): value is Dictionary => typeof value === "object" && value !== null && !Array.isArray(value);

/** What keeps the document from being written as code. */
export class Problem extends Error {
  readonly at: Node | undefined;
  constructor(message: string, at?: Node) {
    super(message);
    this.at = at;
  }
}

/** Finding a line takes reading the file again, which is slow for one this big. */
const BIG = 3_000_000;

export class Documents {
  readonly main: string;
  readonly #files = new Map<string, { readonly text: string; readonly value: unknown }>();
  readonly #lines = new Map<string, ((path: readonly string[]) => number | undefined) | undefined>();

  constructor(file: string) {
    this.main = resolve(file);
  }

  /** The whole document. */
  root(file: string = this.main, from?: Node): Node {
    let known = this.#files.get(file);
    if (known === undefined) {
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        throw new Problem(`There is no file ${this.#shown(file)}`, from);
      }
      try {
        known = { text, value: file.endsWith(".json") ? JSON.parse(text) as unknown : parse(text, { merge: true, maxAliasCount: 10_000 }) as unknown };
      } catch (error) {
        const line = error instanceof YAMLParseError ? error.linePos?.[0].line : undefined;
        throw new Problem(`${this.#shown(file)}${line === undefined ? "" : `:${line}`} can't be read: ${error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error)}`);
      }
      this.#files.set(file, known);
    }
    return { value: known.value, file, path: [] };
  }

  /** What is at a key. */
  child(node: Node, ...keys: readonly string[]): Node {
    let { value } = node;
    for (const key of keys) value = typeof value === "object" && value !== null && Object.hasOwn(value, key) ? Reflect.get(value, key) as unknown : undefined;
    return { value, file: node.file, path: [...node.path, ...keys] };
  }

  /** What is in a list or a dictionary, but for the extensions of a dictionary. */
  children(node: Node): readonly (readonly [string, Node])[] {
    if (typeof node.value !== "object" || node.value === null) return [];
    return Object.keys(node.value).filter((key) => Array.isArray(node.value) || !key.startsWith("x-")).map((key) => [key, this.child(node, key)]);
  }

  /** Where a `$ref` leads. */
  target(ref: string, from: Node): Node {
    const [path = "", pointer = ""] = ref.split("#");
    if (/^[a-z][a-z\d+.-]+:/i.test(path)) throw new Problem(`"${ref}" is on another machine: download it, and refer to the file`, from);
    if (pointer !== "" && !pointer.startsWith("/")) throw new Problem(`"${ref}" refers to an anchor, which isn't supported: write its path, such as #/components/schemas/User`, from);
    const file = path === "" ? from.file : resolve(dirname(from.file), decode(path));
    const keys = pointer.split("/").slice(1).map((key) => decode(key).replaceAll("~1", "/").replaceAll("~0", "~"));
    const found = this.child(this.root(file, from), ...keys);
    if (found.value === undefined) throw new Problem(`"${ref}" leads nowhere`, from);
    return found;
  }

  /** The node itself, or what it refers to. */
  follow(node: Node): Node {
    const seen = new Set<string>();
    let at = node;
    while (isDictionary(at.value) && typeof at.value["$ref"] === "string") {
      if (seen.has(this.pointer(at))) throw new Problem("This only refers to itself", node);
      seen.add(this.pointer(at));
      at = this.target(at.value["$ref"], at);
    }
    return at;
  }

  /** `#/components/schemas/User`, with its file unless it is the main one. */
  pointer({ file, path }: Node): string {
    return `${file === this.main ? "" : relative(dirname(this.main), file)}#${path.map((key) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("")}`;
  }

  /** `api.yaml:12`, as editors open it. */
  place(node: Node): string {
    if (!this.#lines.has(node.file)) this.#lines.set(node.file, this.#counted(node.file));
    const line = this.#lines.get(node.file)?.(node.path);
    return `${this.#shown(node.file)}${line === undefined ? "" : `:${line}`}`;
  }

  #counted(file: string): ((path: readonly string[]) => number | undefined) | undefined {
    const text = this.#files.get(file)?.text ?? "";
    if (text.length > BIG || !text.includes("\n")) return undefined;
    const lines = new LineCounter();
    const document = parseDocument(text, { lineCounter: lines, merge: true });
    return (path) => {
      let at: unknown = document.contents, offset = 0;
      for (const key of path) {
        if (isMap(at)) {
          const pair = at.items.find((one) => isScalar(one.key) && String(one.key.value) === key);
          if (pair === undefined) break;
          offset = (isScalar(pair.key) ? pair.key.range?.[0] : undefined) ?? offset;
          at = pair.value;
        } else if (isSeq(at)) {
          at = at.items[Number(key)];
          offset = (isMap(at) || isSeq(at) || isScalar(at) ? at.range?.[0] : undefined) ?? offset;
        } else break;
      }
      return lines.linePos(offset).line;
    };
  }

  #shown(file: string): string {
    return file === this.main ? basename(file) : relative(dirname(this.main), file);
  }
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
