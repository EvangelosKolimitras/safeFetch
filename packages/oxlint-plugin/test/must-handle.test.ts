import type { RuleTester } from "oxlint/plugins-dev";
import { mustHandle } from "../src/must-handle.ts";
import { testerFor } from "./tester.ts";

const tester = testerFor("tsx");

const START = `import { createClient, safeFetch, type Client } from "@osofos/safefetch";
const api = createClient({ baseUrl: "/api" });
`;
type Loss = "dropped" | "unasked" | { readonly variable: string };
const errorOf = (loss: Loss): RuleTester.Error => (typeof loss === "string" ? { messageId: loss } : { messageId: "variable", data: { name: loss.variable } });
const wrong = (code: string, ...losses: readonly Loss[]): RuleTester.InvalidTestCase => ({ name: code, code: START + code, errors: losses.map(errorOf) });
const right = (code: string): RuleTester.ValidTestCase => ({ name: code, code: START + code });
const r: Loss = { variable: "r" };

tester.run("one result", mustHandle, {
  invalid: [
    wrong(`await api.post("/a");`, "dropped"),
    wrong(`api.post("/a");`, "dropped"),
    wrong(`void safeFetch("/a");`, "dropped"),
    wrong(`safeFetch.get("/a");`, "dropped"),
    wrong(`const r = await safeFetch.post("/a", { json: 1 });`, r),
    wrong(`(await api.get("/a"))!;`, "dropped"),
    wrong(`cond && await api.get("/a");`, "dropped"),
    wrong(`cond ? await api.get("/a") : await api.get("/b");`, "dropped", "dropped"),
    wrong(`if (await api.get("/a")) go();`, "dropped"),
    wrong(`if ((await api.head("/a")).ok) go();`, "unasked"),
    wrong(`const n = (await api.get("/a") as Loaded).data;`, "unasked"),
    wrong(`const r = await api.get("/a");`, r),
    wrong(`const r = await api.get("/a"); if (r.ok) show(r.data);`, r),
    wrong(`const r = await api.get("/a"); if (!r.ok) return0(); show(r.data);`, r),
    wrong(`const r = await api.get("/a"); if (!r) go(); r && go(); r === undefined;`, r),
    wrong(`const r = await api.get("/a"); const name = r.ok ? r.data.name : "nobody";`, r),
    wrong(`const r = await api.get("/a"); console.log(r["status"], r.code, r.headers);`, r),
    wrong(`const p = api.get("/a"); const r = await p; if (r.ok) go();`, { variable: "p" }),
    wrong(`let r; r = await api.get("/a"); if (r.ok) go();`, r),
    wrong(`let r = await api.get("/a"); r.match(h); r = await api.get("/b");`, r),
    wrong(`const { data } = await api.get("/a");`, "unasked"),
    wrong(`const { ok, error } = await api.get("/a"); if (!ok) go();`, "unasked"),
    wrong(`const r = await api.get("/a"); const s = r; if (s.ok) go();`, r),
  ],
  valid: [
    right(`const r = await api.get("/a"); if (!r.ok) r.match({ _: () => 1 });`),
    right(`const r = await safeFetch.get("/a"); if (!r.ok) r.match({ _: () => 1 });`),
    right(`const r = await api.get("/a"); if (!r.ok) throw new Error(r.error.message);`),
    right(`const r = await api.get("/a"); r?.match?.(h);`),
    right(`const r = await api.get("/a"); render(r);`),
    right(`const r = await api.get("/a"); const s = r; s.match(h);`),
    right(`const r = await api.get("/a"); const later = () => r.error;`),
    right(`export const r = await api.get("/a");`),
    right(`const r = await api.get("/a"); export { r };`),
    right(`const { ok, error } = await api.get("/a"); if (!ok) show(error);`),
    right(`const { ok, ...rest } = await api.get("/a");`),
    right(`const { match } = await api.get("/a"); match(h);`),
    right(`const p = api.get("/a"); const r = await p; r.match(h);`),
    right(`let r; while (more) { if (r) r.match(h); r = await api.get("/a"); }`),
    right(`state.user = await api.get("/a");`),
    right(`const state = { user: await api.get("/a"), list: [await api.get("/b")] };`),
    right(`const load = () => api.get("/a"); const more = async () => { return await api.get("/b"); };`),
    right(`show(await api.get("/a"));`),
    right(`const r = await api.get("/a"); expect(r.ok).toBe(true);`),
    right(`const r = await api.get("/a"); assert(r.ok && r.data.length > 0);`),
    right(`const r = await api.get("/a"); assert.equal(r.ok, true);`),
  ],
});

