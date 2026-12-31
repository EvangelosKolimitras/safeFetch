import type { CreateOnceRule } from "@oxlint/plugins";
import { Flow } from "./flow.ts";
import { Origins } from "./origin.ts";
import { isFunction, unwrap } from "./syntax.ts";

/** Reports a request whose failure nobody asks about. */
export const mustHandle: CreateOnceRule = {
  meta: {
    type: "problem",
    docs: { description: "Every request's failure is handled, passed on, or ignored on purpose", recommended: true },
    schema: [{
      type: "object",
      properties: { clients: { type: "array", items: { type: "string" }, uniqueItems: true } },
      additionalProperties: false,
    }],
    messages: {
      dropped: "This request can fail, and nothing looks at its result. Handle the failure with .match(), or return the result.",
      unasked: "This only looks at whether the request worked, or what it gave. Handle the failure with .match() or .error.",
      variable: "`{{name}}` can be a failure, and nothing handles it. Use {{name}}.match() or {{name}}.error, or return {{name}}.",
    },
  },
  createOnce(context) {
    let origins: Origins, flow: Flow;
    return {
      before() {
        origins = new Origins(context, clientsIn(context.options[0]));
        flow = new Flow(context.sourceCode, context.filename);
        return origins.hasAny();
      },
      CallExpression(node) {
        // `(async () => api.get("/x"))()`: the request inside is followed out here
        if (isFunction(unwrap(node.callee))) return;
        const origin = origins.of(node.callee);
        if (origin !== "request" && origin !== "stream") return;
        const loss = flow.lossOf(node, origin === "stream");
        if (loss === undefined) return;
        if (loss.name !== undefined) context.report({ node: loss.node, messageId: "variable", data: { name: loss.name } });
        else context.report({ node: loss.how === "dropped" ? node : loss.node, messageId: loss.how });
      },
    };
  },
};

function clientsIn(options: unknown): readonly string[] {
  if (typeof options !== "object" || options === null || !("clients" in options) || !Array.isArray(options.clients)) return [];
  return options.clients.filter((client: unknown) => typeof client === "string");
}
