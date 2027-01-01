/** `docs/api.md`: every export, with what its JSDoc says. */
import { API, SymbolFlags, type Project, type Symbol as TsSymbol } from "typescript/async";
import { SyntaxKind, type Node, type SourceFile } from "typescript/ast";
import { isClassDeclaration, isInterfaceDeclaration, isMethodDeclaration, isMethodSignatureDeclaration, isPropertySignatureDeclaration, isTypeAliasDeclaration } from "typescript/ast/is";

const root = new URL("../..", import.meta.url).pathname;
const ENTRIES = ["index", "check", "endpoint", "upload", "testing"] as const;

interface Member { readonly name: string; readonly type: string; readonly doc: string; readonly examples: readonly string[] }
interface Export {
  readonly name: string;
  readonly heading: string;
  readonly isValue: boolean;
  readonly doc: string;
  readonly examples: readonly string[];
  readonly params: readonly string[];
  readonly code: string | undefined;
  readonly from: readonly string[];
  readonly members: readonly Member[];
  readonly file: string;
}
interface Entry { readonly name: string; readonly doc: string; readonly exports: readonly Export[]; readonly again: readonly string[] }

/** The page, and what is missing in the JSDoc it is made of. */
export async function apiPage(): Promise<{ readonly text: string; readonly missing: readonly string[] }> {
  await using api = new API({ cwd: root });
  const snapshot = await api.createSnapshot({ openProjects: [`${root}packages/core/tsconfig.json`] });
  const [project] = snapshot.getProjects();
  if (project === undefined) throw new Error("There is no project");
  const seen = new Map<string, string>(), missing: string[] = [];
  const entries: Entry[] = [];
  for (const entry of ENTRIES) {
    const file = await project.program.getSourceFile(`${root}packages/core/src/${entry}.ts`);
    const module = file && await project.checker.getSymbolAtLocation(file);
    if (file === undefined || module === undefined) throw new Error(`There is no ${entry}.ts`);
    const name = entry === "index" ? "@osofos/safefetch" : `@osofos/safefetch/${entry}`;
    const exports: Export[] = [], again: string[] = [];
    for (const symbol of await project.checker.getExportsOfModule(module)) {
      const found = await describe(project, symbol);
      const key = `${found.file} ${found.name}`;
      if (seen.has(key)) again.push(found.name);
      else exports.push(found);
      seen.set(key, name);
      if (found.doc === "") missing.push(`${name}: ${found.name} has no description`);
      if (found.isValue && found.examples.length === 0) missing.push(`${name}: ${found.name} has no @example`);
      for (const member of found.members) if (member.doc === "" && !/^(kind|ok|method|url|message|path|status|class|name|loaded|contentType|headers|scheme|realm|params|search|body|data|id|entry)$/.test(member.name)) missing.push(`${name}: ${found.name}.${member.name} has no description`);
    }
    entries.push({ name, doc: moduleDoc(file), exports, again });
  }
  return { text: write(entries), missing };
}

const isAlias = (symbol: TsSymbol): boolean => (symbol.flags & SymbolFlags.Alias) !== 0;
const oneLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

async function describe(project: Project, exported: TsSymbol): Promise<Export> {
  const { checker } = project;
  const symbol = isAlias(exported) ? await checker.getAliasedSymbol(exported) : exported;
  const nodes = (await Promise.all(symbol.declarations.map((one) => one.resolve(project)))).filter((one) => one !== undefined);
  const [node] = nodes;
  if (node === undefined) throw new Error(`${exported.name} is declared nowhere`);
  const tags = await checker.getJsDocTagsOfSymbol(symbol);
  const { fileName } = node.getSourceFile();
  // `Secret` is a class, and only its type is exported: `secret()` makes them
  const isType = isInterfaceDeclaration(node) || isTypeAliasDeclaration(node) || isClassDeclaration(node);
  const isCallable = node.kind === SyntaxKind.FunctionDeclaration;
  return {
    name: exported.name,
    heading: `\`${exported.name}${isCallable ? "()" : ""}\``,
    isValue: !isType,
    doc: docOf(node.kind === SyntaxKind.VariableDeclaration ? node.parent.parent : node),
    examples: tags.filter((tag) => tag.name === "example").map(textOf),
    params: tags.filter((tag) => tag.name === "param").map(textOf),
    code: isTypeAliasDeclaration(node) ? aliasOf(node.getText()) : undefined,
    from: isInterfaceDeclaration(node) ? (node.heritageClauses ?? []).flatMap((clause) => clause.types.map((type) => oneLine(type.getText()))) : [],
    members: isInterfaceDeclaration(node) || isClassDeclaration(node) ? await membersOf(project, node.members) : isTypeAliasDeclaration(node) ? listed(node.type.getFullText()) : [],
    file: fileName.slice(fileName.lastIndexOf("/src/") + 5),
  };
}

const textOf = (tag: { readonly text?: unknown }): string => (typeof tag.text === "string" ? tag.text : Array.isArray(tag.text) ? tag.text.map((part: { readonly text: string }) => part.text).join("") : "").trim();

