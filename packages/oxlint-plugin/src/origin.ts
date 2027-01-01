import { resolve } from "node:path";
import type { Context, Definition, ESTree } from "@oxlint/plugins";
import { exportOf, packageExport } from "./module.ts";
import { METHODS, SHORTCUTS, isPackage, STREAMS, type Origin } from "./names.ts";
import { isFunction, keyOf, returnsOf, unwrap, variableOf, type AnyFunction, type Node } from "./syntax.ts";

/** How far a value is followed back to where it came from. */
const DEPTH = 12;

/** Finds out what the names in one file stand for. */
export class Origins {
  readonly #context: Context;
  readonly #clients: readonly string[];
  /** What other files export, asked once for each file that is linted. */
  readonly #exports = new Map<string, Origin | null>();
  /** Where names come from, worked out once: most are used many times. */
  readonly #definitions = new WeakMap<Definition, Origin | null>();

  /** @param clients - modules whose exports are clients, or functions that give one */
  constructor(context: Context, clients: readonly string[]) {
    this.#context = context;
    this.#clients = clients;
  }

  /** Whether the file imports anything a request could come from. */
  hasAny(): boolean {
    return this.#context.sourceCode.ast.body.some((statement) => statement.type === "ImportDeclaration" && (
      isPackage(statement.source.value) || this.#isListed(statement.source.value)
      || statement.specifiers.some((one) => one.type === "ImportNamespaceSpecifier" || this.#export(statement.source.value, importedName(one)) !== null)
    ));
  }

  /** What this expression is, if it is anything of safeFetch's. */
  of(expression: Node, depth: number = DEPTH): Origin | null {
    if (depth === 0) return null;
    const node = unwrap(expression);
    switch (node.type) {
      case "Identifier": {
        const def = variableOf(this.#context.sourceCode, node)?.defs[0];
        if (def === undefined) return null;
        const known = this.#definitions.get(def);
        if (known !== undefined) return known;
        // A name that leads back to itself is nothing until something else says so
        this.#definitions.set(def, null);
        const origin = this.#definition(def, depth - 1);
        this.#definitions.set(def, origin);
        return origin;
      }
      case "MemberExpression": {
        const name = keyOf(node.property, node.computed);
        return name === undefined ? null : this.#member(node.object, name, depth - 1);
      }
      case "CallExpression": {
        const callee = this.of(node.callee, depth - 1);
        // A client can't be called: this is a function from one of `clients`, such as `useApi()`
        return callee === "createClient" || callee === "client" ? "client" : callee === "endpoint" ? "request" : null;
      }
      case "ArrowFunctionExpression": case "FunctionExpression": return this.#function(node, depth - 1);
      case "LogicalExpression": return this.of(node.left, depth - 1) ?? this.of(node.right, depth - 1);
      default: return null;
    }
  }

  #definition(def: Definition, depth: number): Origin | null {
    const { node, name } = def;
    if (def.type === "ImportBinding") return this.#import(def);
    if (def.type === "FunctionName") return isFunction(node) ? this.#function(node, depth) : null;
    if (def.type === "Parameter") return "typeAnnotation" in name ? this.#type(name.typeAnnotation, depth) : null;
    if (def.type !== "Variable" || node.type !== "VariableDeclarator") return null;
    if (node.id.type === "Identifier") return this.#type(node.id.typeAnnotation, depth) ?? (node.init === null ? null : this.of(node.init, depth));
    if (node.id.type !== "ObjectPattern" || node.init === null) return null;
    // const { get, post } = api
    for (const property of node.id.properties) {
      if (property.type !== "Property" || unwrapDefault(property.value) !== name) continue;
      const key = keyOf(property.key, property.computed);
      return key === undefined ? null : this.#member(node.init, key, depth);
    }
    return null;
  }

  #import({ node, parent }: Definition): Origin | null {
    if (parent?.type !== "ImportDeclaration") return null;
    const from = parent.source.value;
    const name = importedName(node);
    if (isPackage(from)) return name === "*" ? "package" : packageExport(name);
    if (this.#isListed(from)) return "client";
    return this.#export(from, name);
  }

  #export(from: string, name: string): Origin | null {
    const key = `${name} ${from}`;
    const known = this.#exports.get(key);
    if (known !== undefined) return known;
    const origin = exportOf(this.#context.filename, from, name);
    this.#exports.set(key, origin);
    return origin;
  }

  /** Whether `clients` names this module: as it is imported, or by its path from the project's folder. */
  #isListed(from: string): boolean {
    if (this.#clients.includes(from)) return true;
    if (!from.startsWith(".")) return false;
    const path = bare(resolve(this.#context.filename, "..", from));
    return this.#clients.some((client) => path.endsWith(`/${bare(client.replace(/^(?:\.\/)+/, ""))}`));
  }

  #member(object: Node, name: string, depth: number): Origin | null {
    const on = unwrap(object);
    if (on.type === "ThisExpression") return this.#field(on, name, depth);
    const origin = this.of(on, depth);
    if (origin === "client") return METHODS.has(name) ? STREAMS.has(name) ? "stream" : "request" : "client";
    if (origin === "request" && SHORTCUTS.has(name)) return "request";
    if (origin === "package") return packageExport(name);
    if (origin !== null || on.type !== "Identifier") return null;
    const def = variableOf(this.#context.sourceCode, on)?.defs[0];
    if (def?.type === "ImportBinding" && def.node.type === "ImportNamespaceSpecifier" && def.parent?.type === "ImportDeclaration") {
      return this.#export(def.parent.source.value, name);
    }
    // const api = { users: createClient(...) }
    if (def?.node.type !== "VariableDeclarator" || def.node.init === null) return null;
    const made = unwrap(def.node.init);
    if (made.type !== "ObjectExpression") return null;
    const property = made.properties.find((one) => one.type === "Property" && keyOf(one.key, one.computed) === name);
    return property?.type === "Property" ? this.of(property.value, depth) : null;
  }

  /** `this.api`, from the class's field, its constructor's parameter, or its method. */
  #field(self: Node, name: string, depth: number): Origin | null {
    let at: Node | null = self;
    while (at !== null && at.type !== "ClassBody") at = at.parent;
    for (const element of at?.body ?? []) {
      if (element.type === "PropertyDefinition" && keyOf(element.key, element.computed) === name) {
        return this.#type(element.typeAnnotation, depth) ?? (element.value === null ? null : this.of(element.value, depth));
      }
      if (element.type !== "MethodDefinition") continue;
      if (element.kind === "method" && keyOf(element.key, element.computed) === name) return this.#function(element.value, depth);
      if (element.kind !== "constructor") continue;
      for (const parameter of element.value.params) {
        if (parameter.type !== "TSParameterProperty") continue;
        const id = unwrapDefault(parameter.parameter);
        if (id.type === "Identifier" && id.name === name) return this.#type(id.typeAnnotation, depth);
      }
    }
    return null;
  }

  /** `api: Client` and `api: typeof shared`. */
  #type(annotation: ESTree.TSTypeAnnotation | null | undefined, depth: number): Origin | null {
    const type = annotation?.typeAnnotation;
    if (type?.type === "TSTypeQuery") return type.exprName.type === "Identifier" ? this.of(type.exprName, depth) : null;
    if (type?.type !== "TSTypeReference" || type.typeName.type !== "Identifier") return null;
    const def = variableOf(this.#context.sourceCode, type.typeName)?.defs[0];
    return def?.parent?.type === "ImportDeclaration" && isPackage(def.parent.source.value) && def.node.type === "ImportSpecifier"
      && def.node.imported.type === "Identifier" && def.node.imported.name === "Client" ? "client" : null;
  }

  /** A function that gives nothing but a request's result sends a request itself, and one that gives a stream opens it. */
  #function(fn: AnyFunction, depth: number): Origin | null {
    if (fn.generator) return null;
    const returned = returnsOf(this.#context.sourceCode, fn);
    if (returned.length === 0) return null;
    if (returned.every((one) => this.#isResult(one, depth))) return "request";
    return !fn.async && returned.every((one) => this.#isStream(unwrap(one), depth)) ? "stream" : null;
  }

  #isStream(value: Node, depth: number): boolean {
    return value.type === "CallExpression" && this.of(value.callee, depth) === "stream";
  }

  #isResult(node: Node, depth: number): boolean {
    if (depth === 0) return false;
    const value = unwrap(node);
    switch (value.type) {
      case "AwaitExpression": return this.#isResult(value.argument, depth - 1);
      case "ConditionalExpression": return this.#isResult(value.consequent, depth - 1) && this.#isResult(value.alternate, depth - 1);
      case "CallExpression": return this.of(value.callee, depth) === "request";
      case "Identifier": {
        const def = variableOf(this.#context.sourceCode, value)?.defs[0];
        return def?.node.type === "VariableDeclarator" && def.node.id.type === "Identifier" && def.node.init !== null && this.#isResult(def.node.init, depth - 1);
      }
      default: return false;
    }
  }
}

/** What the other file calls it. */
function importedName(node: Node): string {
  if (node.type === "ImportSpecifier") return node.imported.type === "Literal" ? node.imported.value : node.imported.name;
  return node.type === "ImportDefaultSpecifier" ? "default" : "*";
}

function unwrapDefault(node: Node): Node {
  return node.type === "AssignmentPattern" ? node.left : node;
}

/** A module's path without what an import may leave out. */
function bare(path: string): string {
  return path.replaceAll("\\", "/").replace(/\.[cm]?[jt]sx?$/, "").replace(/\/index$/, "");
}