tester.run("then, and functions that ignore what they get", mustHandle, {
  invalid: [
    wrong(`api.get("/a").then((r) => { if (r.ok) show(r.data); });`, r),
    wrong(`api.get("/a").then(({ data }) => show(data));`, "unasked"),
    wrong(`api.get("/a").then(() => go());`, "dropped"),
    wrong(`api.get("/a").then((r) => r);`, r),
    wrong(`api.get("/a").catch(report);`, "dropped"),
    wrong(`api.get("/a").catch(report).finally(stop).then((r) => r.ok && go());`, r),
    wrong(`items.forEach((id) => api.delete("/a/:id", { params: { id } }));`, "dropped"),
    wrong(`items.forEach(async (id) => { return await api.get("/a"); });`, "dropped"),
    wrong(`setTimeout(() => api.get("/a"), 5);`, "dropped"),
    wrong(`button.addEventListener("click", () => api.post("/a"));`, "dropped"),
    wrong(`button.onclick = () => api.post("/a");`, "dropped"),
    wrong(`const b = <button onClick={() => api.post("/a")}>Save</button>;`, "dropped"),
    wrong(`(async () => api.get("/a"))();`, "dropped"),
  ],
  valid: [
    right(`api.get("/a").then((r) => r.match(h));`),
    right(`api.get("/a").then(show);`),
    right(`const load = () => api.get("/a").then((r) => r);`),
    right(`const b = <Button onClick={() => api.post("/a")}>Save</Button>;`),
    right(`const b = <button onClick={async () => { const r = await api.post("/a"); if (!r.ok) show(r.error); }}>Save</button>;`),
    right(`const load = useCallback(() => api.get("/a"), []);`),
    right(`const r = await (async () => api.get("/a"))(); r.match(h);`),
  ],
});

tester.run("several results", mustHandle, {
  invalid: [
    wrong(`await Promise.all([api.get("/a"), api.get("/b")]);`, "dropped", "dropped"),
    wrong(`const [a, b] = await Promise.all([api.get("/a"), api.get("/b")]); a.match(h); if (b.ok) go();`, { variable: "b" }),
    wrong(`const [a] = await Promise.all([api.get("/a"), api.get("/b")]); a.match(h);`, "dropped"),
    wrong(`const [, ...r] = await Promise.all([other, api.get("/a")]); if (r[0].ok) go();`, r),
    wrong(`await Promise.all(items.map((id) => api.delete("/a/:id", { params: { id } })));`, "dropped"),
    wrong(`await Promise.all(items.map(async (id) => { return api.get("/a"); }));`, "dropped"),
    wrong(`const r = await Promise.all(items.map(() => api.get("/a"))); if (r.length > 1) go();`, r),
    wrong(`const r = await Promise.all(items.map(() => api.get("/a"))); const all = r.filter((one) => one.ok).map((one) => one.data);`, r),
    wrong(`const r = await Promise.all(items.map(() => api.get("/a"))); for (const one of r) if (one.ok) go();`, r),
    wrong(`const r = await Promise.all(items.map(() => api.get("/a"))); if (r.every((one) => one.ok)) go();`, r),
    wrong(`Promise.all([api.get("/a"), api.get("/b")]).then(([a, b]) => { a.match(h); if (b.ok) go(); });`, { variable: "b" }),
    wrong(`const r = await Promise.race([api.get("/a"), api.get("/b")]); if (r.ok) go();`, r, r),
    wrong(`await Promise.allSettled([api.get("/a")]);`, "dropped"),
    wrong(`for await (const r of api.sse("/a")) if (r.ok) go();`, r),
    wrong(`for await (const { data } of api.ndjson("/a")) go(data);`, "unasked"),
    wrong(`const rows = await Array.fromAsync(api.ndjson("/a")); for (const r of rows) if (r.ok) go(r.data);`, { variable: "rows" }),
    wrong(`const open = (id) => api.sse("/a", { search: { id } }); for await (const r of open(1)) if (r.ok) go();`, r),
    wrong(`api.sse("/a");`, "dropped"),
  ],
  valid: [
    right(`const [a, b] = await Promise.all([api.get("/a"), api.get("/b")]); a.match(h); b.match(h);`),
    right(`const all = await Promise.all(items.map(() => api.get("/a"))); show(all);`),
    right(`const all = await Promise.all(items.map(() => api.get("/a"))); const bad = all.filter((one) => !one.ok).map((one) => one.error);`),
    right(`const all = await Promise.all(items.map(() => api.get("/a"))); const bad = all.find((one) => !one.ok); show(bad);`),
    right(`const all = await Promise.all(items.map(() => api.get("/a"))); for (const one of all) one.match(h);`),
    right(`const all = [...await Promise.all(items.map(() => api.get("/a")))]; show(all);`),
    right(`for await (const one of api.sse("/a")) one.match(h);`),
    right(`const rows = await Array.fromAsync(api.ndjson("/a")); for (const one of rows) if (!one.ok) show(one.error);`),
    right(`const open = (id) => api.sse("/a", { search: { id } }); for await (const one of open(1)) if (!one.ok) return one;`),
    right(`const load = () => Promise.all([api.get("/a"), api.get("/b")]);`),
  ],
});

