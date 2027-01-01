#!/usr/bin/env node
/** `npx @osofos/safefetch-openapi api.yaml -o src/api.gen.ts` */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { generate } from "./index.ts";

const USAGE = `Usage: safefetch-openapi <document> -o <file>

Writes typed endpoints and checks from an OpenAPI 3.0 or 3.1 document.

  -o, --output <file>    where to write them, such as src/api.gen.ts
  --check                write nothing, and fail when the file isn't up to date
  --brand <schema>       give the values of this schema a type of their own
  --unknown <pointer>    let the schema there be unknown, such as "#/components/schemas/Odd"
  --skip <operation>     leave out an operation: its operationId, or "GET /users/{id}"

--brand, --unknown and --skip can be given more than once.`;

process.exitCode = run(process.argv.slice(2));

function run(args: readonly string[]): number {
  let given;
  try {
    const list = { type: "string", multiple: true } as const;
    given = parseArgs({ args: [...args], allowPositionals: true, options: { output: { type: "string", short: "o" }, check: { type: "boolean" }, brand: list, unknown: list, skip: list, help: { type: "boolean", short: "h" } } });
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 1;
  }
  const { values: { output, check = false, help = false, ...options }, positionals: [file, ...more] } = given;
  if (help) {
    console.log(USAGE);
    return 0;
  }
  if (file === undefined || output === undefined || more.length > 0) {
    console.error(USAGE);
    return 1;
  }

  const { code, problems, notes, endpoints } = generate({ file, ...options });
  if (code === undefined) {
    for (const { place, message, pointer } of problems) console.error(`✗ ${place === undefined ? "" : `${place}  `}${message}${pointer === undefined || pointer === "#" ? "" : `\n    ${pointer}`}`);
    console.error(`\nNothing was written. Change the document, or go on without these parts: --unknown "<pointer>" makes one unknown, and --skip <operation> leaves out an operation.`);
    return 1;
  }
  if (check) {
    const isFresh = existsSync(output) && readFileSync(output, "utf8") === code;
    console.log(isFresh ? `✓ ${output} is up to date` : `✗ ${output} isn't up to date with ${file}`);
    return isFresh ? 0 : 1;
  }
  for (const note of notes) console.log(`- ${note}`);
  writeFileSync(output, code);
  console.log(`✓ Wrote ${output}: ${endpoints} ${endpoints === 1 ? "endpoint" : "endpoints"}`);
  return 0;
}
