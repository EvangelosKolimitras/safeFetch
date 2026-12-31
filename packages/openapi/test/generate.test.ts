/** What is said when a document can't be written as code, and the command. */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate, type GenerateOptions } from "../src/index.ts";
import { functionName, typeName } from "../src/names.ts";

const dir = mkdtempSync(join(tmpdir(), "safefetch-openapi-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function write(name: string, text: string): string {
  writeFileSync(join(dir, name), text);
  return join(dir, name);
}
/** One operation that answers with this schema. */
const answering = (schema: string, more: string = ""): string => `openapi: 3.1.0
info: { title: T, version: "1" }
paths:
  /x:
    get:
      operationId: getX
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema: ${schema}
${more}`;
const problemsOf = (text: string, options: Omit<GenerateOptions, "file"> = {}): readonly string[] =>
  generate({ file: write("api.yaml", text), ...options }).problems.map(({ message, place, pointer }) => `${place ?? "-"} ${pointer ?? "-"} ${message}`);
const HERE = "api.yaml:12 #/paths/~1x/get/responses/200/content/application~1json/schema";
/** The line that writes the answer's check. */
const checkOf = (schema: string, more?: string): string => {
  const { code, problems } = generate({ file: write("api.yaml", answering(schema, more)) });
  if (code === undefined) throw new Error(problems.map((one) => one.message).join());
  return /GetXResponse: .*? = (?:\/\*#__PURE__\*\/ )?(.*);/.exec(code)?.[1]?.replace(/^\(\(\) => (.*)\)\(\)$/, "$1") ?? "";
};

describe("nothing becomes unknown without a word", () => {
  test.each([
    ["{ type: array, prefixItems: [{ type: string }] }", `${HERE} prefixItems isn't supported`],
    ["{ type: object, patternProperties: { '^x': { type: string } } }", `${HERE} patternProperties isn't supported`],
    ["{ type: file }", `${HERE} There is no type "file"`],
    ["{ enum: [{ a: 1 }] }", `${HERE} Only text, numbers, true, false and null can be the values of enum or const here`],
    ["{ type: string, enum: [] }", `${HERE} Nothing fits an empty enum`],
    ["{ type: integer, enum: ['1'] }", `${HERE} None of the values of enum or const is of type integer`],
    ["{ allOf: [{ type: string }, { type: integer }] }", `${HERE} No value fits all of this: its parts contradict each other`],
    ["{ if: { type: string }, then: { minLength: 1 } }", `${HERE} What this looks like depends on conditions, which isn't supported`],
    ["{ $dynamicRef: '#x' }", `${HERE} $dynamicRef isn't supported`],
    ["{ $ref: '#/components/schemas/Gone' }", `${HERE} "#/components/schemas/Gone" leads nowhere`],
    ["{ $ref: '#user' }", `${HERE} "#user" refers to an anchor, which isn't supported: write its path, such as #/components/schemas/User`],
    ["{ $ref: 'https://x.test/a.yaml' }", `${HERE} "https://x.test/a.yaml" is on another machine: download it, and refer to the file`],
    ["{ $ref: './gone.yaml' }", `${HERE} There is no file gone.yaml`],
  ])("%s", (schema, expected) => expect(problemsOf(answering(schema))).toEqual([expected]));

  test("a schema that is itself", () => {
    const more = "components: { schemas: { A: { anyOf: [{ $ref: '#/components/schemas/A' }, { type: string }] }, B: { allOf: [{ $ref: '#/components/schemas/B' }, { type: object }] } } }";
    expect(problemsOf(answering("{ $ref: '#/components/schemas/A' }", more))).toEqual(["api.yaml:13 #/components/schemas/A This is one of its own options, so no value ever comes to an end"]);
    expect(problemsOf(answering("{ $ref: '#/components/schemas/B' }", more))).toEqual(["api.yaml:13 #/components/schemas/B This contains itself in a way no value can: through allOf, or as nothing but itself"]);
  });

  test("all of them at once, and going on with what the message says", () => {
    const text = answering("{ type: object, properties: { a: { type: array, prefixItems: [] }, b: { type: file }, c: { type: string } } }");
    const pointers = generate({ file: write("api.yaml", text) }).problems.map((one) => one.pointer ?? "");
    expect(pointers).toEqual([`${HERE.split(" ")[1]}/properties/a`, `${HERE.split(" ")[1]}/properties/b`]);
    const { code } = generate({ file: join(dir, "api.yaml"), unknown: pointers });
    expect(code).toContain("{ readonly a?: unknown; readonly b?: unknown; readonly c?: string }");
  });

  test("options that do nothing are mistakes", () => {
    expect(problemsOf(answering("{ type: string }"), { unknown: ["#/x"], skip: ["getY"], brand: ["Id"] })).toEqual([
      "- - --brand Id: no schema that is used has this name", "- - --unknown #/x: no schema that is used is there", "- - --skip getY: there is no such operation",
    ]);
    const more = "components: { schemas: { Id: { type: object } } }";
    expect(problemsOf(answering("{ $ref: '#/components/schemas/Id' }", more), { brand: ["Id"] })).toEqual(["- - --brand Id: only text and numbers can have a type of their own, and this is an object"]);
  });
});

test("documents that can't be read", () => {
  expect(problemsOf("swagger: '2.0'")[0]).toContain("Swagger 2.0");
  expect(problemsOf("openapi: 3.2.0")[0]).toContain("OpenAPI 3.2.0 isn't supported");
  expect(problemsOf("hello: 1")[0]).toContain("isn't an OpenAPI document");
  expect(problemsOf("a: [1")[0]).toContain("api.yaml:1 can't be read");
  expect(problemsOf("openapi: 3.0.0\npaths: {}")[0]).toContain("There are no operations");
  expect(generate({ file: join(dir, "gone.yaml") }).problems[0]?.message).toBe("There is no file gone.yaml");
});

test("checks for what schemas say", () => {
  expect(checkOf("{ type: array, items: { type: [integer, 'null'] } }")).toBe("c.array(c.nullable(c.number))");
  expect(checkOf("{ oneOf: [{ const: a }, { const: b }, { type: 'null' }] }")).toBe('c.literal("a", "b", null)');
  expect(checkOf("{ anyOf: [{ type: string }, { type: integer }, { type: 'null' }] }")).toBe("c.nullable(c.union(c.string, c.number))");
  expect(checkOf("{ type: object, additionalProperties: { type: integer } }")).toBe("c.record(c.number)");
  expect(checkOf("{ type: object }")).toBe("c.record(c.unknown)");
  expect(checkOf("{ type: object, properties: { a: {}, b: false }, required: [a, z] }")).toBe("c.object({ a: c.unknown, b: c.optional(c.never), z: c.unknown })");
  // Each option with one more required key
  expect(checkOf("{ type: object, properties: { a: { type: string }, b: { type: string } }, anyOf: [{ required: [a] }, { required: [b] }] }"))
    .toBe("c.union(c.object({ a: c.string, b: c.optional(c.string) }), c.object({ a: c.optional(c.string), b: c.string }))");
  // Rules a type can't hold are left to the server
  expect(checkOf("{ type: array, minItems: 1, uniqueItems: true, items: { type: string, pattern: '^a', maxLength: 3 } }")).toBe("c.array(c.string)");
});

test("3.0 says nullable, and in 3.1 it is null", () => {
  const old = generate({ file: write("old.yaml", answering("{ nullable: true, allOf: [{ $ref: '#/components/schemas/A' }] }", "components: { schemas: { A: { type: string, nullable: true, enum: [a] } } }").replace("3.1.0", "3.0.3")) });
  expect(old.code).toContain('export type A = "a" | null;');
  expect(old.code).toContain("= A | null;");
});

test("names", () => {
  expect(["repos/list-tags", "GetUser", "URLInfo", "get_user_by_id", "2fa", "delete", "über-uns"].map(functionName)).toEqual(["reposListTags", "getUser", "urlInfo", "getUserById", "_2fa", "delete", "überUns"]);
  expect(["simple-user", "SCIM_user", "user", "3d.model"].map(typeName)).toEqual(["SimpleUser", "SCIMUser", "User", "_3dModel"]);
  // A word TypeScript has, two of the same, and none at all
  const ops = ["/a: { get: { operationId: delete, responses: { '204': { description: x } } } }", "/b/{id}: { get: { operationId: same, responses: { '204': { description: x } } }, put: { operationId: same, responses: { '204': { description: x } } }, delete: { responses: { '204': { description: x } } } }"];
  const { code } = generate({ file: write("names.yaml", `openapi: 3.0.0\ninfo: { title: T, version: '1' }\npaths:\n  ${ops.join("\n  ")}`) });
  expect([...(code ?? "").matchAll(/export const (\w+)/g)].map(([, name]) => name)).toEqual(["delete_", "same", "putBById", "deleteBById"]);
});

test("the command writes, checks, and says why it can't", () => {
  const cli = new URL("../src/cli.ts", import.meta.url).pathname;
  const run = (...args: readonly string[]) => {
    const done = Bun.spawnSync(["bun", cli, ...args], { cwd: dir });
    return { code: done.exitCode, out: done.stdout.toString() + done.stderr.toString() };
  };
  write("cli.yaml", answering("{ type: string }"));
  expect(run("cli.yaml", "-o", "api.gen.ts")).toEqual({ code: 0, out: "✓ Wrote api.gen.ts: 1 endpoint\n" });
  expect(run("cli.yaml", "-o", "api.gen.ts", "--check").code).toBe(0);
  const before = readFileSync(join(dir, "api.gen.ts"), "utf8");
  write("cli.yaml", answering("{ type: file }"));
  const failed = run("cli.yaml", "-o", "api.gen.ts");
  expect(failed.code).toBe(1);
  expect(failed.out).toContain('✗ cli.yaml:12  There is no type "file"\n    #/paths/~1x/get/responses/200/content/application~1json/schema');
  expect(readFileSync(join(dir, "api.gen.ts"), "utf8")).toBe(before);
  write("cli.yaml", answering("{ type: integer }"));
  expect(run("cli.yaml", "-o", "api.gen.ts", "--check").code).toBe(1);
  expect(run("cli.yaml").code).toBe(1);
  expect(run("--help").code).toBe(0);
  expect(run("cli.yaml", "--wat").out).toContain("Usage");
});
