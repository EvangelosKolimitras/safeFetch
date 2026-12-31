import { eslintCompatPlugin } from "@oxlint/plugins";
const METHODS = new Set(["get", "head", "post", "put", "patch", "delete", "query", "options", "request", "sse", "ndjson"]);
const STREAMS = new Set(["sse", "ndjson"]);
const PKG = "safefetch";
const HANDLES = new Set(["match", "error"]);

function lookup(sc, id) {
  for (let s = sc.getScope(id); s; s = s.upper) { const v = s.set.get(id.name); if (v) return v; }
  return null;
}
/** What an identifier was imported or made as: "safeFetch", "createClient", "client" or null. */
function origin(sc, id, clients) {
  const def = lookup(sc, id)?.defs[0];
  if (!def) return null;
  if (def.type === "ImportBinding") {
    const from = def.parent.source.value;
    if (from === PKG && def.node.type === "ImportSpecifier") return def.node.imported.name;
    return clients.includes(from) ? "client" : null;
  }
  if (def.type === "Variable" && def.node.init?.type === "CallExpression" && def.node.init.callee.type === "Identifier" && def.node.id.type === "Identifier")
    return origin(sc, def.node.init.callee, clients) === "createClient" ? "client" : null;
  return null;
}
function requestKind(sc, call, clients) {
  const c = call.callee;
  if (c.type === "Identifier") return origin(sc, c, clients) === "safeFetch" ? "one" : null;
  if (c.type === "MemberExpression" && !c.computed && c.object.type === "Identifier" && METHODS.has(c.property.name) && origin(sc, c.object, clients) === "client")
    return STREAMS.has(c.property.name) ? "stream" : "one";
  return null;
}
const mustHandle = {
  meta: { type: "problem", schema: [{ type: "object", properties: { clients: { type: "array", items: { type: "string" } } }, additionalProperties: false }],
    messages: { discarded: "This request can fail, and nothing looks at its result.", ignored: "`{{name}}` can be a failure, and nothing handles it: use {{name}}.match() or {{name}}.error, or return it." } },
  createOnce(context) {
    let sc, clients;
    /** Check what a binding pattern does with the result. */
    const binding = (id) => {
      if (id.type === "ObjectPattern") {
        if (!id.properties.some((p) => p.type === "RestElement" || HANDLES.has(p.key.name))) context.report({ node: id, messageId: "discarded" });
        return;
      }
      if (id.type !== "Identifier") return;
      const refs = lookup(sc, id)?.references.filter((r) => r.isRead()) ?? [];
      const handled = refs.some(({ identifier }) => {
        const p = identifier.parent;
        if (p.type === "MemberExpression" && p.object === identifier) return p.computed || HANDLES.has(p.property.name);
        return !(p.type === "ExpressionStatement" || (p.type === "UnaryExpression"));
      });
      if (!handled) context.report({ node: id, messageId: "ignored", data: { name: id.name } });
    };
    const use = (node) => {
      let at = node, p = node.parent;
      while (p.type === "AwaitExpression" || p.type === "TSNonNullExpression" || p.type === "ParenthesizedExpression") { at = p; p = p.parent; }
      if (p.type === "ExpressionStatement" || (p.type === "UnaryExpression" && p.operator === "void")) return context.report({ node, messageId: "discarded" });
      if (p.type === "MemberExpression" && p.object === at && !p.computed && !HANDLES.has(p.property.name) && p.property.name !== "then") return context.report({ node, messageId: "discarded" });
      if (p.type === "VariableDeclarator") return binding(p.id);
      if (p.type === "ArrayExpression" && p.parent.type === "CallExpression" && p.parent.callee.type === "MemberExpression" && p.parent.callee.object.name === "Promise" && p.parent.callee.property.name === "all") {
        let all = p.parent, q = all.parent; if (q.type === "AwaitExpression") { all = q; q = q.parent; }
        if (q.type === "ExpressionStatement") return context.report({ node, messageId: "discarded" });
        if (q.type === "VariableDeclarator" && q.id.type === "ArrayPattern") { const el = q.id.elements[p.elements.indexOf(at)]; return el ? binding(el) : context.report({ node, messageId: "discarded" }); }
      }
    };
    return {
      before() { sc = context.sourceCode; clients = context.options[0]?.clients ?? []; },
      CallExpression(node) {
        const kind = requestKind(sc, node, clients);
        if (kind === "one") use(node);
        if (kind === "stream" && node.parent.type === "ForOfStatement" && node.parent.left.type === "VariableDeclaration") binding(node.parent.left.declarations[0].id);
      },
    };
  },
};
const noRawFetch = {
  meta: { type: "problem", messages: { raw: "{{what}} hides failures. Use safeFetch() or a client from createClient()." } },
  createOnce(context) {
    const isGlobal = (id) => { const v = lookup(context.sourceCode, id); return !v || v.defs.length === 0; };
    return {
      CallExpression({ callee: c }) {
        if (c.type === "Identifier" && c.name === "fetch" && isGlobal(c)) context.report({ node: c, messageId: "raw", data: { what: "fetch()" } });
        if (c.type === "MemberExpression" && c.object.type === "Identifier" && ["window", "globalThis", "self"].includes(c.object.name) && c.property.name === "fetch" && isGlobal(c.object)) context.report({ node: c, messageId: "raw", data: { what: "fetch()" } });
      },
      NewExpression({ callee: c }) { if (c.type === "Identifier" && c.name === "XMLHttpRequest" && isGlobal(c)) context.report({ node: c, messageId: "raw", data: { what: "XMLHttpRequest" } }); },
    };
  },
};
export default eslintCompatPlugin({ meta: { name: "safefetch" }, rules: { "must-handle": mustHandle, "no-raw-fetch": noRawFetch } });