tester.run("what is a client", mustHandle, {
  invalid: [
    { code: `import * as sf from "@osofos/safefetch"; sf.safeFetch("/a"); sf.createClient({}).get("/a");`, errors: [{ messageId: "dropped" }, { messageId: "dropped" }] },
    { code: `import { safeFetch as f, createClient as make } from "@osofos/safefetch"; f("/a"); const c = make({}); c.get("/a");`, errors: [{ messageId: "dropped" }, { messageId: "dropped" }] },
    wrong(`function f(client: Client) { client.get("/a"); }`, "dropped"),
    wrong(`function f(client: typeof api) { client.get("/a"); }`, "dropped"),
    wrong(`const { get, post: send } = api; get("/a"); send("/b");`, "dropped", "dropped"),
    wrong(`const get = api.get; get("/a");`, "dropped"),
    wrong(`const apis = { users: createClient({}) }; apis.users.get("/a");`, "dropped"),
    wrong(`class A { #api = createClient({}); f() { this.#api.get("/a"); } }`, "dropped"),
    wrong(`class A { constructor(private readonly api: Client) {} f() { this.api.get("/a"); } }`, "dropped"),
    wrong(`class A { load() { return api.get("/a"); } f() { this.load(); } }`, "dropped"),
    // A function of the file's own that gives a request's result
    wrong(`const load = (id) => api.get("/a"); load(1);`, "dropped"),
    wrong(`async function load() { const r = await api.get("/a"); return r; } const s = await load(); if (s.ok) go();`, { variable: "s" }),
    wrong(`function load(b) { if (b) return api.get("/a"); return safeFetch("/b"); } load();`, "dropped"),
  ],
  valid: [
    right(`const cache = new Map(); cache.get("a"); cache.delete("a");`),
    right(`function f(api) { api.get("/a"); }`),
    right(`const load = () => api.get("/a").then((r) => r.match(h)); load();`),
    right(`async function load() { const r = await api.get("/a"); if (!r.ok) return r.match(h); return r.data; } load();`),
    { code: `import { createClient } from "elsewhere"; createClient().get("/a");` },
    { code: `import { api } from "./api"; api.get("/a");` },
  ],
});

