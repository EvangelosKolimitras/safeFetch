import type { CreateOnceRule } from "@oxlint/plugins";
import { isGlobal, keyOf, unwrap, type Node } from "./syntax.ts";

const RAW: ReadonlySet<string> = new Set(["fetch", "XMLHttpRequest"]);

/** Reports requests sent past safeFetch, whose failures no type shows. */
export const noRawFetch: CreateOnceRule = {
  meta: {
    type: "problem",
    docs: { description: "Requests go through safeFetch, not fetch() or XMLHttpRequest", recommended: true },
    schema: [],
    messages: { raw: "{{name}} hides how a request can fail. Use safeFetch(), or a client from createClient()." },
  },
  createOnce(context) {
    const check = (callee: Node): void => {
      const node = unwrap(callee);
      const name = node.type === "Identifier" ? node.name : node.type === "MemberExpression" ? keyOf(node.property, node.computed) : undefined;
      if (name === undefined || !RAW.has(name)) return;
      if (node.type === "MemberExpression" ? isGlobal(context.sourceCode, node.object, "window", "globalThis", "self") : isGlobal(context.sourceCode, node, name)) context.report({ node, messageId: "raw", data: { name: name === "fetch" ? "fetch()" : name } });
    };
    return {
      CallExpression: ({ callee }) => check(callee),
      NewExpression: ({ callee }) => check(callee),
    };
  },
};
