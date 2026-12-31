import type { ESTree, Scope, SourceCode, Variable } from "@oxlint/plugins";

export type Node = ESTree.Node;

/** The variable an identifier stands for, or `null` for a global. */
export function variableOf(source: SourceCode, id: Node & { readonly name: string }): Variable | null {
  for (let scope: Scope | null = source.getScope(id); scope !== null; scope = scope.upper) {
    const found = scope.set.get(id.name);
    if (found !== undefined) return found.defs.length === 0 ? null : found;
  }
  return null;
}

/** Whether this is the global of that name, and not a variable of the file's own. */
export function isGlobal(source: SourceCode, node: Node, ...names: readonly string[]): boolean {
  return node.type === "Identifier" && names.includes(node.name) && variableOf(source, node) === null;
}

/** `b` in `a.b`, `a["b"]` and `{ b: 1 }`; `undefined` when only running the code would tell. */
export function keyOf(key: Node, computed: boolean): string | undefined {
  if (key.type === "Literal") return String(key.value);
  if (computed) return undefined;
  return key.type === "Identifier" ? key.name : key.type === "PrivateIdentifier" ? `#${key.name}` : undefined;
}

/** What is inside `(x)`, `x!`, `x as T` and `x?.y`. */
export function unwrap(node: Node): Node {
  switch (node.type) {
    case "ParenthesizedExpression": case "TSNonNullExpression": case "TSAsExpression": case "TSSatisfiesExpression": case "TSTypeAssertion": case "ChainExpression":
      return unwrap(node.expression);
    default:
      return node;
  }
}

export type AnyFunction = ESTree.ArrowFunctionExpression | ESTree.Function;

export function isFunction(node: Node | null | undefined): node is AnyFunction {
  return node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression" || node?.type === "FunctionDeclaration";
}

/** The function this code runs in. */
export function functionAround(node: Node): AnyFunction | undefined {
  for (let at: Node | null = node.parent; at !== null; at = at.parent) if (isFunction(at)) return at;
  return undefined;
}

/** What a function's `return`s give, not those of functions inside it. */
export function returnsOf(source: SourceCode, fn: AnyFunction): readonly Node[] {
  if (fn.body === null) return [];
  if (fn.body.type !== "BlockStatement") return [fn.body];
  const found: Node[] = [];
  const visit = (node: Node): void => {
    if (node.type === "ReturnStatement") found.push(node.argument ?? node);
    if (isFunction(node)) return;
    for (const key of source.visitorKeys[node.type] ?? []) {
      const child: unknown = Reflect.get(node, key);
      for (const one of Array.isArray(child) ? child as readonly unknown[] : [child]) if (isNode(one)) visit(one);
    }
  };
  visit(fn.body);
  return found;
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}