const filename = `${import.meta.dir}/files/page.ts`;
const from = (code: string): { readonly name: string; readonly code: string; readonly filename: string } => ({ name: code, code, filename });
tester.run("clients of other files", mustHandle, {
  invalid: [
    { ...from(`import { api } from "./api"; api.get("/a");`), errors: [{ messageId: "dropped" }] },
    { ...from(`import { api } from "./api.js"; api.get("/a");`), errors: [{ messageId: "dropped" }] },
    { ...from(`import { shown } from "./api"; shown.get("/a");`), errors: [{ messageId: "dropped" }] },
    { ...from(`import { send } from "./api"; send("/a");`), errors: [{ messageId: "dropped" }] },
    { ...from(`import client from "./api"; client.get("/a");`), errors: [{ messageId: "dropped" }] },
    { ...from(`import * as all from "./api"; all.api.get("/a"); all.getUser(1);`), errors: [{ messageId: "dropped" }, { messageId: "dropped" }] },
    { ...from(`import { main, orders, typed, safeFetch } from "."; main.get("/a"); orders.get("/a"); typed.get("/a"); safeFetch("/a");`), errors: 4 },
    { ...from(`import { getUser } from "./index"; const user = await getUser(1); if (user.ok) go(user.data);`), errors: [{ messageId: "variable", data: { name: "user" } }] },
    { ...from(`import { saveUser } from "./api"; saveUser("Ada");`), errors: [{ messageId: "dropped" }] },
    { ...from(`import { api } from "@/api"; import { orders } from "orders"; api.get("/a"); orders.get("/a");`), filename: `${import.meta.dir}/files/app/src/page.ts`, errors: 2 },
    { ...from(`import { api } from "@/api"; api.get("/a");`), options: [{ clients: ["@/api"] }], errors: [{ messageId: "dropped" }] },
    { ...from(`import { useApi } from "../hooks/api"; const api = useApi(); api.get("/a"); useApi().get("/b");`), options: [{ clients: ["test/hooks/api.ts"] }], errors: 2 },
  ],
  valid: [
    from(`import { cache, commented, count, getName, none } from "./api"; cache.get("a"); commented.get("a"); count(); getName(1); none.get("a");`),
    from(`import { api } from "./missing"; api.get("/a");`),
    from(`import { api } from "@/api"; api.get("/a");`),
    { ...from(`import { api } from "@/none"; import { api as b } from "elsewhere"; api.get("/a"); b.get("/a");`), filename: `${import.meta.dir}/files/app/src/page.ts` },
    { ...from(`import { api } from "../other/api"; api.get("/a");`), options: [{ clients: ["test/hooks/api.ts"] }] },
  ],
});

tester.run("uploads", mustHandle, {
  invalid: [
    { name: "alone", code: `import { upload } from "@osofos/safefetch/upload"; await upload("/a", { body, onUpload });`, errors: [{ messageId: "dropped" }] },
    { name: "all of it", code: `import * as up from "@osofos/safefetch/upload"; const r = await up.upload("/a", { body, onUpload }); if (r.ok) go();`, errors: [{ messageId: "variable" }] },
  ],
  valid: [
    { name: "handled", code: `import { upload } from "@osofos/safefetch/upload"; const r = await upload("/a", { body, onUpload }); if (!r.ok) show(r.error);` },
    { name: "somebody else's", code: `import { upload } from "./mine"; await upload("/a");` },
  ],
});

tester.run("endpoints", mustHandle, {
  invalid: [
    { name: "made here", code: `import { endpoint } from "@osofos/safefetch/endpoint"; const getUser = endpoint("GET /a"); const r = await getUser(api); if (r.ok) go();`, errors: [{ messageId: "variable", data: { name: "r" } }] },
    { ...from(`import { findUsers } from "./api"; await findUsers(api);`), errors: [{ messageId: "dropped" }] },
    { ...from(`import * as users from "./api"; await users.findUsers(api);`), errors: [{ messageId: "dropped" }] },
  ],
  valid: [
    from(`import { findUsers } from "./api"; const r = await findUsers(api); if (!r.ok) show(r.error);`),
    from(`import { findUsers } from "./api"; show(findUsers.route);`),
    { name: "described, not sent", code: `import { endpoint } from "@osofos/safefetch/endpoint"; export const getUser = endpoint("GET /a");` },
  ],
});
