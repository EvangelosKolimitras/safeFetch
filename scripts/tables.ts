/**
 * Writes `packages/core/src/tables/` from IANA's registries and `sources.ts`.
 * `--check` changes nothing and fails when a table differs from them.
 */
import { FORBIDDEN_FIELDS, RESPONSE_FIELDS, STATUS_NAME_FIXES, UNREGISTERED_FIELDS, UNSENDABLE_METHODS, VENDOR_STATUSES } from "./sources.ts";

const OUT = new URL("../packages/core/src/tables/", import.meta.url).pathname;
const HEAD = (page: string) => `// Written by \`bun run tables\` from https://www.iana.org/assignments/${page} and scripts/sources.ts. Don't edit.\n`;

/** The rows of a CSV file as records, by the names in its first row. */
function parseCsv(text: string): readonly Readonly<Record<string, string>>[] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\n") {
      rows.at(-1)?.push(cell.trim());
      cell = "";
      if (c === "\n") rows.push([]);
    } else if (c !== "\r") cell += c;
  }
  const [names = [], ...data] = rows;
  return data.filter((row) => row.length === names.length).map((row) => Object.fromEntries(names.map((name, i) => [name, row[i] ?? ""])));
}

async function registry(path: string, columns: readonly string[]): Promise<readonly Readonly<Record<string, string>>[]> {
  // oxlint-disable-next-line safefetch/no-raw-fetch -- safeFetch needs the tables this writes
  const answer = await fetch(`https://www.iana.org/assignments/${path}`, { signal: AbortSignal.timeout(20_000) });
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  const rows = parseCsv(await answer.text());
  const first = rows[0];
  if (first === undefined || columns.some((column) => !(column in first))) throw new Error(`${path} no longer has the columns ${columns.join(", ")}`);
  return rows;
}

/** A row's cell; the columns were checked when it was read. */
const at = (row: Readonly<Record<string, string>>, column: string): string => row[column] ?? "";
const reference = (row: Readonly<Record<string, string>>): string => at(row, "Reference").replaceAll(/[[\]]/g, "").replaceAll(/\s+/g, " ");
const json = JSON.stringify;
const union = (names: readonly string[]): string => names.map((name) => `\n  | ${json(name)}`).join("");

function statuses(rows: readonly Readonly<Record<string, string>>[]): string {
  const all = new Map<number, { name: string; doc: string }>();
  for (const row of rows) {
    const code = Number(at(row, "Value"));
    if (!Number.isInteger(code)) continue;
    const name = STATUS_NAME_FIXES[code] ?? at(row, "Description").replace(/ \(.*\)$/, "");
    if (name === "Unassigned") continue;
    all.set(code, { name, doc: `${name}. ${reference(row)}` });
  }
  const registered = [...all.keys()];
  for (const [key, { name, usedBy, source }] of Object.entries(VENDOR_STATUSES)) {
    if (all.has(Number(key))) throw new Error(`${key} is registered now: take it out of VENDOR_STATUSES`);
    all.set(Number(key), { name, doc: `${name}. Not registered; used by ${usedBy}. ${source ?? "Not confirmed by its vendor's own documentation."}` });
  }
  const sorted = [...all].toSorted(([a], [b]) => a - b);
  return `${HEAD("http-status-codes")}
/** Every HTTP status code there is, registered or not, and its name. */
export interface StatusNames {
${sorted.map(([code, { name, doc }]) => `  /** ${doc} */\n  readonly ${code}: ${json(name)};`).join("\n")}
}

/** {@link StatusNames} at run time. */
export const STATUS_NAMES: StatusNames = {
${sorted.map(([code, { name }]) => `  ${code}: ${json(name)},`).join("\n")}
};

/** The status codes in IANA's registry. */
export type RegisteredStatus =\n  | ${registered.join(" | ")};
`;
}

function methods(rows: readonly Readonly<Record<string, string>>[]): string {
  const sent = rows.filter((row) => !UNSENDABLE_METHODS.includes(at(row, "Method Name")));
  const flag = (row: Readonly<Record<string, string>>, column: string) => at(row, column) === "yes";
  return `${HEAD("http-methods")}
/** Every registered method \`fetch()\` can send, and whether it changes nothing (\`safe\`) and may be sent twice (\`idempotent\`). */
export interface Methods {
${sent.map((row) => `  /** ${reference(row)} */\n  readonly ${json(at(row, "Method Name"))}: { readonly safe: ${flag(row, "Safe")}; readonly idempotent: ${flag(row, "Idempotent")} };`).join("\n")}
}

/** The methods that may do something twice when they are sent twice. */
export const NOT_IDEMPOTENT: readonly (keyof Methods)[] = ${json(sent.filter((row) => !flag(row, "Idempotent")).map((row) => at(row, "Method Name")))};
`;
}

