/**
 * How much work the types are, counted in TypeScript's instantiations: unlike
 * seconds, they are the same on every machine. 200 requests, no two alike.
 */
import { mkdir, rm } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
/** Per request, on top of what importing safeFetch costs. */
const LIMIT = 4500;
const CALLS = 200;
/** Half of them through a client. */
const CALL = ["direct", "api.post"];
const dir = `${root}node_modules/.cache/type-speed`;

const file = (calls: number): string => `
import { createClient, safeFetch } from "${root}packages/core/src/index.ts";
import { array, number, object, string } from "${root}packages/core/src/check.ts";
const User = object({ id: number, name: string });
const Invalid = object({ fields: array(string) });
export const api = createClient({ baseUrl: "/api", errors: { 422: Invalid }, customHeaders: ["Tenant-Id"] });
export const direct = safeFetch;
${Array.from({ length: calls }, (_, i) => `
export async function f${i}(): Promise<string> {
  const user = await ${CALL[i % 2]}("/users/:id/p${i}", { ${i % 2 === 0 ? 'method: "POST", errors: { 422: Invalid }, ' : ""}params: { id: ${i} }, json: { a${i}: 1 }, headers: { "X-N${i}": "1" }, schema: object({ a${i}: number, user: User }) });
  if (!user.ok) return user.match({ ${400 + (i % 18)}: (e) => e.name, 422: (e) => e.data.fields.join(), network: () => "${i}", _: (e) => e.message });
  return user.data.user.name;
}`).join("")}
`;

async function measure(calls: number): Promise<{ readonly count: number; readonly seconds: string }> {
  await Bun.write(`${dir}/${calls}/calls.ts`, file(calls));
  await Bun.write(`${dir}/${calls}/tsconfig.json`, JSON.stringify({ extends: `${root}tsconfig.base.json`, compilerOptions: { noEmit: true, lib: ["ES2023", "ES2024.String", "DOM", "DOM.Iterable"] }, files: ["calls.ts"] }));
  const run = Bun.spawnSync(["bunx", "tsc", "-p", `${dir}/${calls}`, "--extendedDiagnostics"], { cwd: root });
  const out = run.stdout.toString();
  const count = /Instantiations:\s+(\d+)/.exec(out)?.[1];
  if (run.exitCode !== 0 || count === undefined) throw new Error(out + run.stderr.toString());
  return { count: Number(count), seconds: /Check time:\s+(\S+)/.exec(out)?.[1] ?? "?" };
}

await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });
const [one, all] = await Promise.all([measure(1), measure(CALLS)]);
const each = Math.round((all.count - one.count) / (CALLS - 1));
console.log(`${each > LIMIT ? "✗" : "✓"} ${each} of ${LIMIT} instantiations per request (${CALLS} requests: ${all.seconds} to check, ${one.seconds} for one)`);
process.exit(each > LIMIT ? 1 : 0);
