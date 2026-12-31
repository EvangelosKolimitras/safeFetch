import type { SourceCode, Variable } from "@oxlint/plugins";
import { functionAround, isFunction, isGlobal, keyOf, variableOf, type AnyFunction, type Node } from "./syntax.ts";

/** What is being followed: one result, or several, of which the one at `index` matters if it is there. */
type Shape = { readonly many: false } | { readonly many: true; readonly index?: number };
const ONE: Shape = { many: false };
const MANY: Shape = { many: true };

/** Where a result ends without anybody asking why it failed. */
export interface Loss {
  readonly node: Node;
  /** `dropped`: nothing looks at it. `unasked`: only whether it worked, or what it gave. */
  readonly how: "dropped" | "unasked";
  /** The variable it was in. */
  readonly name?: string;
}

/** What a failure doesn't need: reading only these forgets it. */
const NOT_THE_FAILURE: ReadonlySet<string> = new Set(["ok", "data", "status", "code", "headers"]);
/** Functions that ignore what the function they are given returns. */
const IGNORE_RETURN: ReadonlySet<string> = new Set([
  "setTimeout", "setInterval", "setImmediate", "queueMicrotask", "requestAnimationFrame", "requestIdleCallback", "addEventListener", "useEffect", "useLayoutEffect", "forEach", "finally",
]);
/** Array functions that give some of the same results. */
const KEEP: ReadonlySet<string> = new Set(["filter", "slice", "concat", "flat", "sort", "toSorted", "reverse", "toReversed"]);
const PICK: ReadonlySet<string> = new Set(["find", "findLast", "at", "pop", "shift"]);
const VISIT: ReadonlySet<string> = new Set(["map", "flatMap", "forEach", "some", "every", "filter", "find", "findLast", "findIndex", "findLastIndex"]);
/** Files whose template may use what the script declares, where no rule can see it. */
const HAS_TEMPLATE = /\.(?:vue|svelte|astro)$/;

/**
 * Follows a request's result to where it ends up. It is handled when its
 * `error` is read, its `match()` is called, or it goes where this can't
 * follow: returned, stored, or given to another function.
 */
export class Flow {
  readonly #source: SourceCode;
  readonly #filename: string;
  readonly #visiting = new Set<Variable>();

  constructor(source: SourceCode, filename: string) {
    this.#source = source;
    this.#filename = filename;
  }

  /** Where the result of this request, or of each one in a stream, is lost. */
  lossOf(request: Node, stream: boolean): Loss | undefined {
    return this.#value(request, stream ? MANY : ONE);
  }