async function membersOf(project: Project, nodes: readonly Node[]): Promise<readonly Member[]> {
  const members = new Map<string, Member>();
  for (const node of nodes) {
    const isProperty = isPropertySignatureDeclaration(node), isMethod = isMethodSignatureDeclaration(node) || isMethodDeclaration(node);
    if (!isProperty && !isMethod) continue;
    const name = node.name.getText();
    if (/^(#|\[|to(String|JSON)$)/.test(name)) continue;
    const symbol = await project.checker.getSymbolAtLocation(node.name);
    if (symbol === undefined) continue;
    const tags = await project.checker.getJsDocTagsOfSymbol(symbol);
    if (tags.some((tag) => tag.name === "internal")) continue;
    // Overloads have one name, and what is said about them belongs together
    if (members.has(name)) continue;
    members.set(name, {
      name: `${name}${isMethod ? "()" : ""}`,
      type: isProperty && node.type !== undefined ? oneLine(node.type.getText()) : "",
      doc: docOf(node),
      examples: tags.filter((tag) => tag.name === "example").map(textOf),
    });
  }
  return [...members.values()];
}

/** The values of a union that says what each means. */
const listed = (text: string): readonly Member[] => [...text.matchAll(/\/\*\*\s*(.*?)\s*\*\/\s*\|\s*"([^"]+)"/gs)].map(([, doc = "", name = ""]) => ({ name: `"${name}"`, type: "", doc: oneLine(doc), examples: [] }));

/** A type as it is written, if it says something to a person: long ones are lists of names, or work something out. */
function aliasOf(text: string): string | undefined {
  const code = text.replace(/^export /, "");
  return code.length > 200 || /\binfer\b|\bextends\b.*\?|\/\*\*/s.test(code) ? undefined : code;
}

const moduleDoc = (file: SourceFile): string => prosaic(/^\/\*\*(.*?)\*\//s.exec(file.text)?.[1] ?? "");

/** What is said above it. Read from the text: TypeScript's own answer has no `{@link}` left. */
const docOf = (node: Node): string => prosaic([...node.getSourceFile().text.slice(node.pos, node.getStart()).matchAll(/\/\*\*(.*?)\*\//gs)].at(-1)?.[1] ?? "");

function prosaic(comment: string): string {
  const lines = comment.split("\n").map((line) => line.replace(/^\s*\*? ?/, ""));
  const end = lines.findIndex((line) => line.startsWith("@"));
  return lines.slice(0, end === -1 ? undefined : end).join("\n").trim();
}

function write(entries: readonly Entry[]): string {
  const slugs = new Map<string, string>(), used = new Map<string, number>();
  const heading = (text: string): string => {
    const base = text.toLowerCase().replaceAll(/[^\p{L}\p{N}\-_ ]/gu, "").replaceAll(" ", "-");
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
  // In the order of the page, as GitHub counts headings that are alike
  heading("API reference");
  const anchors = entries.map((entry) => {
    const own = heading(entry.name);
    for (const one of ordered(entry)) slugs.set(one.name, heading(one.heading));
    return own;
  });
  const link = (name: string): string => (slugs.has(name) ? `[\`${name}\`](#${slugs.get(name)})` : `\`${name}\``);
  const prose = (text: string): string => text.replaceAll(/\{@link ([\w.]+)\}/g, (_, name: string) => {
    const [owner = name] = name.split(".");
    return name === owner ? link(name) : slugs.has(owner) ? `[\`${name}\`](#${slugs.get(owner)})` : `\`${name}\``;
  });
  const cell = (text: string): string => oneLine(prose(text)).replaceAll("|", "\\|");

  const lines = [
    "# API reference", "",
    "<!-- Written by `bun run docs` from the JSDoc in packages/core/src. Don't edit it: your changes would be lost. -->", "",
    "Every export, by where it is imported from. To learn how to use them, start with the [README](../README.md).", "",
    "| Import | What for |", "|---|---|",
    ...entries.map((entry, i) => `| [\`${entry.name}\`](#${anchors[i]}) | ${entry.exports.filter((one) => one.isValue).map((one) => link(one.name)).join(" ")} |`), "",
  ];
  for (const entry of entries) {
    lines.push(`## ${entry.name}`, "", prose(entry.doc), "");
    for (const one of ordered(entry)) {
      lines.push(`### ${one.heading}`, "", prose(one.doc), "");
      if (one.params.length > 0) lines.push(...one.params.map((param) => `- ${prose(param).replace(/^(\w+)\s*-?\s*/, "`$1`: ")}`), "");
      if (one.code !== undefined) lines.push("```ts nocheck", one.code, "```", "");
      for (const example of one.examples) lines.push(example, "");
      if (one.from.length > 0) lines.push(`${one.members.length > 0 ? "Has all of" : "All of"} ${one.from.map((from) => baseOf(from, link)).join(" and ")}${one.members.length > 0 ? ", and:" : "."}`, "");
      if (one.members.length > 0) {
        const typed = one.members.some((member) => member.type !== "");
        lines.push(typed ? "| Name | Type | |" : "| | |", typed ? "|---|---|---|" : "|---|---|");
        for (const member of one.members) lines.push(`| \`${member.name}\` | ${typed ? `${typeCell(member.type)} | ` : ""}${cell(member.doc)} |`);
        lines.push("");
        for (const member of one.members) for (const example of member.examples) lines.push(example, "");
      }
    }
    if (entry.again.length > 0) lines.push(`Also exports ${entry.again.map(link).join(", ")}.`, "");
  }
  return `${lines.join("\n").replaceAll(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

/** `Omit<SendOptions, "method" | "json">` in words. */
function baseOf(text: string, link: (name: string) => string): string {
  const [, how, name = text, keys = ""] = /^(Omit|Pick)<(\w+), (.*)>$/.exec(text) ?? [];
  const list = [...keys.matchAll(/"(\w+)"/g)].map(([, key]) => `\`${key}\``).join(", ");
  if (how === undefined) return link(text.replace(/<.*$/, ""));
  return how === "Pick" ? `${list} of ${link(name)}` : `${link(name)}${list === "" ? "" : ` without ${list}`}`;
}

const typeCell = (type: string): string => (type === "" || type.length > 70 ? "" : `\`${type.replaceAll("|", "\\|")}\``);
const ordered = (entry: Entry): readonly Export[] => [...entry.exports.filter((one) => one.isValue), ...entry.exports.filter((one) => !one.isValue)];
