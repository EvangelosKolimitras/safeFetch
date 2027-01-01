/** What an app pays for each import, minified and gzipped, against the budgets below. */
const root = new URL("..", import.meta.url).pathname;

/** Bytes. Raise one only for a feature that is worth it. */
const BUDGETS: Readonly<Record<string, { readonly code: string; readonly limit: number }>> = {
  "safeFetch": { code: `export { safeFetch } from "./index.ts";`, limit: 8850 },
  "createClient": { code: `export { createClient } from "./index.ts";`, limit: 11300 },
  "safeFetch and checks": { code: `export { safeFetch } from "./index.ts"; export { object, string, number, array } from "./check.ts";`, limit: 9400 },
  "createClient and bearer": { code: `export { bearer, createClient } from "./index.ts";`, limit: 11800 },
  "upload": { code: `export { upload } from "./upload.ts";`, limit: 9500 },
  "createClient and an endpoint": { code: `export { createClient } from "./index.ts"; export { endpoint } from "./endpoint.ts";`, limit: 11800 },
  "one check": { code: `export { string } from "./check.ts";`, limit: 500 },
  "nothing": { code: `import "./index.ts"; import "./check.ts"; import "./testing.ts"; import "./upload.ts"; import "./endpoint.ts";`, limit: 30 },
};

let failed = false;
for (const [name, { code, limit }] of Object.entries(BUDGETS)) {
  const entry = `${root}packages/core/src/__size.ts`;
  const built = await Bun.build({ entrypoints: [entry], files: { [entry]: code }, minify: true, target: "browser" });
  const text = await built.outputs[0]?.text();
  if (!built.success || text === undefined) throw new Error(`${name}: ${built.logs.map((log) => log.message).join("\n")}`);
  const size = Bun.gzipSync(text).byteLength;
  console.log(`${size > limit ? "✗" : "✓"} ${name}: ${size} of ${limit} bytes`);
  failed ||= size > limit;
}
process.exit(failed ? 1 : 0);