  #value(node: Node, shape: Shape): Loss | undefined {
    const at = node.parent;
    if (at === null) return undefined;
    const dropped: Loss = { node, how: "dropped" };
    switch (at.type) {
      case "AwaitExpression": case "ParenthesizedExpression": case "TSNonNullExpression": case "TSAsExpression": case "TSSatisfiesExpression": case "TSTypeAssertion":
      case "ChainExpression":
        return this.#value(at, shape);
      case "ExpressionStatement": case "UnaryExpression": case "BinaryExpression":
      case "IfStatement": case "WhileStatement": case "DoWhileStatement": case "ForStatement":
        return dropped;
      case "ConditionalExpression": return at.test === node ? dropped : this.#value(at, shape);
      case "LogicalExpression": return at.left === node && at.operator === "&&" ? dropped : this.#value(at, shape);
      case "SequenceExpression": return at.expressions.at(-1) === node ? this.#value(at, shape) : dropped;
      case "MemberExpression": return at.object === node ? this.#member(at, shape) : undefined;
      case "CallExpression": return at.callee === node ? undefined : this.#argument(at, node, shape);
      case "VariableDeclarator": return this.#binding(at.id, shape);
      case "AssignmentExpression": {
        if (at.right !== node) return undefined;
        const loss = this.#binding(at.left, shape);
        // `use(r = await api.get(...))` handles it as a value too
        return loss === undefined || at.parent.type === "ExpressionStatement" ? loss : this.#value(at, shape) && loss;
      }
      case "ArrayExpression": {
        if (shape.many) return undefined;
        const index = at.elements.findIndex((element) => element === node);
        return this.#value(at, at.elements.slice(0, index).some((element) => element?.type === "SpreadElement") ? MANY : { many: true, index });
      }
      case "SpreadElement": return shape.many && at.parent.type === "ArrayExpression" ? this.#value(at.parent, MANY) : undefined;
      case "ArrowFunctionExpression": return at.body === node ? this.#returned(at, node, shape) : undefined;
      case "ReturnStatement": {
        const fn = functionAround(at);
        return fn === undefined || fn.generator ? undefined : this.#returned(fn, node, shape);
      }
      case "ForOfStatement":
        if (at.right !== node || !shape.many) return undefined;
        return this.#binding(at.left.type === "VariableDeclaration" ? at.left.declarations[0]?.id : at.left, ONE);
      default: return undefined;
    }
  }

  #member(member: Extract<Node, { type: "MemberExpression" }>, shape: Shape): Loss | undefined {
    const name = keyOf(member.property, member.computed);
    const call = member.parent.type === "CallExpression" && member.parent.callee === member ? member.parent : undefined;
    if (call !== undefined && (name === "catch" || name === "finally")) return this.#value(call, shape);
    if (call !== undefined && name === "then") return this.#callback(call.arguments[0], shape);
    const unasked: Loss = { node: member, how: "unasked" };
    if (!shape.many) return name !== undefined && NOT_THE_FAILURE.has(name) && !this.#isAsserted(member) ? unasked : undefined;

    if (name === undefined || /^\d+$/.test(name)) return this.#value(member, ONE);
    if (name === "length") return unasked;
    if (call === undefined) return undefined;
    const seen = VISIT.has(name) ? this.#callback(call.arguments[0], ONE) : unasked;
    if (seen === undefined) return undefined;
    // `results.filter((r) => r.ok)` asks nothing itself: what is done with the rest decides
    if (KEEP.has(name)) return this.#value(call, MANY);
    if (PICK.has(name)) return this.#value(call, ONE);
    return VISIT.has(name) ? seen : undefined;
  }

  /** What a function does with the result it is called with. */
  #callback(fn: Node | undefined, shape: Shape): Loss | undefined {
    if (!isFunction(fn)) return undefined;
    const [first] = fn.params;
    if (first === undefined) return { node: fn, how: "dropped" };
    return this.#binding(first.type === "TSParameterProperty" ? first.parameter : first, shape);
  }

  /** A result given to a function: `Promise.all()` and the like pass it on, and any other may handle it. */
  #argument(call: Extract<Node, { type: "CallExpression" }>, node: Node, shape: Shape): Loss | undefined {
    const { callee } = call;
    // Array.fromAsync(api.ndjson("/x"))
    if (callee.type === "MemberExpression" && isGlobal(this.#source, callee.object, "Array") && keyOf(callee.property, callee.computed) === "fromAsync" && call.arguments.length === 1) return shape.many ? this.#value(call, MANY) : undefined;
    if (callee.type !== "MemberExpression" || !isGlobal(this.#source, callee.object, "Promise") || call.arguments[0] !== node) return undefined;
    switch (keyOf(callee.property, callee.computed)) {
      case "all": case "allSettled": return shape.many ? this.#value(call, shape) : undefined;
      case "race": case "any": return shape.many ? this.#value(call, ONE) : undefined;
      case "resolve": return this.#value(call, shape);
      default: return undefined;
    }
  }

  /** A result a function returns: some callers are known to ignore it, and some to pass it on. */
  #returned(fn: AnyFunction, node: Node, shape: Shape): Loss | undefined {
    let at: Node = fn;
    while (at.parent?.type === "ParenthesizedExpression") at = at.parent;
    const by = at.parent;
    const dropped: Loss = { node, how: "dropped" };
    if (by?.type === "CallExpression") {
      if (by.callee === at) return this.#value(by, shape);
      const { callee } = by;
      const name = callee.type === "MemberExpression" ? keyOf(callee.property, callee.computed) : callee.type === "Identifier" ? callee.name : undefined;
      if (name === undefined) return undefined;
      if (IGNORE_RETURN.has(name)) return dropped;
      if (callee.type !== "MemberExpression") return undefined;
      if (name === "then" || name === "catch") return this.#value(by, shape);
      const makesList = by.arguments[0] === at && (name === "map" || name === "flatMap") || name === "from" && isGlobal(this.#source, callee.object, "Array");
      return makesList && !shape.many ? this.#value(by, MANY) : undefined;
    }
    // <button onClick={() => api.post("/x")}>, and button.onclick = () => api.post("/x")
    if (by?.type === "JSXExpressionContainer" && by.parent.type === "JSXAttribute") {
      const { name, parent } = by.parent;
      const isElement = parent.type === "JSXOpeningElement" && parent.name.type === "JSXIdentifier" && /^[a-z]/.test(parent.name.name);
      return isElement && name.type === "JSXIdentifier" && /^on[A-Z]/.test(name.name) ? dropped : undefined;
    }
    if (by?.type === "AssignmentExpression" && by.left.type === "MemberExpression") {
      return /^on[a-z]+$/.test(keyOf(by.left.property, by.left.computed) ?? "") ? dropped : undefined;
    }
    return undefined;
  }

  /** What is done with the names a result is taken apart into. */
  #binding(target: Node | null | undefined, shape: Shape): Loss | undefined {
    switch (target?.type) {
      case "Identifier": return this.#variable(target, shape);
      case "AssignmentPattern": return this.#binding(target.left, shape);
      case "RestElement": return this.#binding(target.argument, MANY);
      case "ObjectPattern": {
        if (shape.many) return undefined;
        for (const property of target.properties) {
          if (property.type === "RestElement") return undefined;
          const key = keyOf(property.key, property.computed);
          if (key !== undefined && NOT_THE_FAILURE.has(key)) continue;
          const value = property.value.type === "AssignmentPattern" ? property.value.left : property.value;
          // `const { ok, error } = ...` with an `error` nobody reads
          if (value.type !== "Identifier" || (variableOf(this.#source, value)?.references.some((one) => one.isRead()) ?? true)) return undefined;
        }
        return { node: target, how: "unasked" };
      }
      case "ArrayPattern": {
        if (!shape.many) return undefined;
        const { index } = shape;
        if (index === undefined) return target.elements.map((element) => this.#binding(element, ONE)).find((loss) => loss !== undefined);
        const last = target.elements.at(-1);
        if (last?.type === "RestElement" && index >= target.elements.length - 1) return this.#binding(last.argument, { many: true, index: index - target.elements.length + 1 });
        const element = target.elements[index];
        return element === undefined || element === null ? { node: target, how: "dropped" } : this.#binding(element, ONE);
      }
      default: return undefined;
    }
  }

  #variable(id: Extract<Node, { type: "Identifier" }>, shape: Shape): Loss | undefined {
    const variable = variableOf(this.#source, id);
    if (variable === null || this.#isSeenElsewhere(variable)) return undefined;
    const loss: Loss = { node: id, how: "unasked", name: id.name };
    if (this.#visiting.has(variable)) return loss;
    this.#visiting.add(variable);
    const handled = variable.references.some((one) => one.isRead() && reaches(id, one.identifier) && this.#value(one.identifier, shape) === undefined);
    this.#visiting.delete(variable);
    return handled ? undefined : loss;
  }

  /** Whether code this rule can't see may read the variable. */
  #isSeenElsewhere({ defs, scope }: Variable): boolean {
    if (defs.some(({ parent }) => parent?.parent?.type === "ExportNamedDeclaration")) return true;
    return HAS_TEMPLATE.test(this.#filename) && (scope.type === "module" || scope.type === "global");
  }

  /** `expect(result.ok).toBe(true)` and `assert(result.ok)`: a failure fails the test. */
  #isAsserted(member: Node): boolean {
    let at: Node = member;
    while (at.parent !== null && (at.parent.type === "UnaryExpression" || at.parent.type === "BinaryExpression" || at.parent.type === "LogicalExpression")) at = at.parent;
    if (at.parent?.type !== "CallExpression" || at.parent.callee === at) return false;
    let callee: Node = at.parent.callee;
    while (callee.type === "MemberExpression") callee = callee.object;
    return callee.type === "Identifier" && /^(?:expect|assert|invariant)/.test(callee.name);
  }
}

/** Whether what is written here can still be there when it is read there: later in the code, around a loop, or in another function. */
function reaches(write: Node, read: Node): boolean {
  if (read.range[0] >= write.range[0]) return true;
  const fn = functionAround(write);
  if (functionAround(read) !== fn) return true;
  for (let at: Node | null = write.parent; at !== null && at !== fn; at = at.parent) {
    const isLoop = at.type === "ForStatement" || at.type === "ForOfStatement" || at.type === "ForInStatement" || at.type === "WhileStatement" || at.type === "DoWhileStatement";
    if (isLoop && at.range[0] <= read.range[0]) return true;
  }
  return false;
}