function authSchemes(rows: readonly Readonly<Record<string, string>>[]): string {
  return `${HEAD("http-authschemes")}
/** The registered ways to authenticate, as \`Authorization\` and \`WWW-Authenticate\` name them. */
export type AuthScheme =${union(rows.map((row) => at(row, "Authentication Scheme Name")))};

/** {@link AuthScheme} at run time. */
export const AUTH_SCHEMES: readonly AuthScheme[] = ${json(rows.map((row) => at(row, "Authentication Scheme Name")))};
`;
}

function headers(rows: readonly Readonly<Record<string, string>>[]): string {
  const fields = rows.filter((row) => at(row, "Field Name") !== "*");
  const names = fields.map((row) => at(row, "Field Name"));
  for (const name of UNREGISTERED_FIELDS) if (names.includes(name)) throw new Error(`${name} is registered now: take it out of UNREGISTERED_FIELDS`);
  const missing = [...FORBIDDEN_FIELDS, ...RESPONSE_FIELDS].filter((name) => !names.includes(name));
  if (missing.length > 0) throw new Error(`Not in the registry: ${missing.join(", ")}`);
  const forbidden = names.filter((name) => FORBIDDEN_FIELDS.includes(name) || /^(?:Sec|Proxy)-/.test(name));
  const response = names.filter((name) => RESPONSE_FIELDS.includes(name) && !forbidden.includes(name));
  const old = fields.filter((row) => /obsoleted|deprecated/i.test(at(row, "Status"))).map((row) => at(row, "Field Name"));
  return `${HEAD("http-fields")}
/** Headers browsers drop from a request without a word. */
export type ForbiddenHeader =${union(forbidden)};

/** Headers only servers send. */
export type ResponseOnlyHeader =${union(response)};

/** Headers a client can send. */
export type RequestHeader =${union([...names, ...UNREGISTERED_FIELDS].filter((name) => !forbidden.includes(name) && !response.includes(name)))};

/** Headers the registry calls obsolete or deprecated. */
export type DeprecatedHeader =${union(old)};

/** Every header field in IANA's registry, and the few in wide use that aren't. */
export type HeaderName = ForbiddenHeader | ResponseOnlyHeader | RequestHeader;
`;
}

const [status, method, auth, field] = await Promise.all([
  registry("http-status-codes/http-status-codes-1.csv", ["Value", "Description", "Reference"]),
  registry("http-methods/methods.csv", ["Method Name", "Safe", "Idempotent", "Reference"]),
  registry("http-authschemes/authschemes.csv", ["Authentication Scheme Name"]),
  registry("http-fields/field-names.csv", ["Field Name", "Status"]),
]);
/** What the OpenAPI generator has to know of these: it doesn't import safeFetch. */
function forGenerator(): string {
  const codes = [...statuses(status).matchAll(/^ {2}(\d+): /gm)].map(([, code]) => Number(code)).filter((code) => code >= 300 && code !== 444);
  const forbidden = headers(field).split("ForbiddenHeader =")[1]?.split(";")[0] ?? "";
  return `// Written by \`bun run tables\` from the tables of safeFetch. Don't edit.

/** Every status a request can fail with. */
export const FAILURE_STATUSES: ReadonlySet<number> = new Set(${json(codes)});

/** Headers browsers drop from a request without a word. */
export const FORBIDDEN_HEADERS: ReadonlySet<string> = new Set(${json([...forbidden.matchAll(/"([^"]+)"/g)].map(([, name = ""]) => name.toLowerCase()))});
`;
}

const files = { "../../../openapi/src/tables.ts": forGenerator(), "status.ts": statuses(status), "methods.ts": methods(method), "auth-schemes.ts": authSchemes(auth), "headers.ts": headers(field) };

const stale: string[] = [];
for (const [name, text] of Object.entries(files)) {
  const file = Bun.file(OUT + name);
  if ((await file.exists()) && (await file.text()) === text) continue;
  stale.push(name);
  if (!process.argv.includes("--check")) await Bun.write(file, text);
}
if (stale.length === 0) console.log("The tables are up to date.");
else if (process.argv.includes("--check")) {
  console.error(`Out of date: ${stale.join(", ")}. Run \`bun run tables\` and review what changed.`);
  process.exit(1);
} else console.log(`Wrote ${stale.join(", ")}.`);
